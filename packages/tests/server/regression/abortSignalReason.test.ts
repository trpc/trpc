import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import {
  httpBatchLink,
  httpBatchStreamLink,
  httpLink,
  TRPCClientError,
} from '@trpc/client';
import { initTRPC } from '@trpc/server';
import { createDeferred } from '@trpc/server/unstable-core-do-not-import';

const t = initTRPC.create();

function setup(link: typeof httpLink | typeof httpBatchLink) {
  const started = createDeferred<void>();
  const router = t.router({
    slow: t.procedure.query(async (opts) => {
      started.resolve();
      await new Promise((resolve) => {
        opts.signal?.addEventListener('abort', resolve);
      });
      return 'never';
    }),
  });
  const ctx = testServerAndClientResource(router, {
    client: (clientOpts) => ({ links: [link({ url: clientOpts.httpUrl })] }),
  });
  return { ctx, started };
}

describe.each([
  ['httpLink', httpLink],
  ['httpBatchLink', httpBatchLink],
] as const)('%s', (_name, link) => {
  test("an aborted call fails with the signal's reason", async () => {
    const { ctx, started } = setup(link);
    await using _ctx = ctx;

    const reason = new Error('the user left the page');
    const ac = new AbortController();
    const promise = ctx.client.slow.query(undefined, { signal: ac.signal });
    await started.promise;
    ac.abort(reason);

    const error = await promise.catch((cause) => cause);
    expect(error).toBeInstanceOf(TRPCClientError);
    expect(error.cause).toBe(reason);
  });

  test('a call that times out fails with a TimeoutError', async () => {
    const { ctx } = setup(link);
    await using _ctx = ctx;

    const error = await ctx.client.slow
      .query(undefined, { signal: AbortSignal.timeout(50) })
      .catch((cause) => cause);
    expect(error).toBeInstanceOf(TRPCClientError);
    expect(error.cause.name).toBe('TimeoutError');
  });
});

describe.each([
  ['httpBatchLink', httpBatchLink],
  ['httpBatchStreamLink', httpBatchStreamLink],
] as const)('%s', (_name, link) => {
  // the request of a batch is aborted once all its calls are, with the
  // reason of the last one
  test('calls of one batch each fail with their own reason', async () => {
    const router = t.router({
      slow: t.procedure.query(() => 'never'),
    });
    await using ctx = testServerAndClientResource(router, {
      client: (clientOpts) => ({ links: [link({ url: clientOpts.httpUrl })] }),
    });

    const first = new AbortController();
    const second = new AbortController();
    const reason = new Error('the user left the page');
    const promises = [
      ctx.client.slow.query(undefined, { signal: first.signal }),
      ctx.client.slow.query(undefined, { signal: second.signal }),
    ].map((promise) => promise.catch((cause) => cause));
    first.abort();
    second.abort(reason);

    const [firstError, secondError] = await Promise.all(promises);
    expect(firstError).toBeInstanceOf(TRPCClientError);
    expect(firstError.cause.name).toBe('AbortError');
    expect(secondError).toBeInstanceOf(TRPCClientError);
    expect(secondError.cause).toBe(reason);
  });

  test('an abort reason is not read as an error response', async () => {
    const router = t.router({
      slow: t.procedure.query(() => 'never'),
    });
    await using ctx = testServerAndClientResource(router, {
      client: (clientOpts) => ({ links: [link({ url: clientOpts.httpUrl })] }),
    });

    // the first looks like what a server sends for a failed call, and the
    // second is not equal to itself
    const reasons = [{ error: { code: -32603, message: 'cancelled' } }, NaN];
    const controllers = reasons.map(() => new AbortController());
    const promises = controllers.map((controller) =>
      ctx.client.slow
        .query(undefined, { signal: controller.signal })
        .catch((cause) => cause),
    );
    controllers.forEach((controller, index) => {
      controller.abort(reasons[index]);
    });

    const errors = await Promise.all(promises);
    expect(errors[0]).toBeInstanceOf(TRPCClientError);
    expect(errors[0].cause).toBe(reasons[0]);
    expect(errors[0].shape).toBeUndefined();
    expect(errors[1]).toBeInstanceOf(TRPCClientError);
    expect(errors[1].cause).toBeNaN();
  });
});
