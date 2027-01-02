import type {
  HTTPBatchLinkOptions,
  HTTPLinkOptions,
  Operation,
  OperationContext,
  OperationLink,
  TRPCLink,
} from '@trpc/client';
import { httpBatchLink, httpLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import type {
  AnyRootTypes,
  AnyRouter,
} from '@trpc/server/unstable-core-do-not-import';
import { generateCacheTags } from '../shared';

/**
 * The `context` fields the Next.js links read from each call.
 * @public
 */
export interface NextLinkContext {
  /**
   * How many seconds Next.js caches this call's response, overriding the
   * link's `revalidate`. `false` caches it until it's revalidated.
   */
  revalidate?: number | false;
}

export interface NextLinkBaseOptions {
  /**
   * How many seconds Next.js caches a response. `false` caches it until it is
   * revalidated. A call can override this with `context.revalidate`.
   * @default false
   */
  revalidate?: number | false;
  /**
   * Send calls with `httpBatchLink` instead of `httpLink`. Calls made at the
   * same time with the same resolved `revalidate` are combined into one
   * request; a call whose `context.revalidate` differs goes in a batch of its
   * own.
   */
  batch?: boolean;
}

export type NextLinkSingleOptions<TRoot extends AnyRootTypes> =
  NextLinkBaseOptions &
    Omit<HTTPLinkOptions<TRoot>, 'fetch'> & {
      batch?: false;
    };

export type NextLinkBatchOptions<TRoot extends AnyRootTypes> =
  NextLinkBaseOptions &
    Omit<HTTPBatchLinkOptions<TRoot>, 'fetch'> & {
      batch: true;
    };

/**
 * A terminating link that sends calls over HTTP with Next.js cache tags, so
 * they can be revalidated.
 *
 * @see https://trpc.io/docs/client/nextjs/app-router-setup
 */
// Carries a batch's cache tags from `headers` to `fetch`, which takes it out
// before the request goes out
const cacheTagsHeader = 'x-trpc-next-cache-tags';

// Next.js keeps at most this many tags on a fetch and drops the rest
const maxCacheTags = 128;

// The per-call `revalidate` wins over the link's
function resolveRevalidate(
  context: OperationContext,
  linkRevalidate: number | false | undefined,
): number | false {
  const requestRevalidate =
    typeof context['revalidate'] === 'number' || context['revalidate'] === false
      ? context['revalidate']
      : undefined;
  return requestRevalidate ?? linkRevalidate ?? false;
}

// ts-prune-ignore-next
export function experimental_nextHttpLink<TRouter extends AnyRouter>(
  opts:
    | NextLinkSingleOptions<TRouter['_def']['_config']['$types']>
    | NextLinkBatchOptions<TRouter['_def']['_config']['$types']>,
): TRPCLink<
  TRouter,
  // its `headers` callback is given the operation, so may read any field
  { context: OperationContext & NextLinkContext }
> {
  if (opts.batch) {
    return nextHttpBatchLink(opts);
  }
  return (runtime) => {
    return (ctx) => {
      const { path, input, context } = ctx.op;
      const cacheTags = generateCacheTags(path, input);
      const revalidate = resolveRevalidate(context, opts.revalidate);

      const _fetch: NonNullable<HTTPLinkOptions<AnyRootTypes>['fetch']> = (
        url,
        fetchOpts,
      ) => {
        return fetch(url, {
          ...fetchOpts,
          // cache: 'no-cache',
          next: {
            revalidate,
            tags: cacheTags,
          },
        });
      };
      const link = httpLink({
        ...(opts as any),
        fetch: _fetch,
      });

      return link(runtime)(ctx);
    };
  };
}

/**
 * The cache tags of the calls waiting in one of a batch link's batches. The
 * link sends queries and mutations in separate batches, so each type has its
 * own.
 */
interface PendingTags {
  tags: Set<string>;
  waiting: boolean;
}

interface BatchSlot {
  link: OperationLink<any>;
  pending: Record<'query' | 'mutation', PendingTags>;
}

/**
 * Batches calls that share a `revalidate`: a link made per call would have a
 * batch of its own, so every call would be sent alone. A batch's fetch gets
 * the cache tags of all its calls, so calls are spread over more batch links
 * when their tags together would pass the limit Next.js keeps.
 */
function nextHttpBatchLink<TRoot extends AnyRootTypes>(
  opts: NextLinkBatchOptions<TRoot>,
): TRPCLink<any, { context: OperationContext & NextLinkContext }> {
  return (runtime) => {
    // The batch links of each `revalidate`, kept only while one of them has
    // calls waiting, so a value that stops being used isn't kept
    const pools = new Map<number | false, BatchSlot[]>();

    const createSlot = (revalidate: number | false): BatchSlot => ({
      link: createBatchLink(revalidate),
      pending: {
        query: { tags: new Set(), waiting: false },
        mutation: { tags: new Set(), waiting: false },
      },
    });

    return (ctx) =>
      observable((observer) => {
        const { op } = ctx;
        const revalidate = resolveRevalidate(op.context, opts.revalidate);
        const tags = generateCacheTags(op.path, op.input);
        const type = op.type === 'mutation' ? 'mutation' : 'query';

        let pool = pools.get(revalidate);
        if (!pool) {
          pool = [];
          pools.set(revalidate, pool);
        }
        const fits = (pending: PendingTags) =>
          pending.tags.size +
            tags.filter((tag) => !pending.tags.has(tag)).length <=
          maxCacheTags;
        let slot = pool.find((candidate) => fits(candidate.pending[type]));
        if (!slot) {
          slot = createSlot(revalidate);
          pool.push(slot);
        }
        const pending = slot.pending[type];
        if (!pending.waiting) {
          pending.waiting = true;
          // The batch link starts its send timer when this call reaches it,
          // right after this one, so this runs just before the batch is sent
          const waitingPool = pool;
          setTimeout(() => {
            pending.tags.clear();
            pending.waiting = false;
            const idle = waitingPool.every(
              (candidate) =>
                !candidate.pending.query.waiting &&
                !candidate.pending.mutation.waiting,
            );
            if (idle && pools.get(revalidate) === waitingPool) {
              pools.delete(revalidate);
            }
          });
        }
        for (const tag of tags) {
          pending.tags.add(tag);
        }

        return slot.link(ctx).subscribe(observer);
      });

    function createBatchLink(revalidate: number | false): OperationLink<any> {
      return httpBatchLink({
        ...(opts as any),
        headers: async (headersOpts: { opList: Operation[] }) => {
          const headers =
            typeof opts.headers === 'function'
              ? await opts.headers(headersOpts as any)
              : opts.headers;
          const tags = new Set(
            headersOpts.opList.flatMap((op) =>
              generateCacheTags(op.path, op.input),
            ),
          );
          return {
            ...(headers && Symbol.iterator in headers
              ? Object.fromEntries(headers as Iterable<[string, string]>)
              : headers),
            [cacheTagsHeader]: JSON.stringify([...tags]),
          };
        },
        fetch: (url: string, fetchOpts?: RequestInit) => {
          const { [cacheTagsHeader]: tags, ...headers } = (fetchOpts?.headers ??
            {}) as Record<string, string>;
          return fetch(url, {
            ...fetchOpts,
            headers,
            next: {
              revalidate,
              tags: tags ? (JSON.parse(tags) as string[]) : [],
            },
          });
        },
      })(runtime);
    }
  };
}
