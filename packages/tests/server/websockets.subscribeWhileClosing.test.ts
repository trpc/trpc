import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { initTRPC } from '@trpc/server';
import { createDeferred } from '@trpc/server/unstable-core-do-not-import';

function createRouter(opts: {
  slowStarted: () => void;
  slowResult: Promise<string>;
}) {
  const t = initTRPC.create();
  return t.router({
    slow: t.procedure.query(() => {
      opts.slowStarted();
      return opts.slowResult;
    }),
    sub: t.procedure.subscription(async function* ({ signal }) {
      yield 'started';
      await new Promise((resolve) => {
        signal?.addEventListener('abort', resolve);
      });
    }),
  });
}

describe('a subscription started while wsClient.close() waits for a query', () => {
  test.each([false, true])(
    'completes once the socket closes (lazy: %s)',
    async (lazy) => {
      const slowStarted = createDeferred<void>();
      const slowResult = createDeferred<string>();
      await using ctx = testServerAndClientResource(
        createRouter({
          slowStarted: () => slowStarted.resolve(),
          slowResult: slowResult.promise,
        }),
        {
          clientLink: 'wsLink',
          wsClient: { lazy: { enabled: lazy, closeMs: 0 } },
        },
      );

      const slow = ctx.client.slow.query();
      // Once the server has `slow`, `close()` waits for it, and the socket
      // stays open meanwhile.
      await slowStarted.promise;
      const closed = ctx.wsClient.close();

      const onData = vi.fn();
      const onComplete = vi.fn();
      const onError = vi.fn();
      const subscription = ctx.client.sub.subscribe(undefined, {
        onData,
        onComplete,
        onError,
      });
      await vi.waitFor(() => {
        expect(onData).toHaveBeenCalledExactlyOnceWith('started');
      });

      slowResult.resolve('done');
      expect(await slow).toBe('done');
      await closed;

      // `close()` ends it like the ones it found before waiting.
      await vi.waitFor(() => {
        expect(onComplete).toHaveBeenCalledTimes(1);
      });
      expect(onError).not.toHaveBeenCalled();
      subscription.unsubscribe();
    },
  );
});
