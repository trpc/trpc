import { EventEmitter, on } from 'node:events';
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { httpSSELink } from '@trpc/client';
import { initTRPC } from '@trpc/server';
import { makeResource, sleep } from '@trpc/server/unstable-core-do-not-import';

describe('http subscription memory', () => {
  it('should free data after each iteration (#6156)', async () => {
    const ee = new EventEmitter();
    const t = initTRPC.create({
      // no `maxDurationMs`: the stream must stay open while we collect, so
      // ending it can't be what frees the payloads
      sse: {
        ping: { enabled: true, intervalMs: 200 },
      },
    });

    const router = t.router({
      onData: t.procedure.subscription(({ signal }) =>
        on(ee as any, 'data', { signal }),
      ),
    });

    await using ctx = testServerAndClientResource(router, {
      server: {},
      client(opts) {
        return {
          links: [httpSSELink({ url: opts.httpUrl })],
        };
      },
    });

    const onStartedMock = vi.fn();
    const onDataLengthMock = vi.fn();
    const subscription = ctx.client.onData.subscribe(undefined, {
      onStarted() {
        onStartedMock();
      },
      onData(data) {
        expect(Array.isArray(data)).toBe(true);
        onDataLengthMock(data.length);
      },
    });
    using _subscription = makeResource(subscription, () =>
      subscription.unsubscribe(),
    );

    await vi.waitFor(() => {
      expect(onStartedMock).toHaveBeenCalled();
    });

    const refs = [emitData(), emitData()];

    await vi.waitFor(() => {
      expect(onDataLengthMock).toHaveBeenCalledTimes(2);
    });

    await sleep(0);
    global.gc!();

    expect(refs[0]!.deref()).toBeUndefined();
    expect(refs[1]!.deref()).toBeUndefined();

    function emitData(): WeakRef<never[]> {
      const data: never[] = [];
      const ref = new WeakRef(data);
      ee.emit('data', data);
      return ref;
    }
  });
});
