import 'server-only';
// TODO(@trpc/upgrade): prefetch with `createTRPCOptionsProxy` and hydrate with `HydrationBoundary` instead of `createHydrationHelpers` from the deprecated `@trpc/react-query`, see https://trpc.io/docs/client/tanstack-react-query/server-components
import { createHydrationHelpers } from '@trpc/react-query/rsc';
import { cache } from 'react';
import { makeQueryClient } from './query-client';
import { createCaller, type AppRouter } from './server';

// `createHydrationHelpers` keeps `@trpc/react-query`; say what replaces it
const getQueryClient = cache(makeQueryClient);
const caller = createCaller(async () => ({}));

export const { trpc: api, HydrateClient } = createHydrationHelpers<AppRouter>(
  caller,
  getQueryClient,
);
