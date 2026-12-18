import { EventEmitter, on } from 'node:events';
import { testReactResource } from './__helpers';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { httpSubscriptionLink, localLink, wsLink } from '@trpc/client';
import { initTRPC, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import {
  createDeferred,
  makeResource,
} from '@trpc/server/unstable-core-do-not-import';
import { isAbortError } from '@trpc/server/unstable-core-do-not-import/http/abortError';
import * as React from 'react';
import { assert, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { z } from 'zod';
import type { TRPCSubscriptionResult } from '../src';
import { useSubscription } from '../src';

/* oxlint-disable no-console */
export const suppressLogs = () => {
  const log = console.log;
  const error = console.error;
  const noop = () => {
    // ignore
  };
  console.log = noop;
  console.error = noop;

  function cleanup() {
    console.log = log;
    console.error = error;
  }

  return makeResource(cleanup, cleanup);
};

/**
 * Pause logging until the promise resolves or throws
 */
export const suppressLogsUntil = async (fn: () => Promise<void>) => {
  using _ = suppressLogs();

  await fn();
};

/**
 * a function that displays the diff over time in a list of values
 */
function diff(list: any[]) {
  return list.map((item, index) => {
    if (index === 0) return item;

    const prev = list[index - 1]!;
    const diff = {} as any;
    for (const key in item) {
      if (item[key] !== prev[key]) {
        diff[key] = item[key];
      }
    }
    return diff;
  });
}

const getCtx = (protocol: 'http' | 'ws') => {
  const abortState: Record<number, 'aborted'> = {};
  const gate = {
    calls: 0,
    failFirst: false,
    wait: Promise.resolve(),
  };

  const ee = new EventEmitter();
  const t = initTRPC.create({
    errorFormatter({ shape }) {
      return {
        ...shape,
        data: {
          ...shape.data,
          foo: 'bar' as const,
        },
      };
    },
  });
  const appRouter = t.router({
    onEventIterable: t.procedure
      .input(z.number())
      .subscription(async function* (opts) {
        try {
          for await (const event of on(ee, 'data', {
            signal: opts.signal,
          })) {
            const data = event[0] as number;
            yield data + opts.input;
          }
        } catch (err) {
          if (isAbortError(err)) {
            abortState[opts.input] = 'aborted';
          }
          throw err;
        }
      }),
    yieldOnce: t.procedure
      .input(z.number())
      .subscription(async function* (opts) {
        yield opts.input;
      }),
    yieldOnceThenListen: t.procedure
      .use(async (opts) => {
        const call = ++gate.calls;
        await gate.wait;
        return opts.next({ ctx: { call } });
      })
      .input(z.number())
      .subscription(async function* (opts) {
        if (opts.ctx.call === 1) {
          if (gate.failFirst) {
            throw new TRPCError({ code: 'UNAUTHORIZED' });
          }
          yield opts.input;
          return;
        }
        for await (const [data] of on(ee, 'data', { signal: opts.signal })) {
          yield (data as number) + opts.input;
        }
      }),
    /**
     * @deprecated delete in v12
     */
    onEventObservable: t.procedure
      .input(z.number())
      .subscription(({ input }) => {
        return observable<number>((emit) => {
          const onData = (data: number) => {
            emit.next(data + input);
          };
          ee.on('data', onData);
          return () => {
            ee.off('data', onData);
          };
        });
      }),
  });

  const ctx = testReactResource(appRouter, {
    client(opts) {
      return {
        links: [
          protocol === 'http'
            ? httpSubscriptionLink({
                url: opts.httpUrl,
              })
            : wsLink({
                client: opts.wsClient,
              }),
        ],
      };
    },
  });

  return {
    ...ctx,
    ee,
    abortState,
    gate,
  };
};

describe.each([
  //
  'http',
  'ws',
] as const)('useSubscription - %s', (protocol) => {
  test('iterable', async () => {
    await using ctx = getCtx(protocol);
    const onDataMock = vi.fn();
    const onErrorMock = vi.fn();

    const { useTRPC } = ctx;

    function MyComponent() {
      const [enabled, setEnabled] = React.useState(true);

      const trpc = useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10, {
          enabled,
          onData: (data) => {
            expectTypeOf(data).toMatchTypeOf<number>();
            onDataMock(data);
          },
          onError: onErrorMock,
        }),
      );

      return (
        <>
          <button
            onClick={() => {
              setEnabled((it) => !it);
            }}
            data-testid="toggle-enabled"
          >
            toggle enabled
          </button>
          <div>status:{result.status}</div>
          <div>error:{result.error?.message}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:connecting`);
    });
    expect(onDataMock).toHaveBeenCalledTimes(0);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    ctx.ee.emit('data', 20);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`data:30`);
    });

    await vi.waitFor(() => {
      expect(onDataMock).toHaveBeenCalledTimes(1);
    });
    expect(onDataMock.mock.calls[0]?.[0]).toEqual(30);
    expect(onDataMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);

    fireEvent.click(utils.getByTestId('toggle-enabled'));

    await vi.waitFor(() => {
      if (protocol === 'http') {
        expect(ctx.onReqAborted).toHaveBeenCalledTimes(1);
      } else {
        ctx.wsClient.close();
        expect(ctx.wss.clients.size).toBe(0);
      }
    });

    // we need to emit data to trigger unsubscribe
    ctx.ee.emit('data', 40);

    await vi.waitFor(() => {
      // no event listeners
      expect(ctx.ee.listenerCount('data')).toBe(0);
    });
  });

  test('disabling resets the result to idle', async () => {
    await using ctx = getCtx(protocol);

    const { useTRPC } = ctx;

    function MyComponent() {
      const [enabled, setEnabled] = React.useState(true);

      const trpc = useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10, {
          enabled,
        }),
      );

      return (
        <>
          <button
            onClick={() => {
              setEnabled(false);
            }}
            data-testid="disable"
          >
            disable
          </button>
          <div>status:{result.status}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:pending');
    });
    ctx.ee.emit('data', 20);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('data:30');
    });

    fireEvent.click(utils.getByTestId('disable'));

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:idle');
    });
    expect(utils.container).toHaveTextContent('data:NO_DATA');

    utils.unmount();
  });

  test('server ends the subscription', async () => {
    await using ctx = getCtx(protocol);

    const onDataMock = vi.fn();
    const onErrorMock = vi.fn();
    const onStoppedMock = vi.fn();
    const onCompleteMock = vi.fn();
    const statuses: TRPCSubscriptionResult<number, unknown>['status'][] = [];

    const { useTRPC } = ctx;

    function MyComponent() {
      const trpc = useTRPC();
      const result = useSubscription(
        trpc.yieldOnce.subscriptionOptions(10, {
          onData: onDataMock,
          onError: onErrorMock,
          onStopped: onStoppedMock,
          onComplete: onCompleteMock,
        }),
      );

      statuses.push(result.status);

      return (
        <>
          <div>status:{result.status}</div>
          <div>error:{result.error?.message ?? 'NO_ERROR'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:idle');
    });

    expect(onDataMock).toHaveBeenCalledTimes(1);
    expect(onDataMock).toHaveBeenCalledWith(10);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
    expect(onStoppedMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(onCompleteMock).toHaveBeenCalledTimes(1);
    });
    expect(utils.container).toHaveTextContent('error:NO_ERROR');
    expect(statuses[0]).toBe('connecting');
    expect(statuses.at(-1)).toBe('idle');
    expect(statuses.filter((status) => status === 'idle')).toHaveLength(1);

    utils.unmount();
  });

  test('onComplete is not called when the client unsubscribes', async () => {
    await using ctx = getCtx(protocol);

    let resetSubscription = () => {
      // noop
    };
    const onCompleteMock = vi.fn(() => {
      resetSubscription();
    });

    function MyComponent(props: { input: number }) {
      const trpc = ctx.useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(props.input, {
          onComplete: onCompleteMock,
        }),
      );
      React.useEffect(() => {
        resetSubscription = result.reset;
      });

      return (
        <>
          <div>status:{result.status}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent input={10} />);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:pending');
    });

    ctx.rerenderApp(utils, <MyComponent input={20} />);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:pending');
    });
    ctx.ee.emit('data', 1);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('data:21');
    });
    expect(ctx.ee.listenerCount('data')).toBe(1);

    utils.unmount();

    await vi.waitFor(() => {
      expect(ctx.ee.listenerCount('data')).toBe(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ctx.ee.listenerCount('data')).toBe(0);
    expect(onCompleteMock).toHaveBeenCalledTimes(0);
  });

  test('reset() inside onStopped restarts the subscription', async () => {
    await using ctx = getCtx(protocol);

    let releaseGate = () => {
      // noop
    };
    let resetSubscription = () => {
      // noop
    };
    const onStoppedMock = vi.fn(() => {
      if (onStoppedMock.mock.calls.length === 1) {
        ctx.gate.wait = new Promise<void>((resolve) => {
          releaseGate = resolve;
        });
        resetSubscription();
      }
    });
    const onCompleteMock = vi.fn();

    function MyComponent() {
      const trpc = ctx.useTRPC();
      const result = useSubscription(
        trpc.yieldOnceThenListen.subscriptionOptions(10, {
          onStopped: onStoppedMock,
          onComplete: onCompleteMock,
        }),
      );
      React.useEffect(() => {
        resetSubscription = result.reset;
      });

      return (
        <>
          <div>status:{result.status}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(onStoppedMock).toHaveBeenCalledTimes(1);
    });
    // the restarted subscription is held in a middleware
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(utils.container).toHaveTextContent('status:connecting');

    releaseGate();
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:pending');
    });

    ctx.ee.emit('data', 20);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('data:30');
    });

    utils.unmount();
    // the replaced subscription was unsubscribed by the hook, not ended by the server
    expect(onCompleteMock).toHaveBeenCalledTimes(0);
  });

  test.each(['onError', 'onData', 'onStarted'] as const)(
    'reset() inside %s restarts the subscription',
    async (callback) => {
      await using ctx = getCtx(protocol);
      ctx.gate.failFirst = callback === 'onError';
      const restart = createDeferred();
      using _release = makeResource(restart, restart.resolve);
      let didReset = false;

      function MyComponent() {
        const trpc = ctx.useTRPC();
        const result = useSubscription(
          trpc.yieldOnceThenListen.subscriptionOptions(10, {
            [callback]: () => {
              if (!didReset) {
                didReset = true;
                ctx.gate.wait = restart.promise;
                result.reset();
              }
            },
          }),
        );

        return (
          <>
            <div>status:{result.status}</div>
            <div>error:{result.error?.message ?? 'NO_ERROR'}</div>
            <div>data:{result.data ?? 'NO_DATA'}</div>
          </>
        );
      }

      const utils = ctx.renderApp(<MyComponent />);
      await vi.waitFor(() => {
        expect(ctx.gate.calls).toBe(2);
        expect(utils.container).toHaveTextContent('status:connecting');
        expect(utils.container).toHaveTextContent('error:NO_ERROR');
        expect(utils.container).toHaveTextContent('data:NO_DATA');
      });

      restart.resolve();
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('status:pending');
      });
      ctx.ee.emit('data', 20);
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('data:30');
      });

      utils.unmount();
    },
  );

  test('reset() while subscribing keeps one subscription', async () => {
    await using ctx = getCtx(protocol);
    const onData = vi.fn();
    let resets = 0;

    function MyComponent() {
      const trpc = ctx.useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10, {
          onData,
          onConnectionStateChange: () => {
            if (resets++ === 0) {
              result.reset();
            }
          },
        }),
      );

      return (
        <>
          <div>status:{result.status}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);
    expect(resets).toBeGreaterThan(0);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:pending');
      expect(ctx.ee.listenerCount('data')).toBe(1);
    });

    ctx.ee.emit('data', 20);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('data:30');
    });
    expect(onData).toHaveBeenCalledTimes(1);

    utils.unmount();
    await vi.waitFor(() => {
      expect(ctx.ee.listenerCount('data')).toBe(0);
    });
  });

  test('observable()', async () => {
    await using ctx = getCtx(protocol);

    const onDataMock = vi.fn();
    const onErrorMock = vi.fn();

    const { useTRPC } = ctx;

    function MyComponent() {
      const [data, setData] = React.useState<number>();
      const [enabled, setEnabled] = React.useState(true);

      const trpc = useTRPC();
      const result = useSubscription(
        trpc.onEventObservable.subscriptionOptions(10, {
          enabled: enabled,
          onData: (data) => {
            expectTypeOf(data).toMatchTypeOf<number>();
            onDataMock(data);
            setData(data);
          },
          onError: onErrorMock,
        }),
      );

      return (
        <>
          <button
            onClick={() => {
              setEnabled((it) => !it);
            }}
            data-testid="toggle-enabled"
          >
            toggle enabled
          </button>
          <div>status:{result.status}</div>
          <div>data:{data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    ctx.ee.emit('data', 20);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`data:30`);
    });
    expect(onDataMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);

    fireEvent.click(utils.getByTestId('toggle-enabled'));

    await vi.waitFor(() => {
      // no event listeners
      expect(ctx.ee.listenerCount('data')).toBe(0);
    });
  });
});

describe('useSubscription - subscription callbacks', () => {
  type Options = Parameters<typeof useSubscription<number, Error>>[0];

  function getOptions() {
    return {
      enabled: true,
      queryKey: [['events']],
      trpc: { path: 'events' },
      subscribe: vi.fn<Options['subscribe']>(() => ({ unsubscribe: vi.fn() })),
    } satisfies Options;
  }

  test('reset() inside onConnectionStateChange restarts the subscription', () => {
    const opts = getOptions();
    let resets = 0;
    const { result, unmount } = renderHook(() =>
      useSubscription({
        ...opts,
        onConnectionStateChange: () => {
          if (resets++ === 0) {
            result.current.reset();
          }
        },
      }),
    );

    const observer = opts.subscribe.mock.calls[0]?.[0];
    assert(observer);
    act(() => {
      observer.onConnectionStateChange?.({
        type: 'state',
        state: 'idle',
        error: null,
      });
    });

    expect(opts.subscribe).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('connecting');
    unmount();
  });

  test('ignores late callbacks from an unsubscribed subscription', () => {
    // Real links complete on teardown, so use a custom subscribe to deliver late callbacks.
    const opts = getOptions();
    const onEvent = vi.fn();
    const { result, unmount } = renderHook(() =>
      useSubscription({
        ...opts,
        onStarted: onEvent,
        onData: onEvent,
        onError: onEvent,
        onConnectionStateChange: onEvent,
      }),
    );
    const previous = opts.subscribe.mock.calls[0]?.[0];
    assert(previous);
    act(() => {
      result.current.reset();
      previous.onStarted?.();
      previous.onData?.(10);
      previous.onError?.(new Error('stale'));
      previous.onConnectionStateChange?.({
        type: 'state',
        state: 'idle',
        error: null,
      });
    });

    expect(onEvent).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      status: 'connecting',
      data: undefined,
      error: null,
    });
    unmount();
  });
});

describe('useSubscription - localLink', () => {
  const getLocalCtx = () => {
    const t = initTRPC.create();
    const appRouter = t.router({
      yieldOnce: t.procedure
        .input(z.number())
        .subscription(async function* (opts) {
          yield opts.input;
        }),
    });

    const contextState = {
      calls: 0,
      wait: Promise.resolve(),
    };

    const ctx = testReactResource(appRouter, {
      client() {
        return {
          links: [
            localLink({
              router: appRouter,
              createContext: async () => {
                contextState.calls++;
                await contextState.wait;
                return {};
              },
            }),
          ],
        };
      },
    });

    return {
      ...ctx,
      contextState,
    };
  };

  test('server ends the subscription', async () => {
    await using ctx = getLocalCtx();

    const onDataMock = vi.fn();
    const onCompleteMock = vi.fn();
    const statuses: TRPCSubscriptionResult<number, unknown>['status'][] = [];

    function MyComponent() {
      const trpc = ctx.useTRPC();
      const result = useSubscription(
        trpc.yieldOnce.subscriptionOptions(10, {
          onData: onDataMock,
          onComplete: onCompleteMock,
        }),
      );

      statuses.push(result.status);

      return (
        <>
          <div>status:{result.status}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:idle');
    });

    expect(onDataMock).toHaveBeenCalledTimes(1);
    expect(onDataMock).toHaveBeenCalledWith(10);
    expect(onCompleteMock).toHaveBeenCalledTimes(1);
    expect(utils.container).toHaveTextContent('data:NO_DATA');
    expect(statuses[0]).toBe('connecting');
    expect(statuses.at(-1)).toBe('idle');

    utils.unmount();
  });

  test('reset() inside onComplete restarts the subscription', async () => {
    await using ctx = getLocalCtx();

    let releaseContext = () => {
      // noop
    };
    let resetSubscription = () => {
      // noop
    };
    const onDataMock = vi.fn();
    const onCompleteMock = vi.fn(() => {
      if (onCompleteMock.mock.calls.length === 1) {
        ctx.contextState.wait = new Promise<void>((resolve) => {
          releaseContext = resolve;
        });
        resetSubscription();
      }
    });

    function MyComponent() {
      const trpc = ctx.useTRPC();
      const result = useSubscription(
        trpc.yieldOnce.subscriptionOptions(10, {
          onData: onDataMock,
          onComplete: onCompleteMock,
        }),
      );
      React.useEffect(() => {
        resetSubscription = result.reset;
      });

      return <div>status:{result.status}</div>;
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(onCompleteMock).toHaveBeenCalledTimes(1);
    });
    expect(ctx.contextState.calls).toBe(2);

    // the restarted subscription is held in `createContext()`, so it must
    // not have been overwritten with the completed subscription's `idle`
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:connecting');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(utils.container).toHaveTextContent('status:connecting');

    releaseContext();

    await vi.waitFor(() => {
      expect(onCompleteMock).toHaveBeenCalledTimes(2);
    });
    expect(onDataMock).toHaveBeenCalledTimes(2);
    expect(utils.container).toHaveTextContent('status:idle');

    utils.unmount();
  });
});

describe('connection state - http', () => {
  test('iterable', async () => {
    await using ctx = getCtx('http');

    const onConnectionStateChangeMock = vi.fn();

    const { useTRPC } = ctx;

    const queryResult: unknown[] = [];

    function MyComponent() {
      const trpc = useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10, {
          onData: () => {
            // noop
          },
          onConnectionStateChange: onConnectionStateChangeMock,
        }),
      );

      queryResult.push({
        ...result,
      });

      return (
        <>
          <>status:{result.status}</>
          <>data:{result.data}</>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    // emit
    ctx.ee.emit('data', 20);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`data:30`);
    });

    expect(diff(queryResult)).toMatchInlineSnapshot(`
      Array [
        Object {
          "data": undefined,
          "error": null,
          "reset": [Function],
          "status": "connecting",
        },
        Object {
          "status": "pending",
        },
        Object {
          "data": 30,
        },
      ]
    `);
    queryResult.length = 0;

    await suppressLogsUntil(async () => {
      ctx.destroyConnections();

      expect(onConnectionStateChangeMock).toHaveBeenCalled();

      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('status:connecting');
      });
    });

    await vi.waitFor(
      () => {
        expect(utils.container).toHaveTextContent('status:pending');
      },
      {
        timeout: 5_000,
      },
    );

    expect(diff(queryResult)).toMatchInlineSnapshot(`
      Array [
        Object {
          "data": 30,
          "error": [TRPCClientError: Unknown error],
          "reset": [Function],
          "status": "connecting",
        },
        Object {
          "error": null,
          "status": "pending",
        },
      ]
    `);

    queryResult.length = 0;
    // emit
    ctx.ee.emit('data', 40);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('data:50');
    });
    expect(diff(queryResult)).toMatchInlineSnapshot(`
      Array [
        Object {
          "data": 50,
          "error": null,
          "reset": [Function],
          "status": "pending",
        },
      ]
    `);

    utils.unmount();
  });
});

describe('http', () => {
  test('aborts on useSubscription restarts', async () => {
    await using ctx = getCtx('http');

    const { useTRPC } = ctx;

    function MyComponent({ input }: { input: number }) {
      const trpc = useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(input, {
          onData: (data) => {
            expectTypeOf(data).toMatchTypeOf<number>();
          },
        }),
      );

      return (
        <>
          <div>status:{result.status}</div>
          <div>error:{result.error?.message}</div>
          <div>data:{result.data ?? 'NO_DATA'}</div>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent input={1} />);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    // emit
    ctx.ee.emit('data', 10);

    await vi.waitFor(
      () => {
        expect(utils.container).toHaveTextContent('data:11');
      },
      {
        timeout: 5_000,
      },
    );

    ctx.rerenderApp(utils, <MyComponent input={2} />);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    // emit
    ctx.ee.emit('data', 10);

    await vi.waitFor(
      () => {
        expect(utils.container).toHaveTextContent('data:12');
      },
      {
        timeout: 5_000,
      },
    );

    await vi.waitFor(() => {
      expect(ctx.abortState).toEqual({
        1: 'aborted',
      });
    });

    utils.unmount();

    await vi.waitFor(() => {
      expect(ctx.abortState).toEqual({
        1: 'aborted',
        2: 'aborted',
      });
    });
  });

  test('rset - iterable', async () => {
    await using ctx = getCtx('http');
    const { useTRPC } = ctx;

    const queryResult: TRPCSubscriptionResult<number, unknown>[] = [];

    function MyComponent() {
      const trpc = useTRPC();
      const result = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10, {
          onData: () => {
            // noop
          },
        }),
      );

      queryResult.push({
        ...result,
      });

      return (
        <>
          <>status:{result.status}</>
          <>data:{result.data}</>
          {/* reset button */}
          <button
            onClick={() => {
              result.reset();
            }}
            data-testid="reset"
          >
            reset
          </button>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    // emit
    ctx.ee.emit('data', 20);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`data:30`);
    });

    queryResult.length = 0;

    // click reset
    fireEvent.click(utils.getByTestId('reset'));
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:connecting');
    });

    expect(queryResult[0]?.data).toBeUndefined();

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:pending');
    });

    expect(diff(queryResult)).toMatchInlineSnapshot(`
      Array [
        Object {
          "data": undefined,
          "error": null,
          "reset": [Function],
          "status": "connecting",
        },
        Object {
          "status": "pending",
        },
      ]
    `);

    utils.unmount();
  });

  test('sub - tracked key', async () => {
    await using ctx = getCtx('http');
    const { useTRPC } = ctx;

    function MyComponent() {
      const trpc = useTRPC();
      const result1 = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10),
      );
      const result2 = useSubscription(
        trpc.onEventIterable.subscriptionOptions(10),
      );

      return (
        <>
          <>status1:{result1.status}</>
          <>status2:{result2.status}</>
          {/* Delay access to result2.data until status1 is resolved */}
          <>data:{result1.data ? result2.data : null}</>
        </>
      );
    }

    const utils = ctx.renderApp(<MyComponent />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status1:pending`);
      expect(utils.container).toHaveTextContent(`status2:pending`);
      expect(utils.container).toHaveTextContent(`data:`);
    });
    // emit
    ctx.ee.emit('data', 20);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`data:30`);
    });

    utils.unmount();
  });
});

describe('subscriptionOptions', () => {
  test('explicit null opts is not replaced by the default', async () => {
    const t = initTRPC.create();
    const router = t.router({
      events: t.procedure.subscription(async function* () {
        yield 1;
      }),
    });
    await using ctx = testReactResource(router);

    expect(() =>
      ctx.optionsProxyClient.events.subscriptionOptions(
        undefined,
        // @ts-expect-error - JS callers can pass null
        null,
      ),
    ).toThrow(TypeError);
  });
});
