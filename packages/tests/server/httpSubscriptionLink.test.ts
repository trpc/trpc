import { EventEmitter, on } from 'node:events';
import { IterableEventEmitter } from './../../server/src/__tests__/iterableEventEmitter';
/// <reference types="vitest" />
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { fakeTimersResource } from '@trpc/server/__tests__/fakeTimersResource';
import {
  suppressLogs,
  suppressLogsUntil,
} from '@trpc/server/__tests__/suppressLogs';
import type {
  OperationResultEnvelope,
  TRPCClientError,
  TRPCLink,
} from '@trpc/client';
import {
  createTRPCClient,
  httpBatchStreamLink,
  httpSubscriptionLink,
  splitLink,
} from '@trpc/client';
import type { TRPCConnectionState } from '@trpc/client/unstable-internals';
import type { TRPCCombinedDataTransformer } from '@trpc/server';
import { initTRPC, tracked } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type {
  Deferred,
  RootConfig,
  Serialize,
  TrackedData,
} from '@trpc/server/unstable-core-do-not-import';
import { createDeferred, run } from '@trpc/server/unstable-core-do-not-import';
import { makeResource } from '@trpc/server/unstable-core-do-not-import/stream/utils/disposable';
import { uneval } from 'devalue';
import superjson from 'superjson';
import { z } from 'zod';
import { zAsyncIterable } from './zAsyncIterable';

const sleep = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms));

const returnSymbol = Symbol();

type MyEvents = {
  data: [Error | number | typeof returnSymbol];
};
const orderedResults: number[] = [];
function setup() {
  const onIterableInfiniteSpy =
    vi.fn<(args: { input: { lastEventId?: number } }) => void>();

  const ee = new IterableEventEmitter<MyEvents>();

  const t = initTRPC.create({
    transformer: superjson,
  });
  orderedResults.length = 0;
  const infiniteYields = vi.fn();

  const router = t.router({
    sub: {
      iterableEvent: t.procedure
        .output(
          zAsyncIterable({
            yield: z.number(),
            tracked: false,
          }),
        )
        .subscription(async function* (opts) {
          for await (const [thing] of ee.toIterable('data', {
            signal: opts.signal,
          })) {
            if (thing instanceof Error) {
              throw thing;
            }
            if (thing === returnSymbol) {
              return;
            }

            yield thing;
          }
        }),

      iterableInfinite: t.procedure
        .input(
          z.object({
            lastEventId: z.coerce.number().min(0).optional(),
          }),
        )
        .output(zAsyncIterable({ yield: z.number(), tracked: true }))
        .subscription(async function* (opts) {
          onIterableInfiniteSpy({
            input: opts.input,
          });
          let idx = opts.input.lastEventId ?? 0;
          while (true) {
            yield tracked(String(idx), idx);
            idx++;
            await sleep();
            infiniteYields();
          }
        }),
    },
  });

  const linkSpy: TRPCLink<typeof router> = () => {
    // here we just got initialized in the app - this happens once per app
    // useful for storing cache for instance
    return ({ next, op }) => {
      // this is when passing the result to the next link
      // each link needs to return an observable which propagates results
      return observable((observer) => {
        const unsubscribe = next(op).subscribe({
          next(value) {
            orderedResults.push(value.result.data as number);
            observer.next(value);
          },
          error: observer.error,
          complete: observer.complete,
        });
        return unsubscribe;
      });
    };
  };
  const opts = testServerAndClientResource(router, {
    server: {},
    client(opts) {
      return {
        links: [
          linkSpy,
          splitLink({
            condition: (op) => op.type === 'subscription',
            true: httpSubscriptionLink({
              url: opts.httpUrl,
              transformer: superjson,
            }),
            false: httpBatchStreamLink({
              url: opts.httpUrl,
              transformer: superjson,
            }),
          }),
        ],
      };
    },
  });
  return {
    ...opts,
    ee,
    infiniteYields,
    onIterableInfiniteSpy,
  };
}

test('iterable event', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const onStarted = vi.fn<() => void>();
  const onData = vi.fn<(data: number) => void>();
  const subscription = client.sub.iterableEvent.subscribe(undefined, {
    onStarted: onStarted,
    onData(it) {
      onData(it);
    },
  });

  await vi.waitFor(
    () => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    },
    {
      timeout: 3_000,
    },
  );

  ctx.ee.emit('data', 1);
  ctx.ee.emit('data', 2);

  await vi.waitFor(() => {
    expect(onData).toHaveBeenCalledTimes(2);
  });
  const onDataCalls = onData.mock.calls.map((call) => call[0]);
  expect(onDataCalls).toEqual([1, 2]);

  expect(ctx.ee.listenerCount('data')).toBe(1);

  subscription.unsubscribe();

  await vi.waitFor(() => {
    expect(ctx.onReqAborted).toHaveBeenCalledTimes(1);
  });

  expect(ctx.onErrorSpy).not.toHaveBeenCalled();

  await vi.waitFor(() => {
    expect(ctx.ee.listenerCount('data')).toBe(0);
  });
});

test('async iterable', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const subscription = client.sub.iterableEvent.subscribe(undefined);

  const results: number[] = [];
  const done = (async () => {
    for await (const value of subscription) {
      expectTypeOf(value).toEqualTypeOf<number>();
      results.push(value);
    }
  })();

  await vi.waitFor(() => {
    expect(ctx.ee.listenerCount('data')).toBe(1);
  });

  ctx.ee.emit('data', 1);
  ctx.ee.emit('data', 2);
  ctx.ee.emit('data', returnSymbol);

  // completion ends the loop
  await done;
  expect(results).toEqual([1, 2]);

  await vi.waitFor(() => {
    expect(ctx.ee.listenerCount('data')).toBe(0);
  });

  expect(ctx.onErrorSpy).not.toHaveBeenCalled();
});

test('async iterable - abort signal ends iteration', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const ac = new AbortController();
  const subscription = client.sub.iterableEvent.subscribe(undefined, {
    signal: ac.signal,
  });

  const results: number[] = [];
  const done = (async () => {
    for await (const value of subscription) {
      results.push(value);
    }
  })();

  await vi.waitFor(() => {
    expect(ctx.ee.listenerCount('data')).toBe(1);
  });

  ctx.ee.emit('data', 1);

  await vi.waitFor(() => {
    expect(results).toEqual([1]);
  });

  ac.abort();

  // aborting ends the iteration instead of leaving it hanging
  await done;

  await vi.waitFor(() => {
    expect(ctx.ee.listenerCount('data')).toBe(0);
  });
});

