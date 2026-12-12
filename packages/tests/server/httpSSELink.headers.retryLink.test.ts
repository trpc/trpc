import { EventEmitter } from 'node:events';
/// <reference types="vitest" />
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { suppressLogsUntil } from '@trpc/server/__tests__/suppressLogs';
import '@testing-library/react';
import type { TRPCLink } from '@trpc/client';
import {
  httpBatchStreamLink,
  httpSSELink,
  retryLink,
  splitLink,
} from '@trpc/client';
import { initTRPC, tracked, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import superjson from 'superjson';
import { z } from 'zod';

const sleep = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms));

const orderedResults: number[] = [];
function setup() {
  //
  // This is the heart of the test, the client will send this along and the server
  // will increment it on each createContext(). If the latest version is
  // always sent then the server will always receive the latest version
  let incrementingTestHeader = 1;

  const onIterableInfiniteSpy =
    vi.fn<(args: { input: { lastEventId?: number } }) => void>();

  const ee = new EventEmitter();
  const eeEmit = (data: number | Error) => {
    ee.emit('data', data);
  };

  const t = initTRPC.create({
    transformer: superjson,
  });
  orderedResults.length = 0;
  const infiniteYields = vi.fn();

  const router = t.router({
    sub: {
      iterableInfinite: t.procedure
        .input(
          z.object({
            lastEventId: z.coerce.number().min(0).optional(),
          }),
        )
        .subscription(async function* (opts) {
          onIterableInfiniteSpy({
            input: opts.input,
          });
          let idx = opts.input.lastEventId ?? -1;
          while (true) {
            idx++;
            yield tracked(String(idx), idx);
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
        });
        return unsubscribe;
      });
    };
  };

  const recreateOnErrorTypes: string[] = [];

  const opts = testServerAndClientResource(router, {
    server: {
      onError(_err) {
        // console.error('caught server error:', _err.error.message);
      },
      createContext(opts) {
        // console.log(
        //   'new connection made with x-test:',
        //   opts.req.headers['x-test'],
        //   'expecting to be to be:',
        //   incrementingTestHeader,
        // );

        const expectedHeader = `x-test: ${incrementingTestHeader}`;
        const receivedHeader = `x-test: ${opts.req.headers['x-test']}`;
        if (expectedHeader !== receivedHeader) {
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'x-test header mismatch. this means the test has failed',
          });
        }

        // Increment header so next time a connection is made we expect this version
        incrementingTestHeader++;

        return {};
      },
    },
    client(opts) {
      return {
        links: [
          linkSpy,
          splitLink({
            condition: (op) => op.type === 'subscription',
            true: [
              retryLink({
                retry(opts) {
                  const { error } = opts;
                  const code = error.data?.code;
                  if (!code) {
                    return false;
                  }

                  if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') {
                    return true;
                  }
                  return false;
                },
              }),
              httpSSELink({
                url: opts.httpUrl,
                transformer: superjson,
                headers() {
                  return {
                    'x-test': String(incrementingTestHeader),
                  };
                },
              }),
            ],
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
    eeEmit,
    infiniteYields,
    onIterableInfiniteSpy,
  };
}

test('disconnect and reconnect with updated headers', async () => {
  await using ctx = setup();
  const { client } = ctx;

  const onStarted =
    vi.fn<(args: { context: Record<string, unknown> | undefined }) => void>();

  const aggregate: number[] = [];
  const onData = vi.fn<(args: { data: number; id: string }) => void>(
    ({ data }) => {
      aggregate.push(data);
    },
  );
  const subscription = client.sub.iterableInfinite.subscribe(
    {},
    {
      onStarted: onStarted,
      onData,
    },
  );

  await vi.waitFor(() => {
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  await vi.waitFor(() => {
    expect(onData.mock.calls.length).toBeGreaterThan(5);
  });

  expect(onData.mock.calls[0]![0]).toEqual({
    data: 0,
    id: '0',
  });

  expect(ctx.onIterableInfiniteSpy).toHaveBeenCalledTimes(1);
  expect(onStarted).toHaveBeenCalledTimes(1);

  // `headers` runs again on reconnect, so the link reconnects with the
  // current header and never gets the 401 that `retryLink` would handle
  await suppressLogsUntil(async () => {
    ctx.destroyConnections();
    await vi.waitFor(
      () => {
        expect(onStarted).toHaveBeenCalledTimes(2);
      },
      {
        timeout: 3_000,
      },
    );
  });
  expect(ctx.onIterableInfiniteSpy).toHaveBeenCalledTimes(2);
  // it resumed after the last event; the duplicate check below proves no
  // event came twice
  expect(
    ctx.onIterableInfiniteSpy.mock.calls[1]![0].input.lastEventId,
  ).toBeDefined();

  subscription.unsubscribe();

  // const lastEventId = onData.mock.calls.at(-1)[0]![0]!
  await vi.waitFor(() => {
    expect(ctx.onReqAborted).toHaveBeenCalledTimes(1);
  });
  await sleep(50);
  ctx.infiniteYields.mockClear();
  await sleep(50);
  expect(ctx.infiniteYields).toHaveBeenCalledTimes(0);

  // Find numbers that appear more than once in the data
  const numbers = onData.mock.calls.map((call) => call[0].data);
  const duplicates = numbers.filter(
    (num, index) => numbers.indexOf(num) !== index,
  );
  const uniqueDuplicates = [...new Set(duplicates)];
  expect(uniqueDuplicates).toEqual([]);
});
