// @vitest-environment node
import type { ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTRPCClient, httpBatchStreamLink } from '@trpc/client';
import { initTRPC, TRPCError } from '@trpc/server';
import { createHTTPServer } from '@trpc/server/adapters/standalone';
import { makeAsyncResource } from '@trpc/server/unstable-core-do-not-import';

const t = initTRPC.create();
const router = t.router({
  ping: t.procedure.query(() => 'pong'),
  mutate: t.procedure.mutation(() => 'ok'),
  fail: t.procedure.query(() => {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'nope' });
  }),
  deferred: t.procedure.query(() => ({
    value: Promise.resolve(42),
  })),
  iterable: t.procedure.query(async function* () {
    yield 1;
    yield 2;
    return 'done';
  }),
  hang: t.procedure.query(async function* (opts) {
    yield 0;
    yield 1;
    await new Promise<void>((resolve) => {
      opts.signal?.addEventListener('abort', () => resolve(), { once: true });
    });
  }),
});

type Client = ReturnType<typeof createTRPCClient<typeof router>>;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function delayResEnd(res: ServerResponse, delayMs: number) {
  const end = res.end.bind(res);
  res.end = ((...args: never[]) => {
    setTimeout(() => {
      (end as (...params: never[]) => void)(...args);
    }, delayMs);
    return res;
  }) as ServerResponse['end'];
}

interface FetchProbe {
  abortedBeforeEnd: number;
  signals: AbortSignal[];
  ended: boolean[];
}

function instrumentedFetch(probe: FetchProbe): typeof fetch {
  return async (url, init) => {
    let ended = false;
    const signal = init?.signal;
    if (signal) {
      probe.signals.push(signal);
      signal.addEventListener(
        'abort',
        () => {
          if (!ended) {
            probe.abortedBeforeEnd++;
          }
        },
        { once: true },
      );
    }
    const res = await fetch(url, init);
    const body = res.body?.pipeThrough(
      new TransformStream({
        flush() {
          ended = true;
          probe.ended.push(true);
        },
      }),
    );
    return new Response(body, res);
  };
}

async function startServer(opts: { endDelayMs?: number } = {}) {
  const server = createHTTPServer({ router });
  let connections = 0;
  server.on('connection', () => {
    connections++;
  });
  const endDelayMs = opts.endDelayMs;
  if (endDelayMs) {
    server.prependListener('request', (_req, res) => {
      delayResEnd(res, endDelayMs);
    });
  }
  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });
  const address = server.address() as AddressInfo;
  const probe: FetchProbe = {
    abortedBeforeEnd: 0,
    signals: [],
    ended: [],
  };
  const client = createTRPCClient<typeof router>({
    links: [
      httpBatchStreamLink({
        url: `http://127.0.0.1:${address.port}`,
        fetch: instrumentedFetch(probe),
      }),
    ],
  });

  return makeAsyncResource(
    {
      client,
      probe,
      get connections() {
        return connections;
      },
    },
    () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  );
}

