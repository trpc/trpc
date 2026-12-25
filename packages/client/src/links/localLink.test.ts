import { waitError } from '@trpc/server/__tests__/waitError';
import type { AnyRouter } from '@trpc/server';
import { initTRPC, tracked, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import {
  createDeferred,
  makeResource,
  run,
} from '@trpc/server/unstable-core-do-not-import';
import superjson from 'superjson';
import { z } from 'zod';
import { createTRPCClient } from '../createTRPCClient';
import { isTRPCClientError } from '../TRPCClientError';
import type { LocalLinkOptions } from './localLink';
import {
  experimental_localLink,
  localLink,
  unstable_localLink,
} from './localLink';

async function aggregateAsyncIterable<TYield, TReturn>(
  iterable: AsyncIterable<TYield, TReturn>,
) {
  const items: TYield[] = [];

  try {
    const iterator = iterable[Symbol.asyncIterator]();

    while (true) {
      const res = await iterator.next();
      if (res.done) {
        return {
          items,
          ok: true as const,
          return: res.value,
        };
      }
      items.push(res.value);
    }
  } catch (error: unknown) {
    return {
      error,
      items,
      ok: false as const,
    };
  }
}

function localLinkClient<TRouter extends AnyRouter>(
  opts: LocalLinkOptions<TRouter>,
) {
  const onError = vi.fn<NonNullable<LocalLinkOptions<TRouter>['onError']>>();
  const client = createTRPCClient<TRouter>({
    links: [
      localLink({
        onError,
        ...opts,
      }),
    ],
  });

  return {
    client,
    onError,
  };
}

test('smoke', async () => {
  const t = initTRPC.create();

  const appRouter = t.router({
    hello: t.procedure.query(() => 'hello'),
  });

  const client = createTRPCClient({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  const result = await client.hello.query();

  expect(result).toBe('hello');
});

describe.each(['query', 'mutation'] as const)('%s cancellation', (type) => {
  test('rejects while the procedure is pending', async () => {
    const t = initTRPC.create();
    const started = createDeferred();
    const result = createDeferred<string>();
    using _cleanup = makeResource({}, () => result.resolve('hello'));
    const resolver = () => {
      started.resolve();
      return result.promise;
    };
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    const ac = new AbortController();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });
    const settled = request.then(onSuccess, onError);

    await started.promise;
    ac.abort();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(onError.mock.calls[0]?.[0]).toMatchObject({
      name: 'TRPCClientError',
      cause: { name: 'AbortError' },
    });
    result.resolve('hello');
    await settled;
    expect(onSuccess).not.toHaveBeenCalled();
    expect(ctx.onError).not.toHaveBeenCalled();
  });

  test('does not format the abort as a procedure error', async () => {
    const errorFormatter = vi.fn(({ shape }) => shape);
    const t = initTRPC.create({ errorFormatter });
    const started = createDeferred();
    const result = createDeferred<string>();
    using _cleanup = makeResource({}, () => result.resolve('hello'));
    const resolver = () => {
      started.resolve();
      return result.promise;
    };
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    const ac = new AbortController();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });

    await started.promise;
    ac.abort();
    const error = await waitError(request);
    assert(isTRPCClientError(error));
    expect(error.cause).toMatchObject({ name: 'AbortError' });
    // as with `httpLink`, an aborted call has no error shape
    expect(error.shape).toBeUndefined();
    expect(errorFormatter).not.toHaveBeenCalled();
  });

  test("fails with the signal's reason, without formatting it as a procedure error", async () => {
    const errorFormatter = vi.fn(({ shape }) => shape);
    const t = initTRPC.create({ errorFormatter });
    const started = createDeferred();
    const result = createDeferred<string>();
    using _cleanup = makeResource({}, () => result.resolve('hello'));
    const resolver = () => {
      started.resolve();
      return result.promise;
    };
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    const reason = new Error('the user left the page');
    const ac = new AbortController();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });

    await started.promise;
    ac.abort(reason);
    const error = await waitError(request);
    assert(isTRPCClientError(error));
    expect(error.cause).toBe(reason);
    expect(error.shape).toBeUndefined();
    expect(errorFormatter).not.toHaveBeenCalled();
    expect(ctx.onError).not.toHaveBeenCalled();
  });

  test('does not read an abort reason as an error response', async () => {
    const t = initTRPC.create();
    const started = createDeferred();
    const result = createDeferred<string>();
    using _cleanup = makeResource({}, () => result.resolve('hello'));
    const resolver = () => {
      started.resolve();
      return result.promise;
    };
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    // looks like what a server sends for a failed call
    const reason = { error: { code: -32603, message: 'cancelled' } };
    const ac = new AbortController();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });

    await started.promise;
    ac.abort(reason);
    const error = await waitError(request);
    assert(isTRPCClientError(error));
    expect(error.cause).toBe(reason);
    expect(error.shape).toBeUndefined();
  });

  test('formats an AbortError that createContext throws while the call is live', async () => {
    const errorFormatter = vi.fn(({ shape }) => shape);
    const t = initTRPC.create({ errorFormatter });
    const router = t.router({
      query: t.procedure.query(() => 'hello'),
      mutation: t.procedure.mutation(() => 'hello'),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => {
        throw new DOMException('context aborted', 'AbortError');
      },
    });
    const request =
      type === 'query'
        ? ctx.client.query.query()
        : ctx.client.mutation.mutate();

    const error = await waitError(request);
    assert(isTRPCClientError(error));
    expect(error.shape).toBeDefined();
    expect(errorFormatter).toHaveBeenCalled();
  });

  test('rejects while context creation is pending', async () => {
    const t = initTRPC.create();
    const started = createDeferred();
    const context = createDeferred<object>();
    using _cleanup = makeResource({}, () => context.resolve({}));
    const router = t.router({
      query: t.procedure.query(() => 'hello'),
      mutation: t.procedure.mutation(() => 'hello'),
    });
    const ctx = localLinkClient({
      router,
      createContext: () => {
        started.resolve();
        return context.promise;
      },
    });
    const ac = new AbortController();
    const onError = vi.fn();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });
    const settled = request.catch(onError);

    await started.promise;
    ac.abort();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    await settled;
    expect(ctx.onError).not.toHaveBeenCalled();
  });

  test('rejects an already aborted call', async () => {
    const t = initTRPC.create();
    const router = t.router({
      query: t.procedure.query(() => 'hello'),
      mutation: t.procedure.mutation(() => 'hello'),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    const ac = new AbortController();
    ac.abort();

    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });

    await expect(request).rejects.toMatchObject({
      name: 'TRPCClientError',
      cause: { name: 'AbortError' },
    });
  });

  test('aborts the signal the procedure receives', async () => {
    const t = initTRPC.create();
    const started = createDeferred<AbortSignal | undefined>();
    const resolver = (opts: { signal: AbortSignal | undefined }) => {
      started.resolve(opts.signal);
      return new Promise<string>(() => {
        // never resolves
      });
    };
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    const ac = new AbortController();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });
    const settled = request.catch(() => null);

    const signal = await started.promise;
    expect(signal?.aborted).toBe(false);
    ac.abort();
    await settled;
    expect(signal?.aborted).toBe(true);
  });

  test('passes the signal to createContext', async () => {
    const t = initTRPC.create();
    const started = createDeferred<AbortSignal>();
    const router = t.router({
      query: t.procedure.query(() => 'hello'),
      mutation: t.procedure.mutation(() => 'hello'),
    });
    const ctx = localLinkClient({
      router,
      createContext: (opts) => {
        started.resolve(opts.info.signal);
        return new Promise(() => {
          // never resolves
        });
      },
    });
    const ac = new AbortController();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });
    const settled = request.catch(() => null);

    const signal = await started.promise;
    expect(signal.aborted).toBe(false);
    ac.abort();
    await settled;
    expect(signal.aborted).toBe(true);
  });

  test('does not run the procedure when aborted during context creation', async () => {
    const t = initTRPC.create();
    const started = createDeferred();
    const context = createDeferred<object>();
    using _cleanup = makeResource({}, () => context.resolve({}));
    const resolver = vi.fn(() => 'hello');
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const ctx = localLinkClient({
      router,
      createContext: () => {
        started.resolve();
        return context.promise;
      },
    });
    const ac = new AbortController();
    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });
    const settled = request.catch(() => null);

    await started.promise;
    ac.abort();
    await settled;
    context.resolve({});
    // let the pending context promise settle and anything after it run
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(resolver).not.toHaveBeenCalled();
    expect(ctx.onError).not.toHaveBeenCalled();
  });

  test('works where AbortSignal has no throwIfAborted', async () => {
    // e.g. older Safari and some React Native AbortController polyfills
    const original = Object.getOwnPropertyDescriptor(
      AbortSignal.prototype,
      'throwIfAborted',
    );
    Reflect.deleteProperty(AbortSignal.prototype, 'throwIfAborted');
    using _restore = makeResource({}, () => {
      if (original) {
        Object.defineProperty(
          AbortSignal.prototype,
          'throwIfAborted',
          original,
        );
      }
    });
    const t = initTRPC.create();
    const router = t.router({
      query: t.procedure.query(() => 'hello'),
      mutation: t.procedure.mutation(() => 'hello'),
    });
    const ctx = localLinkClient({
      router,
      createContext: async () => ({}),
    });
    const call = (signal: AbortSignal | undefined) =>
      type === 'query'
        ? ctx.client.query.query(undefined, { signal })
        : ctx.client.mutation.mutate(undefined, { signal });

    expect(await call(undefined)).toBe('hello');

    const ac = new AbortController();
    ac.abort();
    // the fallback throws the global `DOMException`, which this test
    // environment's DOM shim doesn't make an `Error`, so there's no `cause`
    await expect(call(ac.signal)).rejects.toMatchObject({
      name: 'TRPCClientError',
      message: 'AbortError',
    });
    // `onError` skips abort errors, so this shows it was seen as one
    expect(ctx.onError).not.toHaveBeenCalled();
  });

  test('does not create context or run the procedure when already aborted', async () => {
    const t = initTRPC.create();
    const resolver = vi.fn(() => 'hello');
    const router = t.router({
      query: t.procedure.query(resolver),
      mutation: t.procedure.mutation(resolver),
    });
    const createContext = vi.fn(async () => ({}));
    const ctx = localLinkClient({
      router,
      createContext,
    });
    const ac = new AbortController();
    ac.abort();

    const request =
      type === 'query'
        ? ctx.client.query.query(undefined, { signal: ac.signal })
        : ctx.client.mutation.mutate(undefined, { signal: ac.signal });

    await expect(request).rejects.toMatchObject({
      name: 'TRPCClientError',
      cause: { name: 'AbortError' },
    });
    expect(createContext).not.toHaveBeenCalled();
    expect(resolver).not.toHaveBeenCalled();
  });
});

