import { createTRPCClient } from '@trpc/client';
import { initTRPC } from '@trpc/server';
import type { CombinedDataTransformer } from '@trpc/server/unstable-core-do-not-import';
import { uneval } from 'devalue';
import superjson from 'superjson';
import { expect, test, vi } from 'vitest';
import { experimental_nextCacheLink } from './nextCache';

// `unstable_cache` keeps a result as JSON, so the mock sends it through JSON
// as well
vi.mock('next/cache', () => ({
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>) =>
    async (...args: unknown[]) =>
      JSON.parse(JSON.stringify(await fn(...args))),
}));

test('serializes results with the output transformer, which reads them back', async () => {
  // superjson up, devalue down, as in "Different transformers for upload and
  // download" in the data transformers docs
  const transformer: CombinedDataTransformer = {
    input: superjson,
    output: {
      serialize: (object) => uneval(object),
      deserialize: (object) => eval(`(${object})`),
    },
  };
  const t = initTRPC.create({ transformer });
  const router = t.router({
    date: t.procedure.query(() => new Date(0)),
    touch: t.procedure.mutation(() => new Date(1)),
  });

  const client = createTRPCClient<typeof router>({
    links: [
      experimental_nextCacheLink({
        router,
        createContext: async () => ({}),
        transformer,
      }),
    ],
  });

  expect(await client.date.query()).toEqual(new Date(0));
  expect(await client.touch.mutate()).toEqual(new Date(1));
});