describe('httpBatchStreamLink does not abort a fully received response', () => {
  test.each([
    [
      'query',
      async (client: Client) => {
        await expect(client.ping.query()).resolves.toBe('pong');
      },
    ],
    [
      'mutation',
      async (client: Client) => {
        await expect(client.mutate.mutate()).resolves.toBe('ok');
      },
    ],
    [
      'failed query',
      async (client: Client) => {
        await expect(client.fail.query()).rejects.toMatchObject({
          message: 'nope',
        });
      },
    ],
    [
      'mixed batch',
      async (client: Client) => {
        const [ping, fail] = await Promise.allSettled([
          client.ping.query(),
          client.fail.query(),
        ]);
        expect(ping).toEqual({ status: 'fulfilled', value: 'pong' });
        expect(fail.status).toBe('rejected');
      },
    ],
    [
      'fully-read deferred',
      async (client: Client) => {
        const result = await client.deferred.query();
        await expect(result.value).resolves.toBe(42);
      },
    ],
    [
      'fully-read iterable',
      async (client: Client) => {
        const iterable = await client.iterable.query();
        const items: number[] = [];
        for await (const item of iterable) {
          items.push(item);
        }
        expect(items).toEqual([1, 2]);
      },
    ],
  ] as const)(
    '%s does not abort the fetch before the body ends',
    async (_name, run) => {
      await using ctx = await startServer();
      await run(ctx.client);
      expect(ctx.probe.abortedBeforeEnd).toBe(0);
    },
  );

  test('reuses the HTTP/1.1 connection when res.end is delayed', async () => {
    const queries = 5;
    const endDelayMs = 20;
    await using ctx = await startServer({ endDelayMs });

    for (let i = 0; i < queries; i++) {
      await expect(ctx.client.ping.query()).resolves.toBe('pong');
      await sleep(endDelayMs + 10);
    }

    expect(ctx.connections).toBe(1);
    expect(ctx.probe.abortedBeforeEnd).toBe(0);
  });

  test('does not abort a finished response after the fallback delay', async () => {
    await using ctx = await startServer();
    await expect(ctx.client.ping.query()).resolves.toBe('pong');
    expect(ctx.probe.abortedBeforeEnd).toBe(0);
    await vi.waitFor(() => expect(ctx.probe.ended.length).toBeGreaterThan(0));
    await sleep(1_100);
    expect(ctx.probe.signals[0]?.aborted).toBe(false);
  });

  test('aborts a hung response body after every chunk was received', async () => {
    const server = createHTTPServer({ router });
    await new Promise<void>((resolve) => {
      server.listen(0, resolve);
    });
    const address = server.address() as AddressInfo;
    let signal: AbortSignal | undefined;
    const client = createTRPCClient<typeof router>({
      links: [
        httpBatchStreamLink({
          url: `http://127.0.0.1:${address.port}`,
          async fetch(url, init) {
            signal = init?.signal ?? undefined;
            const res = await fetch(url, init);
            const reader = res.body!.getReader();
            return new Response(
              new ReadableStream<Uint8Array>({
                async pull(controller) {
                  const { done, value } = await reader.read();
                  if (done) {
                    await new Promise(() => {
                      // never close
                    });
                    return;
                  }
                  controller.enqueue(value);
                },
              }),
              res,
            );
          },
        }),
      ],
    });
    await using _ctx = makeAsyncResource({}, () => {
      return new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    });

    await expect(client.ping.query()).resolves.toBe('pong');
    expect(signal?.aborted).toBe(false);
    await vi.waitFor(() => expect(signal?.aborted).toBe(true), {
      timeout: 2_000,
    });
  });
});

describe('httpBatchStreamLink still aborts when the caller stops early', () => {
  test('breaking out of an iterable aborts the fetch', async () => {
    await using ctx = await startServer();
    const hang = await ctx.client.hang.query();
    const seen: number[] = [];
    for await (const item of hang) {
      seen.push(item);
      if (item === 0) {
        break;
      }
    }
    expect(seen).toEqual([0]);
    await vi.waitFor(() =>
      expect(ctx.probe.signals.some((signal) => signal.aborted)).toBe(true),
    );
  });

  test('an AbortSignal still aborts an in-flight streamed query', async () => {
    await using ctx = await startServer();
    const ac = new AbortController();
    const hang = await ctx.client.hang.query(undefined, { signal: ac.signal });
    const iterator = hang[Symbol.asyncIterator]();
    await expect(iterator.next()).resolves.toEqual({
      value: 0,
      done: false,
    });
    ac.abort();
    await expect(async () => {
      while (true) {
        await iterator.next();
      }
    }).rejects.toThrow();
    await vi.waitFor(() =>
      expect(ctx.probe.signals.some((signal) => signal.aborted)).toBe(true),
    );
  });
});