test('json serialization', async () => {
  const t = initTRPC.create();

  const date = new Date(2025, 1, 1);

  const appRouter = t.router({
    hello: t.procedure.query(() => date),
    undef: t.procedure.query(() => undefined),
  });

  const client = createTRPCClient<typeof appRouter>({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  {
    const result = await client.hello.query();

    expect(typeof result).toBe('string');
    expect(result).toBe(date.toJSON());
  }
  {
    const result = await client.undef.query();

    expect(result).toBeUndefined();
  }
});

test('handles async generator', async () => {
  const t = initTRPC.create();

  const appRouter = t.router({
    hello: t.procedure.query(async function* () {
      yield 'hello';
      yield 'world';

      return 'ended';
    }),
  });

  const client = createTRPCClient<typeof appRouter>({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  const result = await client.hello.query();

  const aggregated = await aggregateAsyncIterable(result);

  expect(aggregated.items).toEqual(['hello', 'world']);
  expect(aggregated.return).toBe('ended');
});

test('handles async generator with abort', async () => {
  const t = initTRPC.create();
  const ac = new AbortController();

  const cleanup = vi.fn();

  const appRouter = t.router({
    hello: t.procedure.query(async function* () {
      using _finally = makeResource({}, cleanup);

      yield 'hello';
      ac.abort();
      yield 'world';
    }),
  });

  const client = createTRPCClient<typeof appRouter>({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  const result = await client.hello.query(undefined, {
    signal: ac.signal,
  });

  const aggregated = await aggregateAsyncIterable(result);

  expect(aggregated.items).toEqual(['hello']);
  expect(aggregated.ok).toBe(false);

  expect(cleanup).toHaveBeenCalled();
});

test('async generator with break', async () => {
  const t = initTRPC.create();

  const cleanup = vi.fn();

  const appRouter = t.router({
    hello: t.procedure.query(async function* () {
      using _finally = makeResource({}, cleanup);

      yield 'hello';
      yield 'world';
    }),
  });

  const client = createTRPCClient<typeof appRouter>({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  const result = await client.hello.query();

  for await (const item of result) {
    if (item === 'hello') {
      break;
    }
  }

  expect(cleanup).toHaveBeenCalled();
});

test('subscription', async () => {
  const t = initTRPC.create();

  const appRouter = t.router({
    hello: t.procedure.subscription(async function* () {
      yield 'hello';
      yield 'world';
    }),
  });

  const client = createTRPCClient<typeof appRouter>({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  const result = await new Promise<string[]>((resolve) => {
    const aggregated: string[] = [];
    client.hello.subscribe(undefined, {
      onData: (data) => {
        aggregated.push(data);
      },
      onComplete: () => {
        resolve(aggregated);
      },
    });
  });

  expect(result).toEqual(['hello', 'world']);
});

test('observable subscription', async () => {
  const t = initTRPC.create();
  const teardown = vi.fn();

  const appRouter = t.router({
    hello: t.procedure.subscription(() =>
      observable<string>((emit) => {
        emit.next('hello');
        emit.next('world');
        emit.complete();
        return teardown;
      }),
    ),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });

  const result = await new Promise<string[]>((resolve, reject) => {
    const aggregated: string[] = [];
    ctx.client.hello.subscribe(undefined, {
      onData: (data) => {
        aggregated.push(data);
      },
      onError: reject,
      onComplete: () => {
        resolve(aggregated);
      },
    });
  });

  expect(result).toEqual(['hello', 'world']);
  expect(ctx.onError).not.toHaveBeenCalled();
  expect(teardown).toHaveBeenCalledOnce();
});

test('observable subscription teardown runs on unsubscribe', async () => {
  const t = initTRPC.create();
  const teardown = vi.fn();

  const appRouter = t.router({
    hello: t.procedure.subscription(() =>
      observable<string>((emit) => {
        emit.next('hello');
        return teardown;
      }),
    ),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });

  const onData = vi.fn();
  const sub = ctx.client.hello.subscribe(undefined, { onData });

  await vi.waitFor(() => {
    expect(onData).toHaveBeenCalledWith('hello');
  });
  sub.unsubscribe();

  await vi.waitFor(() => {
    expect(teardown).toHaveBeenCalledOnce();
  });
});

test('subscription reconnects on errors', async () => {
  const t = initTRPC.create();

  let firstRun = true;

  const appRouter = t.router({
    hello: t.procedure.subscription(async function* () {
      if (firstRun) {
        yield 'hello';
        firstRun = false;
        throw new Error('test');
      }
      yield 'world';
    }),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });
  const { client } = ctx;

  const result = await new Promise<string[]>((resolve) => {
    const aggregated: string[] = [];
    client.hello.subscribe(undefined, {
      onData: (data) => {
        aggregated.push(data);
      },
      onComplete: () => {
        resolve(aggregated);
      },
    });
  });

  expect(ctx.onError).toHaveBeenCalledOnce();
  expect(ctx.onError.mock.calls).toMatchInlineSnapshot(`
    Array [
      Array [
        Object {
          "ctx": Object {},
          "error": [TRPCError: test],
          "input": undefined,
          "path": "hello",
          "type": "subscription",
        },
      ],
    ]
  `);

  expect(result).toEqual(['hello', 'world']);
});

test('subscription reconnects on errors with the last event id', async () => {
  const t = initTRPC.create();

  const events = Array.from({ length: 5 }, (_, i) => `event-${i}`);

  const appRouter = t.router({
    hello: t.procedure
      .input(
        z.object({
          lastEventId: z.string().optional(),
        }),
      )
      .subscription(async function* (opts) {
        const start = opts.input.lastEventId
          ? Number(opts.input.lastEventId) + 1
          : 0;
        for (let i = start; i < events.length; i++) {
          const data = events[i]!;
          yield tracked(String(i), data);
          // throw an error every second event
          if (i % 2 === 0) {
            throw new Error(`Threw on event ${i}`);
          }
        }
      }),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });
  const { client } = ctx;

  type Data = { id: string; data: string };
  const result = await new Promise<Data[]>((resolve) => {
    const aggregated: Data[] = [];
    client.hello.subscribe(
      {},
      {
        onData: (data) => {
          aggregated.push(data);
        },
        onComplete: () => {
          resolve(aggregated);
        },
      },
    );
  });

  expect(result).toMatchInlineSnapshot(`
    Array [
      Object {
        "data": "event-0",
        "id": "0",
      },
      Object {
        "data": "event-1",
        "id": "1",
      },
      Object {
        "data": "event-2",
        "id": "2",
      },
      Object {
        "data": "event-3",
        "id": "3",
      },
      Object {
        "data": "event-4",
        "id": "4",
      },
    ]
  `);
  expect(ctx.onError).toHaveBeenCalledTimes(3);
  expect(ctx.onError.mock.calls).toMatchInlineSnapshot(`
    Array [
      Array [
        Object {
          "ctx": Object {},
          "error": [TRPCError: Threw on event 0],
          "input": Object {},
          "path": "hello",
          "type": "subscription",
        },
      ],
      Array [
        Object {
          "ctx": Object {},
          "error": [TRPCError: Threw on event 2],
          "input": Object {
            "lastEventId": "0",
          },
          "path": "hello",
          "type": "subscription",
        },
      ],
      Array [
        Object {
          "ctx": Object {},
          "error": [TRPCError: Threw on event 4],
          "input": Object {
            "lastEventId": "2",
          },
          "path": "hello",
          "type": "subscription",
        },
      ],
    ]
  `);
});

test('subscription reconnects with an array input', async () => {
  const t = initTRPC.create();

  const receivedInputs: unknown[] = [];

  const appRouter = t.router({
    hello: t.procedure
      .input(z.array(z.string()))
      .subscription(async function* (opts) {
        receivedInputs.push(opts.input);
        for (let i = 0; i < 3; i++) {
          yield tracked(String(i), opts.input.join('|'));
          // fail the first connection once, so the client has to reconnect
          if (i === 0 && receivedInputs.length === 1) {
            throw new Error('Threw on event 0');
          }
        }
      }),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });

  type Data = { id: string; data: string };
  const result = await new Promise<Data[]>((resolve, reject) => {
    const aggregated: Data[] = [];
    ctx.client.hello.subscribe(['a', 'b'], {
      onData: (data) => {
        aggregated.push(data);
      },
      onComplete: () => {
        resolve(aggregated);
      },
      onError: reject,
    });
  });

  // without the fix the array is spread into an object and fails `z.array()`
  expect(receivedInputs).toEqual([
    ['a', 'b'],
    ['a', 'b'],
  ]);
  expect(result.map((entry) => entry.data)).toEqual([
    'a|b',
    'a|b',
    'a|b',
    'a|b',
  ]);
  expect(ctx.onError).toHaveBeenCalledTimes(1);
});

test('subscription reports a non-retryable error to `onError` with its original code', async () => {
  const t = initTRPC.create();

  const appRouter = t.router({
    hello: t.procedure.subscription(async function* () {
      yield 'hello';
      throw new TRPCError({ code: 'FORBIDDEN', message: 'no access' });
    }),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });
  const { client } = ctx;

  const received: string[] = [];
  const err = await new Promise<unknown>((resolve, reject) => {
    client.hello.subscribe(undefined, {
      onData: (data) => {
        received.push(data);
      },
      onError: resolve,
      onComplete: () => reject(new Error('expected the subscription to error')),
    });
  });

  assert(isTRPCClientError<typeof appRouter>(err));
  expect(received).toEqual(['hello']);
  // the subscriber gets the code that was thrown
  expect(err.data).toMatchObject({ code: 'FORBIDDEN' });

  // `onError` gets the same error, not one wrapping the client error
  expect(ctx.onError).toHaveBeenCalledOnce();
  expect(ctx.onError.mock.calls[0]?.[0].error.code).toBe('FORBIDDEN');
});

test('forwards origin error as cause when using localLink', async () => {
  const t = initTRPC.create();

  const appRouter = t.router({
    throwError: t.procedure.query(() => {
      throw new Error('original error');
    }),
    throwTRPCError: t.procedure.query(() => {
      throw new TRPCError({ code: 'UNAUTHORIZED', message: 'not allowed' });
    }),
  });

  const client = createTRPCClient<typeof appRouter>({
    links: [
      localLink({
        router: appRouter,
        createContext: async () => ({}),
      }),
    ],
  });

  {
    const err = await waitError(client.throwError.query());
    assert(isTRPCClientError<typeof appRouter>(err));
    expect(err.cause).toBeInstanceOf(Error);
    expect(err.cause?.message).toBe('original error');
  }

  {
    const err = await waitError(client.throwTRPCError.query());
    assert(isTRPCClientError<typeof appRouter>(err));
    expect(err.cause).toBeInstanceOf(TRPCError);
    expect((err.cause as TRPCError).code).toBe('UNAUTHORIZED');
    expect(err.cause?.message).toBe('not allowed');
  }
});

test('error formatting', async () => {
  const t = initTRPC.create({
    errorFormatter: (opts) => {
      return {
        ...opts.shape,
        data: {
          ...opts.shape.data,
          foo: 'bar' as const,
          stack: 'redacted',
        },
      };
    },
  });

  const appRouter = t.router({
    hello: t.procedure.query(() => {
      throw new Error('test');
    }),
    iterate: t.procedure.query(async function* () {
      yield 'hello';
      throw new TRPCError({
        code: 'BAD_GATEWAY',
      });
    }),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
  });
  const { client } = ctx;

  {
    const err = await waitError(client.hello.query());
    assert(isTRPCClientError<typeof appRouter>(err));

    expect(err.data).toMatchObject({
      foo: 'bar',
    });
    expect(err.shape).toMatchInlineSnapshot(`
      Object {
        "code": -32603,
        "data": Object {
          "code": "INTERNAL_SERVER_ERROR",
          "foo": "bar",
          "httpStatus": 500,
          "path": "hello",
          "stack": "redacted",
        },
        "message": "test",
      }
    `);
  }

  {
    const err = await waitError(
      run(async function () {
        for await (const _ of await client.iterate.query()) {
          // ..
        }
      }),
    );
    assert(isTRPCClientError<typeof appRouter>(err));

    expect(err.data).toMatchObject({
      foo: 'bar',
    });
    expect(err.shape).toMatchInlineSnapshot(`
      Object {
        "code": -32603,
        "data": Object {
          "code": "BAD_GATEWAY",
          "foo": "bar",
          "httpStatus": 502,
          "path": "iterate",
          "stack": "redacted",
        },
        "message": "BAD_GATEWAY",
      }
    `);
  }
});

test('with transformer', async () => {
  const t = initTRPC.create({
    transformer: superjson,
  });

  const appRouter = t.router({
    greeting: t.procedure.query(() => {
      return {
        foo: Promise.resolve('bar'),
      };
    }),
  });

  const ctx = localLinkClient<typeof appRouter>({
    router: appRouter,
    createContext: async () => ({}),
    transformer: superjson,
  });
  const { client } = ctx;

  const result = await client.greeting.query();

  expect(result.foo).toBeInstanceOf(Promise);

  expect(await result.foo).toBe('bar');
});

test('deprecated aliases point to localLink', () => {
  expect(unstable_localLink).toBe(localLink);
  expect(experimental_localLink).toBe(localLink);
});