test('async iterable - reconnects and continues', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const subscription = client.sub.iterableInfinite.subscribe({});

  const results: number[] = [];
  const release = suppressLogs();
  try {
    for await (const value of subscription) {
      results.push(value.data);
      if (results.length === 3) {
        // sever the connection mid-iteration
        ctx.destroyConnections();
      }
      if (results.length >= 10) {
        break;
      }
    }
  } finally {
    release();
  }

  // initial subscription + one reconnect
  expect(ctx.onIterableInfiniteSpy).toHaveBeenCalledTimes(2);
  // each id is the previous one or the next one: the reconnect replays the
  // last id, and nothing is skipped
  expect(
    results.every((value, index) => {
      if (index === 0) {
        return true;
      }
      const step = value - results[index - 1]!;
      return step === 0 || step === 1;
    }),
  ).toBe(true);
  // values continue after the reconnect, replaying the last received id
  // the first connection has no lastEventId, so the stream starts at 0
  expect(results[0]).toBe(0);
  expect(results.at(-1)).toBeGreaterThanOrEqual(8);
});

test('async iterable - stop iterating early unsubscribes', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const subscription = client.sub.iterableInfinite.subscribe({
    lastEventId: 5,
  });

  const results: number[] = [];
  for await (const value of subscription) {
    expectTypeOf(value).toEqualTypeOf<{
      data: number;
      id: string;
    }>();
    results.push(value.data);
    if (results.length >= 3) {
      break;
    }
  }
  expect(results).toEqual([5, 6, 7]);

  await vi.waitFor(() => {
    expect(ctx.onReqAborted).toHaveBeenCalledTimes(1);
  });

  expect(ctx.onErrorSpy).not.toHaveBeenCalled();
});

test(
  'iterable event with error',
  {
    timeout: 60_000,
  },
  async () => {
    await using ctx = setup();
    const { client } = ctx;

    const onStarted =
      vi.fn<(args: { context: Record<string, unknown> | undefined }) => void>();
    const onData = vi.fn<(args: number) => void>();
    const onConnectionStateChange =
      vi.fn<
        (args: TRPCConnectionState<TRPCClientError<typeof ctx.router>>) => void
      >();
    const subscription = client.sub.iterableEvent.subscribe(undefined, {
      onStarted: onStarted,
      onData: onData,
      onConnectionStateChange,
    });

    await vi.waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });
    ctx.ee.emit('data', 1);

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(1);
    });

    ctx.ee.emit('data', new Error('test error'));

    await suppressLogsUntil(async () => {
      await vi.waitFor(
        async () => {
          expect(ctx.createContextSpy).toHaveBeenCalledTimes(2);
        },
        {
          timeout: 5_000,
        },
      );
    });

    ctx.ee.emit('data', 2);

    await vi.waitFor(
      () => {
        expect(onData).toHaveBeenCalledTimes(2);
      },
      {
        timeout: 10_000,
      },
    );

    subscription.unsubscribe();

    expect(onConnectionStateChange.mock.calls).toMatchInlineSnapshot(`
      Array [
        Array [
          Object {
            "error": null,
            "state": "connecting",
            "type": "state",
          },
        ],
        Array [
          Object {
            "error": null,
            "state": "pending",
            "type": "state",
          },
        ],
        Array [
          Object {
            "error": [TRPCClientError: test error],
            "state": "connecting",
            "type": "state",
          },
        ],
        Array [
          Object {
            "error": [TRPCClientError: Unknown error],
            "state": "connecting",
            "type": "state",
          },
        ],
        Array [
          Object {
            "error": null,
            "state": "pending",
            "type": "state",
          },
        ],
      ]
    `);
  },
);

