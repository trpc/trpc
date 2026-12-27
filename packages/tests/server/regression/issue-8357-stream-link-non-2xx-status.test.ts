import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import {
  httpBatchLink,
  httpBatchStreamLink,
  TRPCClientError,
} from '@trpc/client';
import { initTRPC, TRPCError } from '@trpc/server';
import { createDeferred } from '@trpc/server/unstable-core-do-not-import';
import superjson from 'superjson';

describe.each([
  { name: 'no transformer', transformer: undefined },
  { name: 'superjson', transformer: superjson },
])('httpBatchStreamLink with a 4xx responseMeta status ($name)', (scenario) => {
  const t = initTRPC.create({ transformer: scenario.transformer });

  test.each(['httpBatchLink', 'httpBatchStreamLink'] as const)(
    '%s reads the JSONL body',
    async (clientLink) => {
      const router = t.router({
        greeting: t.procedure.query(() => 'hello'),
        denied: t.procedure.query(() => {
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'not signed in',
          });
        }),
      });

      await using ctx = testServerAndClientResource(router, {
        server: {
          responseMeta: () => ({ status: 401 }),
        },
        clientLink,
      });

      const [greeting, denied] = await Promise.allSettled([
        ctx.client.greeting.query(),
        ctx.client.denied.query(),
      ]);

      expect(greeting).toEqual({ status: 'fulfilled', value: 'hello' });
      expect(denied.status).toBe('rejected');
      const err = (denied as PromiseRejectedResult).reason as TRPCClientError<
        typeof router
      >;
      expect(err).toBeInstanceOf(TRPCClientError);
      expect(err.message).toBe('not signed in');
      expect(err.data?.code).toBe('UNAUTHORIZED');
    },
  );

  test('streams an async iterable incrementally', async () => {
    const gate = createDeferred<void>();
    const router = t.router({
      items: t.procedure.query(async function* () {
        yield 'first';
        await gate.promise;
        yield 'second';
      }),
    });

    await using ctx = testServerAndClientResource(router, {
      server: {
        responseMeta: () => ({ status: 401 }),
      },
      clientLink: 'httpBatchStreamLink',
    });

    const iterable = await ctx.client.items.query();
    const iterator = iterable[Symbol.asyncIterator]();
    await expect(iterator.next()).resolves.toEqual({
      done: false,
      value: 'first',
    });

    gate.resolve();

    await expect(iterator.next()).resolves.toEqual({
      done: false,
      value: 'second',
    });
    await expect(iterator.next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });
});
