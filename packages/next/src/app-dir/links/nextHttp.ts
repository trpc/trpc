import type {
  HTTPBatchLinkOptions,
  HTTPLinkOptions,
  Operation,
  OperationContext,
  OperationLink,
  TRPCLink,
} from '@trpc/client';
import { httpBatchLink, httpLink } from '@trpc/client';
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
   * Send each call with `httpBatchLink` instead of `httpLink`. Each call
   * gets its own link, so calls aren't combined into one request.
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
 * Batches calls that share a `revalidate`: a link made per call would have a
 * batch of its own, so every call would be sent alone. A batch's fetch gets
 * the cache tags of all its calls.
 */
function nextHttpBatchLink<TRoot extends AnyRootTypes>(
  opts: NextLinkBatchOptions<TRoot>,
): TRPCLink<any, { context: OperationContext & NextLinkContext }> {
  return (runtime) => {
    const links = new Map<number | false, OperationLink<any>>();

    return (ctx) => {
      const revalidate = resolveRevalidate(ctx.op.context, opts.revalidate);
      let link = links.get(revalidate);
      if (!link) {
        link = httpBatchLink({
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
            const { [cacheTagsHeader]: tags, ...headers } =
              (fetchOpts?.headers ?? {}) as Record<string, string>;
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
        links.set(revalidate, link);
      }
      return link(ctx);
    };
  };
}
