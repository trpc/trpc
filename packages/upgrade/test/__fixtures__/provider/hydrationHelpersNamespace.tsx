import * as rsc from '@trpc/react-query/rsc';
import { cache } from 'react';
import { makeQueryClient } from './query-client';
import { createCaller, type AppRouter } from './server';

// A namespace import of `@trpc/react-query/rsc` gets the same TODO
export const { trpc, HydrateClient } = rsc.createHydrationHelpers<AppRouter>(
  createCaller(async () => ({})),
  cache(makeQueryClient),
);
