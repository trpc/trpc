import { initTRPC, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type { AnyRouter } from '@trpc/server/unstable-core-do-not-import';
import { z } from 'zod';
import { createTRPCClient } from '../createTRPCClient';
import { routerType } from '../routerType';
import { httpBatchLink } from './httpBatchLink';
import { httpSubscriptionLink } from './httpSubscriptionLink';
import { createChain } from './internals/createChain';
import { splitLink } from './splitLink';
import type { OperationLink, TRPCLink } from './types';

test('splitLink', () => {
  const wsLinkSpy = vi.fn();
  const wsLink: TRPCLink<any> = () => () =>
    observable(() => {
      wsLinkSpy();
    });
  const httpLinkSpy = vi.fn();
  const httpLink: TRPCLink<any> = () => () =>
    observable(() => {
      httpLinkSpy();
    });
  const links: OperationLink<AnyRouter, any, any>[] = [
    // "dedupe link"
    splitLink({
      condition(op) {
        return op.type === 'subscription';
      },
      true: wsLink,
      false: [httpLink],
    })(null as any),
  ];

  createChain({
    links,
    op: {
      type: 'query',
      input: null,
      path: '.',
      id: 0,
      context: {},
      signal: null,
    },
  }).subscribe({});
  expect(httpLinkSpy).toHaveBeenCalledTimes(1);
  expect(wsLinkSpy).toHaveBeenCalledTimes(0);
  vi.resetAllMocks();

  createChain({
    links,
    op: {
      type: 'subscription',
      input: null,
      path: '.',
      id: 0,
      context: {},
      signal: null,
    },
  }).subscribe({});
  expect(httpLinkSpy).toHaveBeenCalledTimes(0);
  expect(wsLinkSpy).toHaveBeenCalledTimes(1);
});

function factory() {
  const flakyCalls = vi.fn();
  const t = initTRPC.create();
  const appRouter = t.router({
    flaky: t.procedure.input(z.string()).query((opts) => {
      flakyCalls();
      if (flakyCalls.mock.calls.length === 1) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
      }
      return opts.input;
    }),
    onEvent: t.procedure.subscription(async function* () {
      yield 1;
    }),
  });
  return { appRouter, flakyCalls };
}
type AppRouter = ReturnType<typeof factory>['appRouter'];

test('splitLink takes the context both branches read', () => {
  const traceLink: TRPCLink<AppRouter, { context: { traceId?: string } }> =
    () => (opts) =>
      opts.next(opts.op);
  const split = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [
      splitLink({
        condition: (op) => op.type === 'subscription',
        true: httpSubscriptionLink({ url: 'http://localhost' }),
        // a chain keeps each link's declaration
        false: [traceLink, httpBatchLink({ url: 'http://localhost' })],
      }),
    ],
  });
  void (() => {
    void split.flaky.query('a', { context: { traceId: '1' } });
    // @ts-expect-error -- an untyped `condition` doesn't declare `skipBatch`
    void split.flaky.query('a', { context: { skipBatch: true } });
    // @ts-expect-error -- `traceId` is a string
    void split.flaky.query('a', { context: { traceId: 1 } });
  });
});

test('splitLink<AppRouter> takes a link or an array in each branch', () => {
  const url = 'http://localhost';
  const link = splitLink<AppRouter>({
    condition: (op) => op.type === 'subscription',
    true: [httpSubscriptionLink({ url })],
    false: httpBatchLink({ url }),
  });
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [link],
  });
  void (() => {
    // the branches' types aren't inferred, so calls take any context
    void client.flaky.query('a', { context: { anything: 1 } });
  });
});