test('iterable event with bad yield', async () => {
  await using ctx = setup();
  const onStarted = vi.fn<() => void>();
  const onData = vi.fn<(data: number) => void>();
  const onError = vi.fn<(err: TRPCClientError<typeof ctx.router>) => void>();
  const subscription = ctx.client.sub.iterableEvent.subscribe(undefined, {
    onStarted: onStarted,
    onData(it) {
      onData(it);
    },
    onError: onError,
  });

  await vi.waitFor(() => {
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  ctx.ee.emit('data', 1);
  ctx.ee.emit('data', 'NOT_A_NUMBER' as never);
  await vi.waitFor(() => {
    expect(ctx.onErrorSpy).toHaveBeenCalledTimes(1);
  });
  const serverError = ctx.onErrorSpy.mock.calls[0]![0].error;
  expect(serverError.code).toBe('INTERNAL_SERVER_ERROR');
  expect(serverError.message).toMatchInlineSnapshot(`
    "[
      {
        "expected": "number",
        "code": "invalid_type",
        "path": [],
        "message": "Invalid input: expected number, received string"
      }
    ]"
  `);

  subscription.unsubscribe();
});

test('disconnect and reconnect with an event id', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const onStarted =
    vi.fn<(args: { context: Record<string, unknown> | undefined }) => void>();
  const onData = vi.fn<(args: { data: number; id: string }) => void>();

  const onConnectionStateChange =
    vi.fn<
      (args: TRPCConnectionState<TRPCClientError<typeof ctx.router>>) => void
    >();
  const subscription = client.sub.iterableInfinite.subscribe(
    {},
    {
      onStarted: onStarted,
      onData(d) {
        onData(d);
      },
      onConnectionStateChange,
    },
  );

  await vi.waitFor(() => {
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  // @ts-expect-error lint makes this accessing annoying
  const es = onStarted.mock.calls[0]![0].context?.eventSource;
  assert(es instanceof EventSource);

  await vi.waitFor(() => {
    expect(onData.mock.calls.length).toBeGreaterThan(5);
  });

  expect(onData.mock.calls[0]![0]).toEqual({
    data: 0,
    id: '0',
  });

  expect(ctx.onIterableInfiniteSpy).toHaveBeenCalledTimes(1);

  expect(es.readyState).toBe(EventSource.OPEN);
  const release = suppressLogs();
  ctx.destroyConnections();
  await vi.waitFor(() => {
    expect(es.readyState).toBe(EventSource.CONNECTING);
  });

  release();

  const lastState = onConnectionStateChange.mock.calls.at(-1)![0];

  expect(lastState.state).toBe('connecting');
  expect(lastState.error).not.toBeNull();
  expect(lastState.error).toMatchInlineSnapshot(
    `[TRPCClientError: Unknown error]`,
  );

  await vi.waitFor(
    () => {
      expect(es.readyState).toBe(EventSource.OPEN);
    },
    {
      timeout: 3_000,
    },
  );
  expect(ctx.onIterableInfiniteSpy).toHaveBeenCalledTimes(2);
  const lastCall = ctx.onIterableInfiniteSpy.mock.calls.at(-1)![0];

  expect(lastCall.input.lastEventId).toBeGreaterThan(5);

  subscription.unsubscribe();
  expect(es.readyState).toBe(EventSource.CLOSED);

  // const lastEventId = onData.mock.calls.at(-1)[0]![0]!
  await vi.waitFor(() => {
    expect(ctx.onReqAborted).toHaveBeenCalledTimes(1);
  });
  await sleep(50);
  ctx.infiniteYields.mockClear();
  await sleep(50);
  expect(ctx.infiniteYields).toHaveBeenCalledTimes(0);
});

describe('auth / connectionParams', async () => {
  const USER_TOKEN = 'supersecret';
  type User = {
    id: string;
    username: string;
  };
  const USER_MOCK = {
    id: '123',
    username: 'KATT',
  } as const satisfies User;
  const t = initTRPC
    .context<{
      user: User | null;
    }>()
    .create();

  function setup() {
    const ee = new EventEmitter();
    const eeEmit = (data: number) => {
      ee.emit('data', data);
    };

    const appRouter = t.router({
      iterableEvent: t.procedure.subscription(async function* (opts) {
        for await (const data of on(ee, 'data', {
          signal: opts.signal,
        })) {
          const num = data[0] as number;
          yield {
            user: opts.ctx.user,
            num,
          };
        }
      }),
    });

    const opts = testServerAndClientResource(appRouter, {
      server: {
        async createContext(opts) {
          let user: User | null = null;
          if (opts.info.connectionParams?.['token'] === USER_TOKEN) {
            user = USER_MOCK;
          }

          return {
            user,
          };
        },
      },
    });

    return { ...opts, eeEmit };
  }
  type AppRouter = ReturnType<typeof setup>['router'];
  test('do a call without auth', async () => {
    await using ctx = setup();
    const client = createTRPCClient<AppRouter>({
      links: [
        httpSubscriptionLink({
          url: ctx.httpUrl,
        }),
      ],
    });

    // sub
    const onStarted = vi.fn<() => void>();
    const onData = vi.fn<(args: { user: User | null; num: number }) => void>();
    const subscription = client.iterableEvent.subscribe(undefined, {
      onStarted: onStarted,
      onData: onData,
    });

    await vi.waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });

    ctx.eeEmit(1);

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(1);
    });

    subscription.unsubscribe();

    expect(onData.mock.calls[0]![0]).toEqual({
      user: null,
      num: 1,
    });
  });

  test('with auth', async () => {
    await using ctx = setup();
    const client = createTRPCClient<AppRouter>({
      links: [
        httpSubscriptionLink({
          url: ctx.httpUrl,

          connectionParams: async () => {
            return {
              token: USER_TOKEN,
            };
          },
        }),
      ],
    });

    // sub
    const onStarted = vi.fn<() => void>();
    const onData = vi.fn<(args: { user: User | null; num: number }) => void>();
    const subscription = client.iterableEvent.subscribe(undefined, {
      onStarted: onStarted,
      onData: onData,
    });

    await vi.waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });

    ctx.eeEmit(1);

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(1);
    });

    subscription.unsubscribe();

    expect(onData.mock.calls[0]![0]).toEqual({
      user: USER_MOCK,
      num: 1,
    });
  });
});

describe('headers / eventSourceOptions', async () => {
  const USER_TOKEN = 'supersecret';
  type User = {
    id: string;
    username: string;
  };
  const USER_MOCK = {
    id: '123',
    username: 'KATT',
  } as const satisfies User;
  const t = initTRPC
    .context<{
      user: User | null;
      op?: { type: string; path: string };
    }>()
    .create();

  function setup() {
    const ee = new EventEmitter();
    const eeEmit = (data: number) => {
      ee.emit('data', data);
    };

    const appRouter = t.router({
      iterableEvent: t.procedure.subscription(async function* (opts) {
        for await (const data of on(ee, 'data', {
          signal: opts.signal,
        })) {
          const num = data[0] as number;
          yield {
            user: opts.ctx.user,
            op: opts.ctx.op,
            num,
          };
        }
      }),
    });

    const opts = testServerAndClientResource(appRouter, {
      server: {
        async createContext(opts) {
          let user: User | null = null;
          const token = opts.req?.headers?.['token'];
          if (token === USER_TOKEN) {
            user = USER_MOCK;
          }

          const type = opts.req?.headers?.['op-type'];
          const path = opts.req?.headers?.['op-path'];

          let op: { type: string; path: string } | undefined;
          if (typeof type === 'string' && typeof path === 'string') {
            op = { type, path };
          }

          return {
            user,
            op,
          };
        },
      },
    });

    return { ...opts, eeEmit };
  }
  type AppRouter = ReturnType<typeof setup>['router'];
  test('do a call without auth', async () => {
    await using ctx = setup();
    const client = createTRPCClient<AppRouter>({
      links: [
        httpSubscriptionLink({
          url: ctx.httpUrl,
        }),
      ],
    });

    // sub
    const onStarted = vi.fn<() => void>();
    const onData = vi.fn<(args: { user: User | null; num: number }) => void>();
    const subscription = client.iterableEvent.subscribe(undefined, {
      onStarted: onStarted,
      onData: onData,
    });

    await vi.waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });

    ctx.eeEmit(1);

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(1);
    });

    subscription.unsubscribe();

    expect(onData.mock.calls[0]![0]).toEqual({
      user: null,
      op: undefined,
      num: 1,
    });
  });

  test('with auth', async () => {
    await using ctx = setup();
    const client = createTRPCClient<AppRouter>({
      links: [
        httpSubscriptionLink({
          url: ctx.httpUrl,

          eventSourceOptions: async ({ op }) => {
            return {
              headers: {
                token: USER_TOKEN,
                'op-type': op.type,
                'op-path': op.path,
              },
            };
          },
        }),
      ],
    });

    // sub
    const onStarted = vi.fn<() => void>();
    const onData = vi.fn<(args: { user: User | null; num: number }) => void>();
    const subscription = client.iterableEvent.subscribe(undefined, {
      onStarted: onStarted,
      onData: onData,
    });

    await vi.waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });

    ctx.eeEmit(1);

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(1);
    });

    subscription.unsubscribe();

    expect(onData.mock.calls[0]![0]).toEqual({
      user: USER_MOCK,
      op: { type: 'subscription', path: 'iterableEvent' },
      num: 1,
    });
  });
});

