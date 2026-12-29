import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import type { TRPCClientError } from '@trpc/client';
import type { AnyTRPCRouter } from '@trpc/server';
import { initTRPC, TRPCError } from '@trpc/server';
import type { Unsubscribable } from '@trpc/server/observable';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';
import { z } from 'zod';

// Every error here has a code `httpSubscriptionLink` doesn't retry, so each
// test makes a single attempt and counts its reports.

const t = initTRPC.create();
const router = t.router({
  authed: t.procedure
    .use(() => {
      throw new TRPCError({ code: 'UNAUTHORIZED' });
    })
    .subscription(async function* () {
      yield 1;
    }),
  integer: t.procedure.input(z.number().int()).subscription(async function* () {
    yield 1;
  }),
  open: t.procedure.subscription(async function* () {
    yield 1;
  }),
  failsWhileStreaming: t.procedure.subscription(async function* () {
    throw new TRPCError({ code: 'CONFLICT' });
  }),
});

type Ctx<TRouter extends AnyTRPCRouter> = ReturnType<
  typeof testServerAndClientResource<TRouter>
>;

/** What the server reported to `onError`. */
function reportsOf<TRouter extends AnyTRPCRouter>(ctx: Ctx<TRouter>) {
  return ctx.onErrorSpy.mock.calls.map(([info]) => ({
    path: info.path,
    type: info.type,
    code: info.error.code,
  }));
}

/**
 * Subscribes until the client gets an error, then returns the error's code
 * on the client and what the server reported to `onError`.
 */
async function subscribeUntilError<TRouter extends AnyTRPCRouter>(opts: {
  ctx: Ctx<TRouter>;
  subscribe: (
    onError: (err: TRPCClientError<TRouter>) => void,
  ) => Unsubscribable;
}) {
  const onError = vi.fn<(err: TRPCClientError<TRouter>) => void>();
  const subscription = opts.subscribe(onError);
  using _subscription = makeResource(subscription, () =>
    subscription.unsubscribe(),
  );
  await vi.waitFor(() => {
    expect(onError).toHaveBeenCalledTimes(1);
  });

  return {
    clientCode: onError.mock.calls[0]?.[0].data?.code,
    reported: reportsOf(opts.ctx),
  };
}

test('an SSE subscription failing in a middleware is reported to onError once', async () => {
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpSubscriptionLink',
  });

  expect(
    await subscribeUntilError({
      ctx,
      subscribe: (onError) =>
        ctx.client.authed.subscribe(undefined, { onError }),
    }),
  ).toEqual({
    clientCode: 'UNAUTHORIZED',
    reported: [{ path: 'authed', type: 'subscription', code: 'UNAUTHORIZED' }],
  });
});

test('an SSE subscription failing in its input parser is reported to onError once', async () => {
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpSubscriptionLink',
  });

  expect(
    await subscribeUntilError({
      ctx,
      subscribe: (onError) => ctx.client.integer.subscribe(1.5, { onError }),
    }),
  ).toEqual({
    clientCode: 'BAD_REQUEST',
    reported: [{ path: 'integer', type: 'subscription', code: 'BAD_REQUEST' }],
  });
});

test('an SSE subscription failing in createContext is reported to onError once', async () => {
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpSubscriptionLink',
    server: {
      createContext: () => {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      },
    },
  });

  expect(
    await subscribeUntilError({
      ctx,
      subscribe: (onError) => ctx.client.open.subscribe(undefined, { onError }),
    }),
  ).toEqual({
    clientCode: 'UNAUTHORIZED',
    reported: [{ path: 'open', type: 'subscription', code: 'UNAUTHORIZED' }],
  });
});

test('an SSE subscription failing while it streams is still reported to onError', async () => {
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpSubscriptionLink',
  });

  expect(
    await subscribeUntilError({
      ctx,
      subscribe: (onError) =>
        ctx.client.failsWhileStreaming.subscribe(undefined, { onError }),
    }),
  ).toEqual({
    clientCode: 'CONFLICT',
    reported: [
      { path: 'failsWhileStreaming', type: 'subscription', code: 'CONFLICT' },
    ],
  });
});

test('an SSE subscription refused because SSE is disabled is still reported to onError', async () => {
  const disabled = initTRPC.create({ sse: { enabled: false } });
  const disabledRouter = disabled.router({
    open: disabled.procedure.subscription(async function* () {
      yield 1;
    }),
  });
  await using ctx = testServerAndClientResource(disabledRouter, {
    clientLink: 'httpSubscriptionLink',
  });

  expect(
    await subscribeUntilError({
      ctx,
      subscribe: (onError) => ctx.client.open.subscribe(undefined, { onError }),
    }),
  ).toEqual({
    clientCode: 'METHOD_NOT_SUPPORTED',
    reported: [
      { path: 'open', type: 'subscription', code: 'METHOD_NOT_SUPPORTED' },
    ],
  });
});

test('an SSE subscription with pings failing in a middleware is reported to onError once', async () => {
  const pinged = initTRPC.create({
    sse: { ping: { enabled: true, intervalMs: 50 } },
  });
  const pingedRouter = pinged.router({
    authed: pinged.procedure
      .use(() => {
        throw new TRPCError({ code: 'UNAUTHORIZED' });
      })
      .subscription(async function* () {
        yield 1;
      }),
  });
  await using ctx = testServerAndClientResource(pingedRouter, {
    clientLink: 'httpSubscriptionLink',
  });

  expect(
    await subscribeUntilError({
      ctx,
      subscribe: (onError) =>
        ctx.client.authed.subscribe(undefined, { onError }),
    }),
  ).toEqual({
    clientCode: 'UNAUTHORIZED',
    reported: [{ path: 'authed', type: 'subscription', code: 'UNAUTHORIZED' }],
  });
});

test('a POST to an SSE subscription is reported to onError once', async () => {
  await using ctx = testServerAndClientResource(router);

  const res = await fetch(`${ctx.httpUrl}/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
  });
  // the stream sends the error and ends, so both reports would be in
  expect(await res.text()).toContain('METHOD_NOT_SUPPORTED');

  expect(reportsOf(ctx)).toEqual([
    { path: 'open', type: 'subscription', code: 'METHOD_NOT_SUPPORTED' },
  ]);
});
