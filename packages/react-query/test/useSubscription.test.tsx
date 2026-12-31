import { getServerAndReactClient } from './__reactHelpers';
import { IterableEventEmitter } from '@trpc/server/__tests__/iterableEventEmitter';
import {
  ignoreErrors,
  suppressLogsUntil,
} from '@trpc/server/__tests__/suppressLogs';
import { fireEvent, render } from '@testing-library/react';
import type { TRPCSubscriptionResult } from '@trpc/react-query/shared';
import { initTRPC, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import { createDeferred } from '@trpc/server/unstable-core-do-not-import/stream/utils/createDeferred';
import React, { useState } from 'react';
import { z } from 'zod';

const returnSymbol = Symbol();

type MyEvents = {
  data: [number | Error | typeof returnSymbol];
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
function setup(protocol: 'http' | 'ws') {
  const ee = new IterableEventEmitter<MyEvents>();
  const gate = {
    calls: 0,
    failFirst: false,
    wait: Promise.resolve(),
  };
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
        for await (const [data] of ee.toIterable('data', {
          signal: opts.signal,
        })) {
          if (data instanceof Error) {
            throw data;
          }
          if (data === returnSymbol) {
            return;
          }

          yield data + opts.input;
        }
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
        for await (const [data] of ee.toIterable('data', {
          signal: opts.signal,
        })) {
          if (typeof data === 'number') {
            yield data + opts.input;
          }
        }
      }),
    /**
     * @deprecated delete in v12
     */
    onEventObservable: t.procedure
      .input(z.number())
      .subscription(({ input }) => {
        return observable<number>((emit) => {
          const onData: (...args: MyEvents['data']) => void = (data) => {
            if (typeof data !== 'number') {
              throw new Error('Invalid data');
            }
            emit.next(data + input);
          };
          ee.on('data', onData);
          return () => {
            ee.off('data', onData);
          };
        });
      }),
  });

  return {
    ...getServerAndReactClient(appRouter, {
      subscriptions: protocol,
    }),
    ee,
    gate,
  };
}
describe.each([
  //
  'http',
  'ws',
] as const)('useSubscription - %s', (protocol) => {
  test('iterable', async () => {
    await using ctx = setup(protocol);
    const onDataMock = vi.fn();
    const onErrorMock = vi.fn();

    const { App, client } = ctx;

    let setEnabled = null as never as (enabled: boolean) => void;

    function MyComponent() {
      const [isStarted, setIsStarted] = useState(false);
      const [data, setData] = useState<number>();
      const [enabled, _setEnabled] = useState(true);
      setEnabled = _setEnabled;

      client.onEventIterable.useSubscription(10, {
        enabled,
        onStarted: () => {
          setIsStarted(true);
        },
        onData: (data) => {
          expectTypeOf(data).toMatchTypeOf<number>();
          onDataMock(data);
          setData(data);
        },
        onError: onErrorMock,
      });

      if (!isStarted) {
        return <>{'__connecting'}</>;
      }

      if (!data) {
        return <>{'__connected'}</>;
      }

      return <pre>{`__data:${data}`}</pre>;
    }

    const utils = render(
      <App>
        <MyComponent />
      </App>,
    );

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`__connecting`);
    });
    expect(onDataMock).toHaveBeenCalledTimes(0);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`__connected`);
    });
    ctx.ee.emit('data', 20);

    await vi.waitFor(() => {
      expect(onDataMock).toHaveBeenCalledTimes(1);
    });
    expect(onDataMock.mock.calls[0]?.[0]).toEqual(30);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`__data:30`);
    });
    expect(onDataMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);
    ignoreErrors(() => {
      setEnabled(false);
    });

    await vi.waitFor(() => {
      if (protocol === 'http') {
        expect(ctx.opts.onReqAborted).toHaveBeenCalledTimes(1);
      } else {
        ctx.opts.wsClient.close();
        expect(ctx.opts.wss.clients.size).toBe(0);
      }
    });

    // we need to emit data to trigger unsubscribe
    ctx.ee.emit('data', 40);

    await vi.waitFor(() => {
      // no event listeners
      expect(ctx.ee.listenerCount('data')).toBe(0);
    });
  });

  test('passes context to links', async () => {
    await using ctx = setup(protocol);
    const context = { foo: 'bar' };

    function MyComponent() {
      ctx.client.onEventIterable.useSubscription(10, {
        trpc: { context },
      });
      return null;
    }

    render(
      <ctx.App>
        <MyComponent />
      </ctx.App>,
    );

    await vi.waitFor(() => {
      expect(ctx.spyLink).toHaveBeenCalledTimes(1);
    });
    expect(ctx.spyLink.mock.calls[0]![0].context).toMatchObject(context);
  });

  test('iterable - return from server', async () => {
    await using ctx = setup(protocol);
    const onDataMock = vi.fn();
    const onErrorMock = vi.fn();
    const onCompletedMock = vi.fn();

    let setEnabled = null as never as (enabled: boolean) => void;

    function MyComponent() {
      const [data, setData] = useState<number[]>();
      const [enabled, _setEnabled] = useState(false);
      setEnabled = _setEnabled;

      const sub = ctx.client.onEventIterable.useSubscription(0, {
        enabled,
        onData: (data) => {
          expectTypeOf(data).toMatchTypeOf<number>();
          onDataMock(data);
          setData((prev) => [...(prev ?? []), data]);
        },
        onError: onErrorMock,
        onComplete: onCompletedMock,
      });

      return (
        <>
          <div>status:{sub.status}</div>
          <div>All data: {data?.join(',') ?? 'EMPTY'}</div>
        </>
      );
    }

    const utils = render(
      <ctx.App>
        <MyComponent />
      </ctx.App>,
    );

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:idle`);
    });

    ignoreErrors(() => {
      setEnabled(true);
    });
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
    });
    await vi.waitFor(() => {
      expect(ctx.ee.listenerCount('data')).toBe(1);
    });
    ctx.ee.emit('data', 20);
    ctx.ee.emit('data', 30);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`All data: 20,30`);
    });

    ctx.ee.emit('data', returnSymbol);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:idle`);
    });

    expect(onCompletedMock).toHaveBeenCalledTimes(1);

    ignoreErrors(() => {
      setEnabled(false);
    });
  });

  test('observable()', async () => {
    await using ctx = setup(protocol);
    const onDataMock = vi.fn();
    const onErrorMock = vi.fn();

    const { App, client } = ctx;
    let setEnabled = null as never as (enabled: boolean) => void;

    function MyComponent() {
      const [isStarted, setIsStarted] = useState(false);
      const [data, setData] = useState<number>();
      const [enabled, _setEnabled] = useState(true);
      setEnabled = _setEnabled;

      client.onEventIterable.useSubscription(10, {
        enabled: enabled,
        onStarted: () => {
          setIsStarted(true);
        },
        onData: (data) => {
          expectTypeOf(data).toMatchTypeOf<number>();
          onDataMock(data);
          setData(data);
        },
        onError: onErrorMock,
      });

      if (!isStarted) {
        return <>{'__connecting'}</>;
      }

      if (!data) {
        return <>{'__connected'}</>;
      }

      return <pre>{`__data:${data}`}</pre>;
    }

    const utils = render(
      <App>
        <MyComponent />
      </App>,
    );

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`__connecting`);
    });
    expect(onDataMock).toHaveBeenCalledTimes(0);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`__connected`);
    });
    ctx.ee.emit('data', 20);
    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`__data:30`);
    });
    expect(onDataMock).toHaveBeenCalledTimes(1);
    expect(onErrorMock).toHaveBeenCalledTimes(0);

    ignoreErrors(() => {
      setEnabled(false);
    });

    await vi.waitFor(() => {
      // no event listeners
      expect(ctx.ee.listenerCount('data')).toBe(0);
    });
  });

  test.each(['onError', 'onData', 'onStarted', 'onComplete'] as const)(
    'reset() inside %s restarts the subscription',
    async (callback) => {
      await using ctx = setup(protocol);
      ctx.gate.failFirst = callback === 'onError';
      const restart = createDeferred();
      let didReset = false;

      function MyComponent() {
        const result = ctx.client.yieldOnceThenListen.useSubscription(10, {
          [callback]: () => {
            if (!didReset) {
              didReset = true;
              ctx.gate.wait = restart.promise;
              result.reset();
            }
          },
        });

        return (
          <>
            <div>status:{result.status}</div>
            <div>error:{result.error?.message ?? 'NO_ERROR'}</div>
            <div>data:{result.data ?? 'NO_DATA'}</div>
          </>
        );
      }

      const utils = render(
        <ctx.App>
          <MyComponent />
        </ctx.App>,
      );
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
});