describe('transformers / different serialize-deserialize', async () => {
  const transformer: TRPCCombinedDataTransformer = {
    input: superjson,
    output: {
      serialize: (object: any) => uneval(object),
      deserialize: (object: any) => {
        return eval(`(${object})`);
      },
    },
  };
  const t = initTRPC.create({ transformer });

  function setup() {
    const ee = new EventEmitter();
    const eeEmit = (data: number) => {
      ee.emit('data', data);
    };

    const appRouter = t.router({
      iterableEvent: t.procedure.subscription(async function* (opts) {
        for await (const data of on(ee, 'data', {
          signal: opts.signal,
        })) {
          const num = data[0] as number;
          yield tracked(String(num), { num });
        }
      }),
    });

    const opts = testServerAndClientResource(appRouter, {});

    return { ...opts, eeEmit };
  }

  type AppRouter = ReturnType<typeof setup>['router'];
  test('serializes correctly', async () => {
    await using ctx = setup();
    const client = createTRPCClient<AppRouter>({
      links: [
        httpSubscriptionLink({
          url: ctx.httpUrl,
          transformer,
        }),
      ],
    });

    const onStarted = vi.fn<() => void>();
    const onData =
      vi.fn<(args: { id: string; data: { num: number } }) => void>();
    const subscription = client.iterableEvent.subscribe(undefined, {
      onStarted: onStarted,
      onData: onData,
    });

    await vi.waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });

    ctx.eeEmit(1);

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(1);
    });

    subscription.unsubscribe();

    expect(onData.mock.calls[0]![0]).toEqual({
      id: '1',
      data: { num: 1 },
    });
  });
});

describe('tracked and untracked yields', () => {
  type Yield = { id?: string; data: string };

  function getCtx(sse?: RootConfig<any>['sse']) {
    const ee = new EventEmitter();
    const onConnection = vi.fn<(lastEventId: string | undefined) => void>();

    const t = initTRPC.create({ sse });
    const router = t.router({
      mixed: t.procedure
        .input(z.object({ lastEventId: z.string().optional() }).optional())
        .subscription(async function* (opts) {
          onConnection(opts.input?.lastEventId);
          for await (const [value] of on(ee, 'data', {
            signal: opts.signal,
          })) {
            const { id, data } = value as Yield;
            yield id ? tracked(id, data) : data;
          }
        }),
    });

    const opts = testServerAndClientResource(router, {
      clientLink: 'httpSubscriptionLink',
    });

    return {
      ...opts,
      onConnection,
      emit: (value: Yield) => ee.emit('data', value),
      listenerCount: () => ee.listenerCount('data'),
    };
  }

  test('untracked yields after a tracked yield do not get its id', async () => {
    await using ctx = getCtx();
    const onData = vi.fn();
    const sub = ctx.client.mixed.subscribe(undefined, { onData });

    await vi.waitFor(() => {
      expect(ctx.listenerCount()).toBe(1);
    });
    ctx.emit({ id: '1', data: 'first' });
    ctx.emit({ data: 'second' });
    ctx.emit({ id: '2', data: 'third' });
    ctx.emit({ data: 'fourth' });
    ctx.emit({ data: 'fifth' });

    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(5);
    });
    expect(onData.mock.calls.map((call) => call[0])).toEqual([
      { id: '1', data: 'first' },
      'second',
      { id: '2', data: 'third' },
      'fourth',
      'fifth',
    ]);

    sub.unsubscribe();
  });

  test('EventSource reconnect after an untracked yield resumes from the last tracked id', async () => {
    await using ctx = getCtx();
    const onData = vi.fn();
    const sub = ctx.client.mixed.subscribe(undefined, { onData });

    await vi.waitFor(() => {
      expect(ctx.listenerCount()).toBe(1);
    });
    ctx.emit({ id: '1', data: 'first' });
    ctx.emit({ data: 'second' });
    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(2);
    });

    const release = suppressLogs();
    ctx.destroyConnections();
    await vi.waitFor(
      () => {
        expect(ctx.onConnection).toHaveBeenCalledTimes(2);
      },
      { timeout: 3_000 },
    );
    release();

    expect(ctx.onConnection.mock.calls).toEqual([[undefined], ['1']]);

    await vi.waitFor(() => {
      expect(ctx.listenerCount()).toBe(1);
    });
    ctx.emit({ data: 'third' });
    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(3);
    });
    expect(onData.mock.calls.map((call) => call[0])).toEqual([
      { id: '1', data: 'first' },
      'second',
      'third',
    ]);

    sub.unsubscribe();
  });

  test('reconnect after inactivity following an untracked yield resumes from the last tracked id', async () => {
    await using ctx = getCtx({
      client: { reconnectAfterInactivityMs: 300 },
    });
    const onData = vi.fn();
    const sub = ctx.client.mixed.subscribe(undefined, { onData });

    await vi.waitFor(() => {
      expect(ctx.listenerCount()).toBe(1);
    });
    ctx.emit({ id: '1', data: 'first' });
    ctx.emit({ data: 'second' });
    await vi.waitFor(() => {
      expect(onData).toHaveBeenCalledTimes(2);
    });

    await vi.waitFor(
      () => {
        expect(ctx.onConnection).toHaveBeenCalledTimes(2);
      },
      { timeout: 3_000 },
    );
    expect(ctx.onConnection.mock.calls[1]).toEqual(['1']);

    sub.unsubscribe();
  });
});

test('SSE pings support a frozen async iterator', async () => {
  const t = initTRPC.create({ sse: { ping: { enabled: true } } });
  const close = vi.fn(async () => ({ done: true, value: undefined }) as const);
  const router = t.router({
    feed: t.procedure.subscription(() => ({
      [Symbol.asyncIterator]() {
        const values = ['ready'].values();
        return Object.freeze({
          next: async () => values.next(),
          return: close,
        });
      },
    })),
  });
  await using ctx = testServerAndClientResource(router);
  const response = await fetch(`${ctx.httpUrl}/feed`);
  const body = await response.text();

  expect(body).toContain('data: "ready"');
  expect(body).toContain('event: return');
  expect(close).toHaveBeenCalledOnce();
});

