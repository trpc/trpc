import type { InfiniteData } from '@tanstack/react-query';
import type { OperationContext, TRPCRequestOptions } from '@trpc/client';

/**
 * Turn a set of optional properties into required
 * @internal
 */
export type WithRequired<TObj, TKey extends keyof TObj> = TObj & {
  [P in TKey]-?: TObj[P];
};

/**
 * The `context` a procedure's calls take: what the client's links read, or
 * anything when they don't type it.
 * @internal
 */
export type inferResolverDefContext<TDef> = TDef extends {
  linkContext: infer $Context extends object;
}
  ? $Context
  : Record<string, unknown>;

/**
 * @internal
 */
export type ResolverDef = {
  input: any;
  output: any;
  transformer: boolean;
  errorShape: any;
  featureFlags: FeatureFlags;
};

/**
 * @remark `void` is here due to https://github.com/trpc/trpc/pull/4374
 */
type CursorInput = { cursor?: any };
/**
 * An input that may have a `cursor`, as used by infinite queries.
 */
export type OptionalCursorInput = CursorInput | void;

/**
 * @internal
 */
export type ExtractCursorType<TInput> = TInput extends CursorInput
  ? TInput['cursor']
  : unknown;

/**
 * @internal
 */
export type TRPCInfiniteData<TInput, TOutput> = InfiniteData<
  TOutput,
  NonNullable<ExtractCursorType<TInput>> | null
>;

/**
 * A `context` that takes any field also takes what `OperationContext` is
 * augmented with, as `trpc.context` always did. A strict one stays as is.
 * @internal
 */
export type withOperationContext<TContext extends object> =
  string extends keyof TContext ? OperationContext & TContext : TContext;

/**
 * tRPC options for a single query or mutation, passed as `trpc`.
 * `TLinkContext` is the `context` the client's links read, when it was
 * created with `router: routerType<AppRouter>()`.
 * @public
 */
export interface TRPCReactRequestOptions<
  TLinkContext extends object = Record<string, unknown>,
>
  // For RQ, we use their internal AbortSignals instead of letting the user pass their own
  extends Omit<TRPCRequestOptions, 'signal' | 'context'> {
  /**
   * Context for the links, such as a flag a `splitLink` reads.
   * @see https://trpc.io/docs/client/links#managing-context
   */
  context?: withOperationContext<TLinkContext>;
  /**
   * Opt out of SSR for this query by passing `ssr: false`
   */
  ssr?: boolean;
  /**
   * Pass React Query's `AbortSignal` through to this procedure call.
   *
   * Without this, unmount and a query-key change do not cancel a query that
   * is not a stream. `queryClient.cancelQueries()` still cancels it and drops
   * the result still in flight, but the request keeps running.
   *
   * Unmount and a query-key change abort the request only when no other
   * observer is still using that query. `cancelQueries()` cancels the query
   * even if observers remain. `cancelQueries(undefined, { revert: false })`
   * keeps the current data. Otherwise `cancelQueries()` restores the data
   * from before the fetch, unless the cache was written during the fetch,
   * as with `setQueryData`. That write stays.
   *
   * `cancelQueries()` stops a streamed query from writing further chunks even
   * when this is off. A refetch replaces that stream when the query already
   * has data, including cached data, unless `cancelRefetch` is `false`.
   * `refetch({ cancelRefetch: false })` reuses the active stream. A stream
   * with no chunks is reused only when the query has nothing cached, and
   * chunks already written stay. With this off, the request aborts after the
   * current read finishes, so it can stay open if no further chunk arrives.
   *
   * With `httpBatchLink`, the request stops only when every call's signal
   * aborts. A call whose signal never aborts keeps it running. With
   * `httpBatchStreamLink`, a finished call aborts its own link signal, so it
   * does not hold the request open.
   */
  abortOnUnmount?: boolean;
}

/**
 * Adds the `trpc` option to TanStack Query options.
 * @public
 */
export interface TRPCQueryBaseOptions<
  TLinkContext extends object = Record<string, unknown>,
> {
  /**
   * tRPC-related options
   */
  trpc?: TRPCReactRequestOptions<TLinkContext>;
}

/**
 * Extra fields that tRPC adds to the options it returns.
 * @public
 */
export interface TRPCQueryOptionsResult {
  /**
   * tRPC details about the options, such as the procedure path.
   */
  trpc: {
    /**
     * The dot-separated procedure path, such as `post.byId`.
     */
    path: string;
  };
}

/**
 * The kind of query a key matches. `any` matches both.
 * @public
 */
export type QueryType = 'any' | 'infinite' | 'query';

/**
 * A tRPC query key: the procedure path, then the input and query type.
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#queryKey
 * @public
 */
export type TRPCQueryKeyWithoutPrefix = [
  path: string[],
  opts?: { input?: unknown; type?: Exclude<QueryType, 'any'> },
];

/**
 * A tRPC query key that starts with a key prefix.
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#keyPrefix
 * @public
 */
export type TRPCQueryKeyWithPrefix = [
  prefix: string[],
  ...TRPCQueryKeyWithoutPrefix,
];

/**
 * A tRPC query key, with a prefix if `TPrefixEnabled` is `true`.
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#queryKey
 */
export type TRPCQueryKey<TPrefixEnabled extends boolean = false> =
  TPrefixEnabled extends true
    ? TRPCQueryKeyWithPrefix
    : TRPCQueryKeyWithoutPrefix;

/**
 * Any tRPC query key, with or without a prefix.
 */
export type AnyTRPCQueryKey =
  | TRPCQueryKeyWithoutPrefix
  | TRPCQueryKeyWithPrefix;

/**
 * A tRPC mutation key that starts with a key prefix.
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#keyPrefix
 * @public
 */
export type TRPCMutationKeyWithPrefix = [
  prefix: string[],
  ...TRPCMutationKeyWithoutPrefix,
];

/**
 * A tRPC mutation key: the procedure path.
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#mutationKey
 * @public
 */
export type TRPCMutationKeyWithoutPrefix = [path: string[]];

/**
 * Any tRPC mutation key, with or without a prefix.
 */
export type AnyTRPCMutationKey =
  | TRPCMutationKeyWithoutPrefix
  | TRPCMutationKeyWithPrefix;

/**
 * A tRPC mutation key, with a prefix if `TPrefixEnabled` is `true`.
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#mutationKey
 * @public
 */
export type TRPCMutationKey<TPrefixEnabled extends boolean = false> =
  TPrefixEnabled extends true
    ? TRPCMutationKeyWithPrefix
    : TRPCMutationKeyWithoutPrefix;

/**
 * Feature flags for configuring tRPC behavior
 * @public
 */
export type FeatureFlags = {
  /**
   * Whether query and mutation keys start with a prefix.
   * @see https://trpc.io/docs/client/tanstack-react-query/usage#keyPrefix
   */
  keyPrefix: boolean;
};

/**
 * @internal
 */
export type ofFeatureFlags<T extends FeatureFlags> = T;

/**
 * @internal
 */
export type KeyPrefixOptions<TFeatureFlags extends FeatureFlags> =
  TFeatureFlags['keyPrefix'] extends true
    ? {
        keyPrefix: string;
      }
    : {
        /**
         * In order to use a query key prefix, you have to initialize the context with the `keyPrefix`
         */
        keyPrefix?: never;
      };
/**
 * Default feature flags with query key prefix disabled
 * @public
 */
export type DefaultFeatureFlags = ofFeatureFlags<{
  /**
   * Query and mutation keys have no prefix.
   */
  keyPrefix: false;
}>;
