import { initTRPC, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import { z } from 'zod';
import type { TRPCClient } from './createTRPCClient';
import { createTRPCClient } from './createTRPCClient';
import type { TRPCProcedureOptions } from './internals/types';
import { httpBatchLink } from './links/httpBatchLink';
import { httpLink } from './links/httpLink';
import { httpSSELink } from './links/httpSSELink';
import { localLink } from './links/localLink';
import { loggerLink } from './links/loggerLink';
import { retryLink } from './links/retryLink';
import { splitLink } from './links/splitLink';
import type {
  NoLinkReadsContext,
  OperationContext,
  TRPCLink,
} from './links/types';
import { routerType } from './routerType';

declare module './links/types' {
  interface OperationContext {
    token?: string;
    skipLog?: boolean;
  }
}

type ContextOf<TMethod> = TMethod extends (
  input: any,
  opts?: TRPCProcedureOptions<infer $Context>,
) => any
  ? $Context
  : never;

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

// a terminating link that reads no context
const endLink: TRPCLink<AppRouter, { context: {} }> = () => () =>
  observable(() => undefined);
const traceLink: TRPCLink<AppRouter, { context: { traceId?: string } }> =
  () => (opts) =>
    opts.next(opts.op);

test('calls take the context their links declare', () => {
  // a declared field is optional even when declared as required, since a
  // call can leave out its options
  const requiredTraceLink: TRPCLink<
    AppRouter,
    { context: { traceId: string } }
  > = () => (opts) => {
    expectTypeOf(opts.op.context).toEqualTypeOf<OperationContext>();
    return opts.next(opts.op);
  };
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [requiredTraceLink, endLink],
  });

  expectTypeOf<ContextOf<typeof client.flaky.query>>().toEqualTypeOf<{
    traceId?: string;
  }>();
  expectTypeOf(client).toExtend<TRPCClient<AppRouter>>();

  void (() => {
    void client.flaky.query('a');
    void client.flaky.query('a', { context: { traceId: '1' } });
    // @ts-expect-error -- no link reads `nope`
    void client.flaky.query('a', { context: { nope: 1 } });
    // @ts-expect-error -- `traceId` is a string
    void client.flaky.query('a', { context: { traceId: 1 } });
  });
});

test('a link can declare a union of contexts', () => {
  const modeLink: TRPCLink<
    AppRouter,
    { context: { mode: 'fast' } | { mode: 'slow'; budgetMs: number } }
  > = () => (opts) => opts.next(opts.op);
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [modeLink, endLink],
  });
  void (() => {
    void client.flaky.query('a', { context: { mode: 'fast' } });
    void client.flaky.query('a', { context: { mode: 'slow', budgetMs: 5 } });
    // @ts-expect-error -- `mode` is `'fast'` or `'slow'`
    void client.flaky.query('a', { context: { mode: 'other' } });
  });

  // alternatives with no keys in common keep each one's
  const authLink: TRPCLink<
    AppRouter,
    { context: { token: string } | { apiKey: string } }
  > = () => (opts) => opts.next(opts.op);
  const auth = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [authLink, endLink],
  });
  void (() => {
    void auth.flaky.query('a', { context: { token: 't' } });
    void auth.flaky.query('a', { context: { apiKey: 'k' } });
    // @ts-expect-error -- no link reads `nope`
    void auth.flaky.query('a', { context: { nope: 1 } });
  });
});

test('no context when no link reads one', () => {
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [endLink],
  });
  expectTypeOf<
    ContextOf<typeof client.flaky.query>
  >().toEqualTypeOf<NoLinkReadsContext>();

  void (() => {
    void client.flaky.query('a', { context: {} });
    // @ts-expect-error -- no link reads `foo`
    void client.flaky.query('a', { context: { foo: 1 } });
  });
});

test('a terminating link that reads no context takes none', () => {
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [
      localLink({
        router: factory().appRouter,
        createContext: async () => ({}),
      }),
    ],
  });
  expectTypeOf<
    ContextOf<typeof client.flaky.query>
  >().toEqualTypeOf<NoLinkReadsContext>();
});

