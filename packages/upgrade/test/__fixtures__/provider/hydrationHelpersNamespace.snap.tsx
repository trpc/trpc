// TODO(@trpc/upgrade): prefetch with `createTRPCOptionsProxy` and hydrate with `HydrationBoundary` instead of `createHydrationHelpers` from the deprecated `@trpc/react-query`, see https://trpc.io/docs/client/tanstack-react-query/server-components
import * as rsc from '@trpc/react-query/rsc';
import { cache } from 'react';
import { makeQueryClient } from './query-client';
import { createCaller, type AppRouter } from './server';

// A namespace import of `@trpc/react-query/rsc` gets the same TODO
export const { trpc, HydrateClient } = rsc.createHydrationHelpers<AppRouter>(
  createCaller(async () => ({})),
  cache(makeQueryClient),
);