describe('per-subscription SSE options', () => {
  test('selects options from the request context and procedure metadata', async () => {
    type Context = { timeoutMs: number };
    type Meta = { live: boolean };
    const t = initTRPC
      .context<Context>()
      .meta<Meta>()
      .create({
        sse: ({ ctx, meta }) => {
          expectTypeOf(ctx).toEqualTypeOf<Context>();
          expectTypeOf(meta).toEqualTypeOf<Meta | undefined>();
          if (meta?.live) {
            return { client: { reconnectAfterInactivityMs: ctx.timeoutMs } };
          }
          return undefined;
        },
      });
    const router = t.router({
      live: t.procedure.meta({ live: true }).subscription(async function* () {
        yield 'ok';
      }),
    });
    await using server = testServerAndClientResource(router, {
      server: { createContext: () => ({ timeoutMs: 20_000 }) },
    });
    const response = await fetch(`${server.httpUrl}/live`);
    expect(await response.text()).toContain(
      'event: connected\ndata: {"reconnectAfterInactivityMs":20000}',
    );
  });

  test('streams a callback error using the default connection options', async () => {
    const t = initTRPC.create({
      sse: () => {
        throw new Error('Could not select SSE options');
      },
    });
    const router = t.router({
      feed: t.procedure.subscription(async function* () {
        yield 'unexpected';
      }),
    });
    await using server = testServerAndClientResource(router);
    const response = await fetch(`${server.httpUrl}/feed`);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const body = await response.text();
    expect(body).toContain('event: connected\ndata: {}');
    expect(body).toContain('event: serialized-error');
    expect(body).toContain('"message":"Could not select SSE options"');
    expect(body).not.toContain('data: "unexpected"');
  });

  test('uses the procedure path for pings, the reconnect timeout, and the connection duration', async () => {
    const paths: string[] = [];
    const t = initTRPC.create({
      pathSeparator: '~',
      sse: ({ path }) => {
        paths.push(path);
        if (path === 'feed.live') {
          return {
            ping: { enabled: true, intervalMs: 5_000 },
            client: { reconnectAfterInactivityMs: 20_000 },
            maxDurationMs: 10_000,
          };
        }
        return { client: { reconnectAfterInactivityMs: 180_000 } };
      },
    });
    const finish = createDeferred();
    const feed = t.procedure.subscription(async function* () {
      yield 'ready';
      await finish.promise;
      yield 'finished';
    });
    const router = t.router({
      feed: { live: feed, digest: feed },
      health: t.procedure.query(() => 'ok'),
    });
    await using ctx = testServerAndClientResource(router);
    expect(await ctx.client.health.query()).toBe('ok');
    using timers = fakeTimersResource();
    const [live, digest] = await Promise.all([
      fetch(`${ctx.httpUrl}/feed~live`),
      fetch(`${ctx.httpUrl}/feed~digest`),
    ]);

    await timers.advanceTimersByTimeAsync(10_000);
    finish.resolve();
    const [liveBody, digestBody] = await Promise.all([
      live.text(),
      digest.text(),
    ]);
    expect(liveBody).toContain(
      'event: connected\ndata: {"reconnectAfterInactivityMs":20000}',
    );
    expect(liveBody).toContain('event: ping');
    expect(liveBody).not.toContain('data: "finished"');
    expect(digestBody).toContain(
      'event: connected\ndata: {"reconnectAfterInactivityMs":180000}',
    );
    expect(digestBody).not.toContain('event: ping');
    expect(digestBody).toContain('data: "finished"');
    expect(paths.sort()).toEqual(['feed.digest', 'feed.live']);
  });

  test('can disable one subscription and use the defaults for another', async () => {
    const t = initTRPC.create({
      sse: ({ path }) => (path === 'disabled' ? { enabled: false } : undefined),
    });
    const sub = t.procedure.subscription(async function* () {
      yield 'ok';
    });
    await using ctx = testServerAndClientResource(
      t.router({ disabled: sub, allowed: sub }),
    );

    const disabled = await fetch(`${ctx.httpUrl}/disabled`);
    expect(await disabled.text()).toContain('"code":"METHOD_NOT_SUPPORTED"');
    const allowed = await fetch(`${ctx.httpUrl}/allowed`);
    const body = await allowed.text();
    expect(body).toContain('event: connected\ndata: {}');
    expect(body).toContain('data: "ok"');
  });
});

