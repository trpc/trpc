import { createTRPCClient } from '@trpc/client';
import { initTRPC } from '@trpc/server';
import type { CombinedDataTransformer } from '@trpc/server/unstable-core-do-not-import';
import { uneval } from 'devalue';
import superjson from 'superjson';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { experimental_nextCacheLink } from './nextCache';

// Like the real one, the mock keeps results as JSON, finds them by key parts
// and arguments, and rejects `revalidate: 0`
vi.mock('next/cache', () => {
  const entries = new Map<string, string>();
  return {
    unstable_cache: (
      fn: (...args: unknown[]) => Promise<unknown>,
      keyParts: string[],
      options: { revalidate: number | false },
    ) => {
      if (options.revalidate === 0) {
        throw new Error('revalidate: 0 can not be passed to unstable_cache()');
      }
      return async (...args: unknown[]) => {
        const key = JSON.stringify([keyParts.join(','), args]);
        const result = entries.get(key) ?? JSON.stringify(await fn(...args));
        entries.set(key, result);
        return JSON.parse(result);
      };
    },
  };
});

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

test('caches inputs separately when only the transformer can tell them apart', async () => {
  const t = initTRPC.create({ transformer: superjson });
  const resolver = vi.fn((ids: Set<string>) => [...ids]);
  const router = t.router({
    ids: t.procedure
      .input(z.object({ ids: z.set(z.string()) }))
      .query(({ input }) => resolver(input.ids)),
  });
  const client = createTRPCClient<typeof router>({
    links: [
      experimental_nextCacheLink({
        router,
        createContext: async () => ({}),
        transformer: superjson,
      }),
    ],
  });

  expect(await client.ids.query({ ids: new Set(['a']) })).toEqual(['a']);
  expect(await client.ids.query({ ids: new Set(['b']) })).toEqual(['b']);
  expect(await client.ids.query({ ids: new Set(['a']) })).toEqual(['a']);
  expect(resolver).toHaveBeenCalledTimes(2);
});

test('caches procedures separately when their paths differ only by a comma', async () => {
  const t = initTRPC.create();
  const router = t.router({
    a: t.router({ b: t.procedure.query(() => 'a.b') }),
    'a,b': t.procedure.query(() => 'a,b'),
  });
  const client = createTRPCClient<typeof router>({
    links: [
      experimental_nextCacheLink({ router, createContext: async () => ({}) }),
    ],
  });

  expect(await client.a.b.query()).toBe('a.b');
  expect(await client['a,b'].query()).toBe('a,b');
});

test('does not cache with `revalidate: 0`', async () => {
  const t = initTRPC.create();
  let count = 0;
  const router = t.router({
    count: t.procedure.query(() => ++count),
  });
  const client = createTRPCClient<typeof router>({
    links: [
      experimental_nextCacheLink({
        router,
        createContext: async () => ({}),
        revalidate: 0,
      }),
    ],
  });

  expect(await client.count.query()).toBe(1);
  expect(await client.count.query()).toBe(2);
});