test('links that give the operation to a callback take the fields added to `OperationContext`', () => {
  // `headers({ op })`, `enabled(op)` and
  // `retry({ op })` read what the app added to `OperationContext`
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [
      loggerLink({
        enabled: (opts) => opts.direction === 'down' || !opts.context.skipLog,
      }),
      retryLink({ retry: () => true }),
      httpLink({
        url: 'http://localhost',
        headers: ({ op }) => ({ authorization: op.context.token ?? '' }),
      }),
    ],
  });
  expectTypeOf<keyof ContextOf<typeof client.flaky.query>>().toEqualTypeOf<
    'token' | 'skipLog' | 'retry'
  >();
  void (() => {
    void client.flaky.query('a', {
      context: { token: 't', skipLog: true, retry: () => false },
    });
    // @ts-expect-error -- nothing declares `nope`
    void client.flaky.query('a', { context: { nope: 1 } });
    // @ts-expect-error -- declared fields stay typed
    void client.flaky.query('a', { context: { retry: true } });
  });
});

test('a link that declares nothing may read any context', () => {
  const legacyLink: TRPCLink<AppRouter> = () => (opts) => opts.next(opts.op);
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [legacyLink, traceLink, endLink],
  });
  void (() => {
    void client.flaky.query('a', { context: { anything: 1, traceId: '1' } });
    // @ts-expect-error -- declared fields stay typed
    void client.flaky.query('a', { context: { traceId: 1 } });
  });

  // so does an inline link with no type at all
  const inline = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [
      () =>
        ({ op, next }) =>
          next(op),
      endLink,
    ],
  });
  void (() => {
    void inline.flaky.query('a', { context: { traceId: '1' } });
  });

  // and a `links` array typed as `TRPCLink<AppRouter>[]`
  const links: TRPCLink<AppRouter>[] = [
    httpBatchLink({ url: 'http://localhost' }),
  ];
  const fromArray = createTRPCClient({
    router: routerType<AppRouter>(),
    links,
  });
  void (() => {
    void fromArray.flaky.query('a', { context: { anything: 1 } });
    fromArray.onEvent.subscribe(undefined, {});
  });
});

test('`httpSSELink` takes the fields added to `OperationContext`', () => {
  // its `headers({ op })` reads them
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [
      splitLink({
        condition: (op) => op.type === 'subscription',
        true: httpSSELink({
          url: 'http://localhost',
          headers: ({ op }) => {
            expectTypeOf(op.context.token).toEqualTypeOf<string | undefined>();
            return { authorization: op.context.token ?? '' };
          },
        }),
        false: endLink,
      }),
    ],
  });
  expectTypeOf<
    keyof ContextOf<typeof client.onEvent.subscribe>
  >().toEqualTypeOf<'token' | 'skipLog'>();
  void (() => {
    client.onEvent.subscribe(undefined, { context: { token: 't' } });
    // @ts-expect-error -- nothing declares `nope`
    client.onEvent.subscribe(undefined, { context: { nope: 1 } });
    // @ts-expect-error -- declared fields stay typed
    client.onEvent.subscribe(undefined, { context: { token: 1 } });
  });
});

test('the client still fits where integrations take TRPCClient<AppRouter>', () => {
  const client = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [traceLink, endLink],
  });
  expectTypeOf(client).toExtend<TRPCClient<AppRouter>>();

  const noContext = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [endLink],
  });
  expectTypeOf(noContext).toExtend<TRPCClient<AppRouter>>();
});

test('the type argument form keeps taking any context', () => {
  const client = createTRPCClient<AppRouter>({
    links: [httpBatchLink({ url: 'http://localhost' })],
  });
  expectTypeOf(client).toEqualTypeOf<TRPCClient<AppRouter>>();
  void (() => {
    void client.flaky.query('a', { context: { anything: 1 } });
    client.onEvent.subscribe(undefined, {});
  });
});

test('an explicit router type still takes `router`', () => {
  const client = createTRPCClient<AppRouter>({
    router: routerType<AppRouter>(),
    links: [traceLink, endLink],
  });
  expectTypeOf(client).toEqualTypeOf<TRPCClient<AppRouter>>();
});

test('a context no link reads still fits where any context is taken', () => {
  // procedures and handles typed by each are compared both ways, e.g. a
  // server-side proxy (`Record<string, unknown>`) against a client's
  expectTypeOf<NoLinkReadsContext>().toExtend<Record<string, unknown>>();
  expectTypeOf<Record<string, unknown>>().toExtend<NoLinkReadsContext>();
});