describe('timeouts', async () => {
  interface CtxOpts {
    sse?: RootConfig<any>['sse'];
  }
  const getCtx = (ctxOpts: CtxOpts) => {
    const results: number[] = [];

    const onConnection = vi.fn<() => void>();

    const t = initTRPC.create({
      transformer: superjson,
      sse: ctxOpts.sse,
    });

    let deferred: Deferred<void> = createDeferred();

    const router = t.router({
      infinite: t.procedure
        .input(
          z
            .object({
              lastEventId: z.coerce.number().min(0).optional(),
            })
            .optional(),
        )
        .subscription(async function* (opts) {
          onConnection();
          let idx = opts.input?.lastEventId ?? 0;
          while (true) {
            idx++;
            await deferred.promise;
            deferred = createDeferred();
            yield tracked(String(idx), idx);
          }
        }),
    });

    const operations: OperationResultEnvelope<
      unknown,
      TRPCClientError<typeof router>
    >[] = [];

    const linkSpy: TRPCLink<typeof router> = () => {
      // here we just got initialized in the app - this happens once per app
      // useful for storing cache for instance
      return ({ next, op }) => {
        // this is when passing the result to the next link
        // each link needs to return an observable which propagates results
        return observable((observer) => {
          const unsubscribe = next(op).subscribe({
            next(envelope) {
              if (!envelope.result.type || envelope.result.type === 'data') {
                results.push((envelope.result.data as any).data);
              }

              const op = { ...envelope };
              if (op.context?.['eventSource']) {
                op.context['eventSource'] = '[redacted]';
              }
              operations.push(envelope);
              observer.next(envelope);
            },
            error: observer.error,
            complete: observer.complete,
          });
          return unsubscribe;
        });
      };
    };
    const opts = testServerAndClientResource(router, {
      server: {},
      client(opts) {
        return {
          links: [
            linkSpy,
            httpSubscriptionLink({
              url: opts.httpUrl,
              transformer: superjson,
            }),
          ],
        };
      },
    });
    return {
      ...opts,
      deferred: () => deferred,
      results: results,
      operations: operations,
      onConnection,
    };
  };

  test('works', async () => {
    const opts = {
      sse: {
        client: {
          reconnectAfterInactivityMs: 1_000,
        },
      },
    } as const satisfies CtxOpts;

    using timers = fakeTimersResource();
    await using ctx = getCtx(opts);
    const ac = new AbortController();
    ctx.client.infinite.subscribe(undefined, { signal: ac.signal });

    ctx.deferred().resolve();

    await vi.waitFor(async () => {
      expect(ctx.results).toHaveLength(1);
    });

    await timers.advanceTimersByTimeAsync(
      opts.sse.client.reconnectAfterInactivityMs + 100,
    );

    await vi.waitFor(async () => {
      expect(ctx.onConnection).toHaveBeenCalledTimes(2);
    });

    ctx.deferred().resolve();

    await vi.waitFor(async () => {
      expect(ctx.results).toEqual([1, 2]);
    });

    const connectedOpts = ctx.operations
      .map((op) => op.result)
      .filter((op) => op.type === 'state' && op.state === 'connecting');

    expect(connectedOpts).toHaveLength(2);

    const last = connectedOpts.at(-1)!;
    expect(last.error).not.toBeFalsy();
    expect(last.error).toMatchInlineSnapshot(
      `[TRPCClientError: Timeout of 1000ms reached while waiting for a response]`,
    );

    ac.abort();
  });

  test('does not timeout if ping is enabled', async () => {
    const opts = {
      sse: {
        ping: {
          enabled: true,
          intervalMs: 1_000,
        },
        client: {
          reconnectAfterInactivityMs: 10_000,
        },
      },
    } as const satisfies CtxOpts;

    using timers = fakeTimersResource();
    await using ctx = getCtx(opts);
    const ac = new AbortController();
    ctx.client.infinite.subscribe(undefined, { signal: ac.signal });

    ctx.deferred().resolve();

    await vi.waitFor(async () => {
      expect(ctx.results).toHaveLength(1);
    });

    await timers.advanceTimersByTimeAsync(
      opts.sse.client.reconnectAfterInactivityMs * 10,
    );

    expect(ctx.onConnection).toHaveBeenCalledTimes(1);

    ctx.deferred().resolve();

    await vi.waitFor(async () => {
      expect(ctx.results).toEqual([1, 2]);
    });

    const connectedOpts = ctx.operations
      .map((op) => op.result)
      .filter((op) => op.type === 'state' && op.state === 'connecting');

    expect(connectedOpts).toHaveLength(1);

    ac.abort();
  });
});

test('cancel subscription by returning on the server', async () => {
  await using ctx = setup();
  const onStartedSpy = vi.fn();
  const onDataSpy = vi.fn();
  const onCompleteSpy = vi.fn();
  const onErrorSpy = vi.fn();
  const onStoppedSpy = vi.fn();
  const onConnectionStateChangeSpy = vi.fn();
  const sub = ctx.client.sub.iterableEvent.subscribe(undefined, {
    onData: onDataSpy,
    onStarted: onStartedSpy,
    onComplete: onCompleteSpy,
    onError: onErrorSpy,
    onStopped: onStoppedSpy,
    onConnectionStateChange: onConnectionStateChangeSpy,
  });

  await vi.waitFor(() => {
    expect(onStartedSpy).toHaveBeenCalledTimes(1);
  });

  const es = onStartedSpy.mock.calls[0]![0].context?.eventSource;
  assert(es instanceof EventSource);

  expect(es.readyState).toBe(EventSource.OPEN);

  // yield
  ctx.ee.emit('data', 1);

  await vi.waitFor(() => {
    expect(onDataSpy).toHaveBeenCalledTimes(1);
  });
  expect(onDataSpy.mock.calls).toMatchInlineSnapshot(`
    Array [
      Array [
        1,
      ],
    ]
  `);
  expect(es.readyState).toBe(EventSource.OPEN);
  ctx.ee.emit('data', returnSymbol);

  await vi.waitFor(() => {
    expect(onStoppedSpy).toHaveBeenCalledTimes(1);
  });
  await vi.waitFor(() => {
    expect(onCompleteSpy).toHaveBeenCalledTimes(1);
  });

  expect(onConnectionStateChangeSpy.mock.calls.flat()).toMatchInlineSnapshot(`
    Array [
      Object {
        "error": null,
        "state": "connecting",
        "type": "state",
      },
      Object {
        "error": null,
        "state": "pending",
        "type": "state",
      },
      Object {
        "error": null,
        "state": "idle",
        "type": "state",
      },
    ]
  `);

  expect(es.readyState).toBe(EventSource.CLOSED);

  expect(onErrorSpy).not.toHaveBeenCalled();

  sub.unsubscribe();
});

function createPuller(): PromiseLike<void> & {
  pull: () => void;
  reject: (err: unknown) => void;
} {
  let deferred = createDeferred();

  return {
    pull: () => {
      deferred.resolve();
    },
    reject: (err: unknown) => {
      deferred.reject(err);
    },
    then(onFulfilled, onRejected) {
      return deferred.promise.then(onFulfilled, onRejected).then((res) => {
        deferred = createDeferred();
        return res;
      });
    },
  };
}

test('tracked() without transformer', async () => {
  /**
   * Test resource
   */
  function getCtxResource() {
    const t = initTRPC.create({});

    const puller = createPuller();
    const finallySpy = vi.fn();
    const onAbortSpy = vi.fn();

    const router = t.router({
      iterableInfinite: t.procedure
        .input(
          z.object({
            lastEventId: z.coerce.number().min(0).optional(),
          }),
        )
        .subscription(async function* (opts) {
          opts.signal?.addEventListener(
            'abort',
            (reason) => {
              onAbortSpy(reason);
              puller.reject(reason);
            },
            { once: true },
          );
          try {
            let idx = opts.input.lastEventId ?? 0;
            while (!opts.signal!.aborted) {
              idx++;
              yield tracked(String(idx), idx);
              await puller;
            }
          } finally {
            finallySpy();
          }
        }),
    });

    const opts = testServerAndClientResource(router, {
      server: {},
      client(opts) {
        return {
          links: [
            splitLink({
              condition: (op) => op.type === 'subscription',
              true: httpSubscriptionLink({
                url: opts.httpUrl,
              }),
              false: httpBatchStreamLink({
                url: opts.httpUrl,
              }),
            }),
          ],
        };
      },
    });
    return {
      ...opts,
      puller,
      finallySpy,
      onAbortSpy,
    };
  }
  await using ctx = getCtxResource();

  const results: number[] = [];

  const sub = ctx.client.iterableInfinite.subscribe(
    {},
    {
      onData: (envelope) => {
        expectTypeOf(envelope.data).toBeNumber();

        results.push(envelope.data);
      },
    },
  );

  await vi.waitFor(() => {
    expect(results).toHaveLength(1);
  });

  ctx.puller.pull();

  await vi.waitFor(() => {
    expect(results).toHaveLength(2);
  });

  ctx.puller.pull();

  await vi.waitFor(() => {
    expect(results).toEqual([1, 2, 3]);
  });

  sub.unsubscribe();

  await vi.waitFor(() => {
    expect(ctx.finallySpy).toHaveBeenCalledTimes(1);
  });
});

