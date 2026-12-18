import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { initTRPC } from '@trpc/server';
import superjson from 'superjson';

test('deferred promises nested in objects and arrays over httpBatchStreamLink', async () => {
  const t = initTRPC.create();
  const router = t.router({
    nested: t.procedure.query(() => ({
      group: {
        deferred: Promise.resolve(42),
        iterable: (async function* () {
          yield 1;
          yield 2;
        })(),
      },
      list: [Promise.resolve('foo')],
    })),
  });

  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpBatchStreamLink',
  });

  const result = await ctx.client.nested.query();

  expect(result.group.deferred).toBeInstanceOf(Promise);
  await expect(result.group.deferred).resolves.toBe(42);

  const values: number[] = [];
  for await (const value of result.group.iterable) {
    values.push(value);
  }
  expect(values).toEqual([1, 2]);

  expect(result.list[0]).toBeInstanceOf(Promise);
  await expect(result.list[0]).resolves.toBe('foo');
});

test('nested deferred promise with a transformer', async () => {
  const t = initTRPC.create({ transformer: superjson });
  const router = t.router({
    nested: t.procedure.query(() => ({
      group: {
        at: new Date('2026-01-01T00:00:00.000Z'),
        deferred: Promise.resolve(42),
      },
    })),
  });

  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpBatchStreamLink',
  });

  const result = await ctx.client.nested.query();

  expect(result.group.at).toBeInstanceOf(Date);
  expect(result.group.deferred).toBeInstanceOf(Promise);
  await expect(result.group.deferred).resolves.toBe(42);
});

test('a nested toJSON that drops a deferred promise', async () => {
  const t = initTRPC.create();
  const router = t.router({
    nested: t.procedure.query(() => ({
      group: {
        inner: {
          deferred: Promise.resolve(42),
        },
        toJSON() {
          return {};
        },
      },
    })),
  });

  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpBatchStreamLink',
  });

  const result = await ctx.client.nested.query();

  expect(result.group).toEqual({});
});

test('a nested getter is read once', async () => {
  let reads = 0;
  const t = initTRPC.create();
  const router = t.router({
    nested: t.procedure.query(() => ({
      group: {
        get value() {
          return ++reads;
        },
      },
    })),
  });

  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpBatchStreamLink',
  });

  const result = await ctx.client.nested.query();

  expect(result.group.value).toBe(1);
  expect(reads).toBe(1);
});
