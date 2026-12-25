import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { httpBatchLink, httpLink, TRPCClientError } from '@trpc/client';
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
