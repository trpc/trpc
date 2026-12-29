// TODO(@trpc/upgrade): prefetch with `createTRPCOptionsProxy` and hydrate with `HydrationBoundary` instead of `createHydrationHelpers` from the deprecated `@trpc/react-query`, see https://trpc.io/docs/client/tanstack-react-query/server-components
import { createHydrationHelpers as createHelpers } from '@trpc/react-query/rsc';
import { cache } from 'react';
import { makeQueryClient } from './query-client';
import { createCaller, type AppRouter } from './server';

// An aliased `createHydrationHelpers` gets the same TODO
export const { trpc, HydrateClient } = createHelpers<AppRouter>(
  createCaller(async () => ({})),
  cache(makeQueryClient),
);