// regression test for https://github.com/trpc/trpc/issues/6193
test('server should not hang when client cancels subscription', async () => {
  await using ctx = run(() => {
    const t = initTRPC.create();

    const onFinally = vi.fn();
    const onError = vi.fn();
    const router = t.router({
      sub: t.procedure.subscription(async function* (opts) {
        assert(opts.signal, 'no signal received');
        try {
          let idx = 0;
          while (!opts.signal.aborted) {
            yield `hi ${idx++}`;
            // We must yield to the event loop to allow I/O events to be processed.
            // `await sleep(0)` uses `setTimeout(..., 0)`, which schedules a "macrotask".
            // This allows the event loop to complete its current work, process I/O (like a client disconnect),
            // and then resume the generator.
            //
            // Using `await new Promise(resolve => process.nextTick(resolve))` or `await Promise.resolve()` would not work.
            // They schedule "microtasks" which would execute before the next event loop phase,
            // creating a "hot loop" that starves I/O and prevents the disconnect event from being processed.
            await sleep(0);
          }
        } catch (err) {
          onError(err);
        } finally {
          expect(opts.signal.aborted).toBe(true);
          onFinally();
        }
      }),
    });

    const opts = testServerAndClientResource(router);
    return {
      ...opts,
      onFinally,
      onError,
    };
  });

  const results = await new Promise<string[]>((resolve) => {
    const results: string[] = [];

    const sub = ctx.client.sub.subscribe(undefined, {
      onData: (data) => {
        results.push(data);
        if (results.length === 3) {
          sub.unsubscribe();
          resolve(results);
        }
      },
    });
  });

  await vi.waitFor(() => {
    expect(ctx.onFinally).toHaveBeenCalledTimes(1);
  });
  expect(ctx.onError).not.toHaveBeenCalled();

  expect(results).toMatchInlineSnapshot(`
    Array [
      "hi 0",
      "hi 1",
      "hi 2",
    ]
  `);
});

test('recipe: pull data in a loop', async () => {
  type Post = {
    id: string;
    title: string;
    createdAt: Date;
  };
  await using ctx = run(() => {
    const t = initTRPC.create();

    const posts: Post[] = [
      {
        id: '1',
        title: 'Post 1',
        createdAt: new Date('2021-01-01'),
      },
    ];

    function addPost(post: Post) {
      posts.push(post);
    }

    async function getPosts(lastEventId: Date | null): Promise<Post[]> {
      if (!lastEventId) {
        return posts;
      }
      return posts.filter((post) => post.createdAt > lastEventId);
    }

    const onFinally = vi.fn();
    const onError = vi.fn();
    const router = t.router({
      sub: t.procedure
        .input(
          z.object({
            lastEventId: z.coerce.date().nullish(),
          }),
        )
        .subscription(async function* (opts) {
          assert(opts.signal, 'no signal received');
          try {
            let lastEventId = opts.input.lastEventId ?? null;
            while (!opts.signal.aborted) {
              const posts = await getPosts(lastEventId);
              for (const post of posts) {
                yield tracked(post.createdAt.toJSON(), post);
                lastEventId = post.createdAt;
              }
              // Sleep to allow I/O events to be processed.
              // In a real app, it'd prob be `sleep(1000)` or similar
              await sleep(0);
            }
          } catch (err) {
            onError(err);
          } finally {
            expect(opts.signal.aborted).toBe(true);
            onFinally();
          }
        }),
    });

    const opts = testServerAndClientResource(router);
    return {
      ...opts,
      onFinally,
      onError,
      addPost,
    };
  });

  const receivedPosts: TrackedData<Serialize<Post>>[] = [];

  const sub = ctx.client.sub.subscribe(
    {} /* initial input */,
    {
      onData: (data) => {
        receivedPosts.push(data);
      },
    },
  );

  // wait for initial post
  await vi.waitFor(() => {
    expect(receivedPosts).toHaveLength(1);
  });

  // add a new post and wait for it to be received
  ctx.addPost({
    id: '2',
    title: 'Post 2',
    createdAt: new Date('2021-01-02'),
  });

  await vi.waitFor(() => {
    expect(receivedPosts).toHaveLength(2);
  });

  sub.unsubscribe();

  await vi.waitFor(() => {
    expect(ctx.onFinally).toHaveBeenCalledTimes(1);
  });
  expect(ctx.onError).not.toHaveBeenCalled();

  expect(receivedPosts.map((p) => p.data.title)).toMatchInlineSnapshot(`
    Array [
      "Post 1",
      "Post 2",
    ]
  `);
});

