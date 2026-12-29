import { EventEmitter, on } from 'node:events';
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { suppressLogsUntil } from '@trpc/server/__tests__/suppressLogs';
import type { TRPCClientError } from '@trpc/client';
import { createTRPCClient, httpSSELink } from '@trpc/client';
import type { TRPCConnectionState } from '@trpc/client/unstable-internals';
import { initTRPC, tracked, TRPCError } from '@trpc/server';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';
import { z } from 'zod';

type Context = { version: string | undefined };

function setup(opts: {
  allowMethodOverride: boolean;
  maxDurationMs: number | undefined;
}) {
  const ee = new EventEmitter();
  const onConnection =
    vi.fn<(args: { version: string | undefined; input: unknown }) => void>();
  const createContext = vi.fn<(version: string | undefined) => Context>(
    (version) => ({ version }),
  );

  const t = initTRPC
    .context<Context>()
    .create({ sse: { maxDurationMs: opts.maxDurationMs } });
  const router = t.router({
    numbers: t.procedure
      .input(z.object({ lastEventId: z.string().optional() }).optional())
      .subscription(async function* (opts) {
        onConnection({ version: opts.ctx.version, input: opts.input });
        for await (const [num] of on(ee, 'data', { signal: opts.signal })) {
          yield tracked(String(num), num as number);
        }
      }),
  });

  const ctx = testServerAndClientResource(router, {
    server: {
      allowMethodOverride: opts.allowMethodOverride,
      createContext(ctxOpts) {
        const header = ctxOpts.req.headers['x-version'];
        return createContext(typeof header === 'string' ? header : undefined);
      },
    },
  });

  return {
    ...ctx,
    onConnection,
    createContext,
    emit: (num: number) => ee.emit('data', num),
    listenerCount: () => ee.listenerCount('data'),
  };
}

test('runs `headers` again for each reconnect and resumes from the last event id', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  let version = 0;
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        headers: () => ({ 'x-version': String(++version) }),
        reconnect: { delay: () => 0 },
      }),
    ],
  });

  const onData = vi.fn<(args: { id: string; data: number }) => void>();
  const sub = client.numbers.subscribe(undefined, { onData });
  using _sub = makeResource({}, () => sub.unsubscribe());

  await vi.waitFor(() => {
    expect(ctx.listenerCount()).toBe(1);
  });
  ctx.emit(1);
  await vi.waitFor(() => {
    expect(onData).toHaveBeenCalledTimes(1);
  });

  await suppressLogsUntil(async () => {
    ctx.destroyConnections();
    await vi.waitFor(() => {
      expect(ctx.onConnection).toHaveBeenCalledTimes(2);
    });
  });

  expect(ctx.onConnection.mock.calls.map((call) => call[0])).toEqual([
    { version: '1', input: undefined },
    { version: '2', input: { lastEventId: '1' } },
  ]);

  await vi.waitFor(() => {
    expect(ctx.listenerCount()).toBe(1);
  });
  ctx.emit(2);
  await vi.waitFor(() => {
    expect(onData).toHaveBeenCalledTimes(2);
  });
  expect(onData.mock.calls.map((call) => call[0])).toEqual([
    { id: '1', data: 1 },
    { id: '2', data: 2 },
  ]);
});

test('a non-retryable error ends the subscription without reconnecting', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  ctx.createContext.mockImplementation(() => {
    throw new TRPCError({ code: 'UNAUTHORIZED' });
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [httpSSELink({ url: ctx.httpUrl, reconnect: { delay: () => 0 } })],
  });

  const onError = vi.fn<(err: TRPCClientError<typeof ctx.router>) => void>();
  client.numbers.subscribe(undefined, { onError });

  await vi.waitFor(() => {
    expect(onError).toHaveBeenCalledTimes(1);
  });
  expect(onError.mock.calls[0]![0].data?.code).toBe('UNAUTHORIZED');
  expect(ctx.createContext).toHaveBeenCalledTimes(1);
});

test('gives up after `reconnect.attempts` failed connections in a row', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  ctx.createContext.mockImplementation(() => {
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'down' });
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        reconnect: { attempts: 2, delay: () => 0 },
      }),
    ],
  });

  const onError = vi.fn<(err: TRPCClientError<typeof ctx.router>) => void>();
  const onConnectionStateChange =
    vi.fn<
      (state: TRPCConnectionState<TRPCClientError<typeof ctx.router>>) => void
    >();
  await suppressLogsUntil(async () => {
    client.numbers.subscribe(undefined, { onError, onConnectionStateChange });
    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  expect(onError.mock.calls[0]![0].data?.code).toBe('INTERNAL_SERVER_ERROR');
  // the first connection and 2 retries
  expect(ctx.createContext).toHaveBeenCalledTimes(3);
  const retries = onConnectionStateChange.mock.calls.filter(
    ([state]) => state.state === 'connecting' && state.error,
  );
  expect(retries).toHaveLength(2);
});

