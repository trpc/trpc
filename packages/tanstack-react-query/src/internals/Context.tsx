import type { QueryClient } from '@tanstack/react-query';
import type { RouterType, TRPCClient } from '@trpc/client';
import type { AnyTRPCRouter } from '@trpc/server';
import * as React from 'react';
import type { TRPCOptionsProxy } from './createOptionsProxy';
import { createTRPCOptionsProxy } from './createOptionsProxy';
import type {
  DefaultFeatureFlags,
  FeatureFlags,
  KeyPrefixOptions,
} from './types';

type TRPCProviderType<
  TRouter extends AnyTRPCRouter,
  TFeatureFlags extends FeatureFlags = DefaultFeatureFlags,
> = React.FC<
  {
    children: React.ReactNode;
    queryClient: QueryClient;
    trpcClient: TRPCClient<TRouter>;
  } & KeyPrefixOptions<TFeatureFlags>
>;

/**
 * What {@link createTRPCContext} returns.
 */
export interface CreateTRPCContextResult<
  TRouter extends AnyTRPCRouter,
  TFeatureFlags extends FeatureFlags = DefaultFeatureFlags,
> {
  /**
   * Provides the tRPC client and `QueryClient` to `useTRPC` and
   * `useTRPCClient`.
   */
  TRPCProvider: TRPCProviderType<TRouter, TFeatureFlags>;
  /**
   * Returns the options proxy for your router.
   * @see https://trpc.io/docs/client/tanstack-react-query/usage
   */
  useTRPC: () => TRPCOptionsProxy<TRouter, TFeatureFlags>;
  /**
   * Returns the tRPC client, for calling procedures directly.
   * @see https://trpc.io/docs/client/tanstack-react-query/usage#useTRPCClient
   */
  useTRPCClient: () => TRPCClient<TRouter>;
}

/**
 * The options of `createTRPCContext`: the router's type as
 * `router: routerType<AppRouter>()`. Only its type is used.
 * @public
 */
export type CreateTRPCContextOptions<
  TRouter extends AnyTRPCRouter,
  TKeyPrefix extends boolean,
> = {
  /**
   * The router's type, from `routerType<AppRouter>()`. It's a type only:
   * nothing about the router is sent or bundled.
   */
  router: RouterType<TRouter>;
  /**
   * `true` prefixes query and mutation keys; `TRPCProvider` then takes the
   * prefix as `keyPrefix`.
   * @see https://trpc.io/docs/client/tanstack-react-query/usage#keyPrefix
   */
  keyPrefix?: TKeyPrefix;
};

/**
 * Creates a `TRPCProvider` and the `useTRPC` and `useTRPCClient` hooks.
 * Pass the router's type with `routerType`.
 *
 * @example
 * ```ts
 * export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext({
 *   router: routerType<AppRouter>(),
 * });
 * ```
 *
 * @see https://trpc.io/docs/client/tanstack-react-query/setup#3a-set-up-the-trpc-context-provider
 */
// `FeatureFlags` is allowed too, so `typeof createTRPCContext<AppRouter,
// { keyPrefix: true }>` still instantiates.
export function createTRPCContext<
  TRouter extends AnyTRPCRouter,
  const TKeyPrefix extends boolean | FeatureFlags = false,
>(
  opts: CreateTRPCContextOptions<
    TRouter,
    TKeyPrefix extends FeatureFlags ? TKeyPrefix['keyPrefix'] : TKeyPrefix
  >,
): CreateTRPCContextResult<
  TRouter,
  TKeyPrefix extends FeatureFlags ? TKeyPrefix : { keyPrefix: TKeyPrefix }
>;
/**
 * Creates a `TRPCProvider` and the `useTRPC` and `useTRPCClient` hooks for
 * your router.
 *
 * @example
 * ```ts
 * export const { TRPCProvider, useTRPC, useTRPCClient } =
 *   createTRPCContext<AppRouter>();
 * ```
 *
 * @see https://trpc.io/docs/client/tanstack-react-query/setup#3a-set-up-the-trpc-context-provider
 */
// Kept last: `ReturnType<typeof createTRPCContext>` reads the last overload.
export function createTRPCContext<
  TRouter extends AnyTRPCRouter,
  TFeatureFlags extends FeatureFlags = DefaultFeatureFlags,
>(): CreateTRPCContextResult<TRouter, TFeatureFlags>;
export function createTRPCContext<
  TRouter extends AnyTRPCRouter,
  TFeatureFlags extends FeatureFlags,
>(
  // only types: `router` and `keyPrefix` change nothing at runtime
  _opts?: CreateTRPCContextOptions<TRouter, TFeatureFlags['keyPrefix']>,
): CreateTRPCContextResult<TRouter, TFeatureFlags> {
  const TRPCClientContext = React.createContext<TRPCClient<TRouter> | null>(
    null,
  );
  const TRPCContext = React.createContext<TRPCOptionsProxy<
    TRouter,
    TFeatureFlags
  > | null>(null);

  const TRPCProvider: TRPCProviderType<TRouter, TFeatureFlags> = (props) => {
    const value = React.useMemo(
      () =>
        createTRPCOptionsProxy<TRouter, TFeatureFlags>({
          client: props.trpcClient,
          queryClient: props.queryClient,
          keyPrefix: props.keyPrefix as any,
        }),
      [props.trpcClient, props.queryClient, props.keyPrefix],
    );
    return (
      <TRPCClientContext.Provider value={props.trpcClient}>
        <TRPCContext.Provider value={value}>
          {props.children}
        </TRPCContext.Provider>
      </TRPCClientContext.Provider>
    );
  };
  TRPCProvider.displayName = 'TRPCProvider';

  function useTRPC() {
    const utils = React.useContext(TRPCContext);
    if (!utils) {
      throw new Error('useTRPC() can only be used inside of a <TRPCProvider>');
    }
    return utils;
  }

  function useTRPCClient() {
    const client = React.useContext(TRPCClientContext);
    if (!client) {
      throw new Error(
        'useTRPCClient() can only be used inside of a <TRPCProvider>',
      );
    }
    return client;
  }

  return { TRPCProvider, useTRPC, useTRPCClient };
}
