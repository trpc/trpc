import { createHydrationHelpers as createHelpers } from '@trpc/react-query/rsc';
import { cache } from 'react';
import { makeQueryClient } from './query-client';
import { createCaller, type AppRouter } from './server';

// An aliased `createHydrationHelpers` gets the same TODO
export const { trpc, HydrateClient } = createHelpers<AppRouter>(
  createCaller(async () => ({})),
  cache(makeQueryClient),
);