test('retries failed connections forever by default, like `EventSource`', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  ctx.createContext.mockImplementation(() => {
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'down' });
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        reconnect: { delay: () => 0 },
      }),
    ],
  });

  const onError = vi.fn<(err: TRPCClientError<typeof ctx.router>) => void>();
  await suppressLogsUntil(async () => {
    const sub = client.numbers.subscribe(undefined, { onError });
    using _sub = makeResource({}, () => sub.unsubscribe());
    await vi.waitFor(() => {
      expect(ctx.createContext.mock.calls.length).toBeGreaterThan(10);
    });
  });

  expect(onError).not.toHaveBeenCalled();
});

test('reads a JSON error response instead of the event stream', async () => {
  // the server doesn't accept POST subscriptions without `allowMethodOverride`
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        methodOverride: 'POST',
        reconnect: { delay: () => 0 },
      }),
    ],
  });

  const onError = vi.fn<(err: TRPCClientError<typeof ctx.router>) => void>();
  await suppressLogsUntil(async () => {
    client.numbers.subscribe(undefined, { onError });
    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  expect(onError.mock.calls[0]![0].data?.code).toBe('METHOD_NOT_SUPPORTED');
  expect(onError.mock.calls[0]![0].data?.httpStatus).toBe(405);
});

test('`methodOverride: POST` sends the input in the body', async () => {
  await using ctx = setup({
    allowMethodOverride: true,
    maxDurationMs: undefined,
  });
  const fetchSpy = vi.fn<typeof fetch>((...args) => fetch(...args));
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        methodOverride: 'POST',
        fetch: fetchSpy,
      }),
    ],
  });

  const onData = vi.fn<(args: { id: string; data: number }) => void>();
  const sub = client.numbers.subscribe({ lastEventId: '5' }, { onData });
  using _sub = makeResource({}, () => sub.unsubscribe());

  await vi.waitFor(() => {
    expect(ctx.listenerCount()).toBe(1);
  });
  // on the wire: a POST with the input in the body, not the URL
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  const [url, init] = fetchSpy.mock.calls[0]!;
  expect(init?.method).toBe('POST');
  expect(typeof init?.body).toBe('string');
  expect(JSON.parse(init?.body as string)).toEqual({ lastEventId: '5' });
  expect(typeof url).toBe('string');
  expect(new URL(url as string).searchParams.has('input')).toBe(false);
  expect(ctx.onConnection.mock.calls[0]![0].input).toEqual({
    lastEventId: '5',
  });
  ctx.emit(6);
  await vi.waitFor(() => {
    expect(onData).toHaveBeenCalledTimes(1);
  });
});

test('a stream the server ends reconnects without counting as a failure', async () => {
  await using ctx = setup({ allowMethodOverride: false, maxDurationMs: 50 });
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        // any failure would end the subscription
        reconnect: { attempts: 0 },
      }),
    ],
  });

  const onError = vi.fn();
  const sub = client.numbers.subscribe(undefined, { onError });
  using _sub = makeResource({}, () => sub.unsubscribe());

  // each response ends at `maxDurationMs` without the `return` event
  await vi.waitFor(() => {
    expect(ctx.onConnection.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
  expect(onError).not.toHaveBeenCalled();
});

test('retries an error response that is not a tRPC error', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  // a proxy's error, shaped like a tRPC error response but without a code
  const fetchSpy = vi.fn(
    async () =>
      new Response(JSON.stringify({ error: { message: 'Bad gateway' } }), {
        status: 502,
      }),
  );
  const client = createTRPCClient<typeof ctx.router>({
    links: [
      httpSSELink({
        url: ctx.httpUrl,
        fetch: fetchSpy,
        reconnect: { attempts: 2, delay: () => 0 },
      }),
    ],
  });

  const onError = vi.fn<(err: TRPCClientError<typeof ctx.router>) => void>();
  client.numbers.subscribe(undefined, { onError });

  await vi.waitFor(() => {
    expect(onError).toHaveBeenCalledTimes(1);
  });
  expect(onError.mock.calls[0]![0].message).toBe(
    'The subscription request failed with an unexpected response',
  );
  // the first request and 2 retries
  expect(fetchSpy).toHaveBeenCalledTimes(3);
});