describe('connection state - http', () => {
  test('iterable', async () => {
    await using ctx = setup('http');
    const { App, client } = ctx;

    const queryResult: unknown[] = [];

    function MyComponent() {
      const result = client.onEventIterable.useSubscription(10);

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

    const utils = render(
      <App>
        <MyComponent />
      </App>,
    );

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
      expect(ctx.ee.listenerCount('data')).toBe(1);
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

      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('status:connecting');
      });
    });

    await vi.waitFor(
      () => {
        expect(utils.container).toHaveTextContent('status:pending');
        expect(ctx.ee.listenerCount('data')).toBe(1);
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

describe('reset - http', () => {
  test('iterable', async () => {
    await using ctx = setup('http');
    const queryResult: TRPCSubscriptionResult<number, unknown>[] = [];

    function MyComponent() {
      const result = ctx.client.onEventIterable.useSubscription(10);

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

    const utils = render(
      <ctx.App>
        <MyComponent />
      </ctx.App>,
    );

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent(`status:pending`);
      expect(ctx.ee.listenerCount('data')).toBe(1);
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
});

describe.each([
  //
  'http',
  'ws',
] as const)('useSubscription null input - %s', (protocol) => {
  test('sends a null input to the procedure instead of dropping it', async () => {
    const receivedInputs: unknown[] = [];
    const t = initTRPC.create();
    const router = t.router({
      onEvent: t.procedure
        .input(z.string().nullable())
        .subscription(async function* (opts) {
          receivedInputs.push(opts.input);
          yield 'ok';
        }),
    });
    await using ctx = getServerAndReactClient(router, {
      subscriptions: protocol,
    });
    const onErrorMock = vi.fn();

    function MyComponent() {
      const sub = ctx.client.onEvent.useSubscription(null, {
        onError: onErrorMock,
      });
      return <div>status:{sub.status}</div>;
    }

    const utils = render(
      <ctx.App>
        <MyComponent />
      </ctx.App>,
    );

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('status:idle');
    });
    expect(onErrorMock).toHaveBeenCalledTimes(0);
    expect(receivedInputs).toEqual([null]);
  });
});