// regression test for https://github.com/trpc/trpc/issues/6991
test('maxDurationMs should abort subscription even when not yielding', async () => {
  const MAX_DURATION_MS = 100;

  using fakeTimers = fakeTimersResource();
  await using ctx = run(() => {
    const t = initTRPC.create({
      sse: {
        maxDurationMs: MAX_DURATION_MS,
      },
    });

    const onSignalAborted = vi.fn();
    const onFinally = vi.fn();

    const router = t.router({
      // biome-ignore lint/correctness/useYield: intentionally non-yielding to test maxDurationMs abort behavior
      sub: t.procedure.subscription(async function* (opts) {
        assert(opts.signal, 'no signal received');
        try {
          // Listen for abort signal
          opts.signal.addEventListener('abort', onSignalAborted);

          // Simulate a subscription that never yields - just waits forever
          // This should be interrupted by maxDurationMs via the abort signal
          while (!opts.signal.aborted) {
            await sleep(10);
          }
        } finally {
          onFinally();
        }
      }),
    });

    const opts = testServerAndClientResource(router);
    return {
      ...opts,
      onSignalAborted,
      onFinally,
    };
  });

  const onError = vi.fn();
  const onStarted = vi.fn();
  const sub = ctx.client.sub.subscribe(undefined, {
    onError,
    onStarted,
  });
  await vi.waitFor(() => {
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  await fakeTimers.advanceTimersByTimeAsync(MAX_DURATION_MS);

  expect(ctx.onSignalAborted).toHaveBeenCalledTimes(1);

  // Verify the subscription handler completed
  await vi.waitFor(() => {
    expect(ctx.onFinally).toHaveBeenCalledTimes(1);
  });
  expect(onError).not.toHaveBeenCalled();

  sub.unsubscribe();
});

test('timer does not leak after subscription ends', async () => {
  const nonce = Math.floor(Math.random() * 1000);
  const MAX_DURATION_MS = 60_000 * 60 * 24 + nonce; // 1 day + nonce

  using timeoutSpies = run(() => {
    const setTimeoutSpy = vi.spyOn(global, 'setTimeout');
    const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout');
    return makeResource(
      {
        setTimeoutSpy,
        clearTimeoutSpy,
      },
      () => {
        setTimeoutSpy.mockReset();
        clearTimeoutSpy.mockReset();
      },
    );
  });

  await using ctx = run(() => {
    const t = initTRPC.create({
      sse: {
        maxDurationMs: MAX_DURATION_MS,
      },
    });

    const onSignalAborted = vi.fn();
    const onFinally = vi.fn();

    const router = t.router({
      // biome-ignore lint/correctness/useYield: intentionally non-yielding to test maxDurationMs abort behavior
      sub: t.procedure.subscription(async function* (opts) {
        assert(opts.signal, 'no signal received');
        try {
          // Listen for abort signal
          opts.signal.addEventListener('abort', onSignalAborted);

          // Simulate a subscription that never yields - just waits forever
          // This should be interrupted by maxDurationMs via the abort signal
          while (!opts.signal.aborted) {
            await sleep(10);
          }
        } finally {
          onFinally();
        }
      }),
    });

    const opts = testServerAndClientResource(router);
    return {
      ...opts,
      onSignalAborted,
      onFinally,
    };
  });

  const onError = vi.fn();
  const onStarted = vi.fn();
  const sub = ctx.client.sub.subscribe(undefined, {
    onError,
    onStarted,
  });
  await vi.waitFor(() => {
    expect(onStarted).toHaveBeenCalledTimes(1);
  });
  // calls to setTimeout:
  const maxDurationTimerIndex = timeoutSpies.setTimeoutSpy.mock.calls.findIndex(
    (args) => args[1] === MAX_DURATION_MS,
  );
  expect(maxDurationTimerIndex).not.toBe(-1);
  const maxDurationTimerResult =
    timeoutSpies.setTimeoutSpy.mock.results[maxDurationTimerIndex];
  assert(maxDurationTimerResult?.type === 'return');

  expect(timeoutSpies.clearTimeoutSpy).not.toHaveBeenCalledWith(
    maxDurationTimerResult.value,
  );

  sub.unsubscribe();

  // Verify the subscription handler completed
  await vi.waitFor(() => {
    expect(ctx.onFinally).toHaveBeenCalledTimes(1);
  });

  expect(timeoutSpies.clearTimeoutSpy).toHaveBeenCalledWith(
    maxDurationTimerResult.value,
  );
});

// regression test for https://github.com/trpc/trpc/issues/7094
// Tests that the client reconnects after maxDurationMs causes
// the server to end the SSE connection, and continues receiving
// data via tracked() event ID resumption.
test(
  'regression #7094: maxDurationMs should reconnect and continue receiving data',
  { timeout: 10_000 },
  async () => {
    const MAX_DURATION_MS = 500;

    const onConnection = vi.fn<() => void>();
    const results: number[] = [];
    let deferred: Deferred<void> = createDeferred();

    const t = initTRPC.create({
      transformer: superjson,
      sse: {
        maxDurationMs: MAX_DURATION_MS,
      },
    });

    const router = t.router({
      sub: t.procedure
        .input(
          z
            .object({
              lastEventId: z.coerce.number().min(0).optional(),
            })
            .optional(),
        )
        .subscription(async function* (opts) {
          onConnection();
          let idx = opts.input?.lastEventId ?? 0;
          while (!opts.signal?.aborted) {
            idx++;
            await deferred.promise;
            deferred = createDeferred();
            yield tracked(String(idx), idx);
          }
        }),
    });

    const linkSpy: TRPCLink<typeof router> = () => {
      return ({ next, op }) => {
        return observable((observer) => {
          const unsubscribe = next(op).subscribe({
            next(envelope) {
              if (!envelope.result.type || envelope.result.type === 'data') {
                results.push((envelope.result.data as any).data);
              }
              observer.next(envelope);
            },
            error: observer.error,
            complete: observer.complete,
          });
          return unsubscribe;
        });
      };
    };

    await using ctx = testServerAndClientResource(router, {
      server: {},
      client(opts) {
        return {
          links: [
            linkSpy,
            httpSubscriptionLink({
              url: opts.httpUrl,
              transformer: superjson,
            }),
          ],
        };
      },
    });

    const onError = vi.fn();
    const onComplete = vi.fn();
    const sub = ctx.client.sub.subscribe(undefined, {
      onError,
      onComplete,
    });

    // Wait for initial connection
    await vi.waitFor(() => {
      expect(onConnection).toHaveBeenCalledTimes(1);
    });

    // Send some data before maxDurationMs fires
    deferred.resolve();

    await vi.waitFor(() => {
      expect(results).toHaveLength(1);
    });
    expect(results).toEqual([1]);

    // Wait for maxDurationMs to fire (500ms), then the polyfill's
    // retry delay (min 1000ms), then the reconnection to complete.
    await suppressLogsUntil(async () => {
      await vi.waitFor(
        () => {
          expect(onConnection).toHaveBeenCalledTimes(2);
        },
        { timeout: 5_000 },
      );
    });

    // Send more data on the new connection
    deferred.resolve();

    await vi.waitFor(() => {
      expect(results).toHaveLength(2);
    });
    // tracked() ensures the second connection resumes from lastEventId
    expect(results).toEqual([1, 2]);

    // Subscription should NOT have errored or completed
    expect(onError).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    sub.unsubscribe();
  },
);