test('runs a `url` function again for each reconnect', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  const url = vi.fn(async () => ctx.httpUrl);
  const client = createTRPCClient<typeof ctx.router>({
    links: [httpSSELink({ url, reconnect: { delay: () => 0 } })],
  });

  const sub = client.numbers.subscribe(undefined, { onData: vi.fn() });
  using _sub = makeResource({}, () => sub.unsubscribe());

  await vi.waitFor(() => {
    expect(ctx.onConnection).toHaveBeenCalledTimes(1);
  });
  await suppressLogsUntil(async () => {
    ctx.destroyConnections();
    await vi.waitFor(() => {
      expect(ctx.onConnection).toHaveBeenCalledTimes(2);
    });
  });
  expect(url).toHaveBeenCalledTimes(2);
});

/** A `fetch` that answers with an event stream `write` feeds */
function fakeSSEFetch(
  write: (send: (text: string) => void) => Promise<void> | void,
) {
  return vi.fn(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            const encoder = new TextEncoder();
            await write((text) => controller.enqueue(encoder.encode(text)));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );
}

test('bytes of an unfinished event keep the inactivity timeout from firing', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  const fetchSpy = fakeSSEFetch(async (send) => {
    send('event: connected\ndata: {"reconnectAfterInactivityMs":100}\n\n');
    // one event, in parts 60ms apart: 300ms in all, 60ms between bytes
    for (const part of ['data: ', '1', '2', '3', '\n\n']) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      send(part);
    }
    send('event: return\ndata: \n\n');
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [httpSSELink({ url: ctx.httpUrl, fetch: fetchSpy })],
  });

  const onData = vi.fn();
  const onComplete = vi.fn();
  client.numbers.subscribe(undefined, { onData, onComplete });

  await vi.waitFor(() => {
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
  expect(onData.mock.calls).toEqual([[123]]);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test('delivers nothing after the caller aborts, even from the same chunk', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  const fetchSpy = fakeSSEFetch((send) => {
    send('event: connected\ndata: {}\n\ndata: 1\n\ndata: 2\n\ndata: 3\n\n');
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [httpSSELink({ url: ctx.httpUrl, fetch: fetchSpy })],
  });

  const ac = new AbortController();
  const onData = vi.fn(() => ac.abort());
  const onComplete = vi.fn();
  client.numbers.subscribe(undefined, {
    signal: ac.signal,
    onData,
    onComplete,
  });

  await vi.waitFor(() => {
    expect(onData).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(onData).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledTimes(1);
});

test('empty reads do not keep the inactivity timeout from firing', async () => {
  await using ctx = setup({
    allowMethodOverride: false,
    maxDurationMs: undefined,
  });
  const fetchedAt: number[] = [];
  const fetchSpy = vi.fn(async () => {
    fetchedAt.push(Date.now());
    let timer: ReturnType<typeof setInterval> | undefined = undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            'event: connected\ndata: {"reconnectAfterInactivityMs":100}\n\n',
          ),
        );
        timer = setInterval(() => controller.enqueue(new Uint8Array()), 20);
      },
      // the link cancels the body when it reconnects or unsubscribes
      cancel() {
        clearInterval(timer);
      },
    });
    return new Response(body, {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const client = createTRPCClient<typeof ctx.router>({
    links: [httpSSELink({ url: ctx.httpUrl, fetch: fetchSpy })],
  });

  const onConnectionStateChange =
    vi.fn<
      (state: TRPCConnectionState<TRPCClientError<typeof ctx.router>>) => void
    >();
  const sub = client.numbers.subscribe(undefined, {
    onData: vi.fn(),
    onConnectionStateChange,
  });
  using _sub = makeResource({}, () => sub.unsubscribe());

  await vi.waitFor(() => {
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
  // the second request came from the 100ms inactivity timeout, not an
  // immediate reconnect
  expect(fetchedAt[1]! - fetchedAt[0]!).toBeGreaterThanOrEqual(95);
  expect(onConnectionStateChange).toHaveBeenCalledWith(
    expect.objectContaining({
      state: 'connecting',
      error: expect.objectContaining({
        message: expect.stringContaining('Timeout of 100ms'),
      }),
    }),
  );
});
