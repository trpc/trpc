// import "server-only";

import type { TRPCLink } from '@trpc/client';
import { TRPCClientError } from '@trpc/client';
import {
  getTransformer,
  type TransformerOptions,
} from '@trpc/client/unstable-internals';
import { observable } from '@trpc/server/observable';
import type {
  AnyRouter,
  inferClientTypes,
  inferRouterContext,
} from '@trpc/server/unstable-core-do-not-import';
import { callProcedure } from '@trpc/server/unstable-core-do-not-import';
import { unstable_cache } from 'next/cache';
import { generateCacheTag, generateCacheTags } from '../shared';
import type { NextLinkContext } from './nextHttp';

export type { NextLinkContext } from './nextHttp';

export type NextCacheLinkOptions<TRouter extends AnyRouter> = {
  /**
   * The router to call.
   */
  router: TRouter;
  /**
   * Creates the context for each call. A cached result was made with the
   * context of whichever request ran it first.
   */
  createContext: () => Promise<inferRouterContext<TRouter>>;
  /**
   * how many seconds the cache should hold before revalidating, or `0` to not
   * cache
   */
  revalidate?: number | false;
} & TransformerOptions<inferClientTypes<TRouter>>;

/**
 * A terminating link that calls the router directly and caches query
 * results with Next.js `unstable_cache`.
 *
 * The cache is shared by every request. A query is cached by its path and
 * input only, not its context, and a cached result is returned without
 * running the procedure or its middleware. So don't send queries whose
 * result depends on the context, such as the current user's data or an
 * auth check, through this link: one user's result would be served to
 * everyone. Route those to an uncached link such as `localLink` with
 * `splitLink`.
 *
 * @see https://trpc.io/docs/client/nextjs/app-router-setup
 */
// ts-prune-ignore-next
export function experimental_nextCacheLink<TRouter extends AnyRouter>(
  opts: NextCacheLinkOptions<TRouter>,
): TRPCLink<TRouter, { context: NextLinkContext }> {
  const transformer = getTransformer(opts.transformer);
  return () =>
    ({ op }) =>
      observable((observer) => {
        const { path, input, type, context } = op;

        const cacheTag = generateCacheTag(path, input);
        const cacheTags = generateCacheTags(path, input);
        // Let per-request revalidate override global revalidate
        const requestRevalidate =
          typeof context['revalidate'] === 'number' ||
          context['revalidate'] === false
            ? context['revalidate']
            : undefined;
        const revalidate = requestRevalidate ?? opts.revalidate ?? false;

        const promise = opts
          .createContext()
          .then(async (ctx) => {
            const callProc = async (_cachebuster: string) => {
              //   // _cachebuster is not used by us but to make sure
              //   // that calls with different inputs are properly separated
              //   // @link https://github.com/trpc/trpc/issues/4622
              const procedureResult = await callProcedure({
                router: opts.router,
                path,
                getRawInput: async () => input,
                ctx: ctx,
                type,
                signal: undefined,
                batchIndex: 0,
              });

              // We need to serialize cause the cache only accepts JSON. Use
              // the output transformer, which reads it back below
              return transformer.output.serialize(procedureResult);
            };

            // `unstable_cache` throws on 0, which means "don't cache"
            if (type === 'query' && revalidate !== 0) {
              return unstable_cache(callProc, path.split('.'), {
                revalidate,
                tags: cacheTags,
                // The tag is plain JSON, which drops values such as a `Set`
              })(JSON.stringify([path, transformer.input.serialize(input)]));
            }

            return callProc(cacheTag);
          })
          .catch((cause) => {
            observer.error(TRPCClientError.from(cause));
          });

        promise
          .then((data) => {
            const transformedResult = transformer.output.deserialize(data);
            observer.next({ result: { data: transformedResult } });
            observer.complete();
          })
          .catch((cause) => {
            observer.error(TRPCClientError.from(cause));
          });
      });
}
