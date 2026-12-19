import { EventEmitter, getEventListeners, on } from 'node:events';
import { fetchServerResource } from '@trpc/server/__tests__/fetchServerResource';
import { EventSourcePolyfill, NativeEventSource } from 'event-source-polyfill';
import SuperJSON from 'superjson';
import type { inferAsyncIterableYield, Maybe } from '../types';
import { run, sleep } from '../utils';
import { sseHeaders, sseStreamConsumer, sseStreamProducer } from './sse';
import type { EventSourceLike } from './sse.types';
import { isTrackedEnvelope, sse, tracked } from './tracked';
import { createDeferred } from './utils/createDeferred';
import { makeResource } from './utils/disposable';

(global as any).EventSource = NativeEventSource || EventSourcePolyfill;

/* oxlint-disable no-console */
export const suppressLogs = () => {
  const error = console.error;
  const noop = () => {
    // ignore
  };

  console.error = noop;
  return () => {
    console.error = error;
  };
};

test.each(['connected', 'message', 'serialized-error'])(
  'rejects malformed JSON in %s events and closes the EventSource',
  async (event) => {
    await using server = fetchServerResource(() => {
      return new Response(`event: ${event}\ndata: invalid JSON\n\n`, {
        headers: sseHeaders,
      });
    });
    const ac = new AbortController();
    using _abort = makeResource(ac, () => ac.abort());
    const stream = sseStreamConsumer<{
      data: unknown;
      error: unknown;
      EventSource: typeof EventSourcePolyfill;
    }>({
      url: () => server.url,
      init: () => ({}),
      signal: ac.signal,
      EventSource: EventSourcePolyfill,
    });
    const iterator = stream[Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.value.type).toBe('connecting');
    const eventSource = first.value.eventSource;

    await expect(iterator.next()).rejects.toBeInstanceOf(SyntaxError);
    expect(eventSource.readyState).toBe(eventSource.CLOSED);
  },
);

test('SSE pings preserve the last value before a synchronous next error', async () => {
  let first = true;
  const data: AsyncIterable<string> = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (!first) {
            throw new Error('read failed');
          }
          first = false;
          return Promise.resolve({ done: false, value: 'ready' });
        },
      };
    },
  };
  await using server = fetchServerResource(() => {
    const stream = sseStreamProducer({ data, ping: { enabled: true } });
    return new Response(stream, { headers: sseHeaders });
  });
  const response = await fetch(server.url);
  const body = await response.text();

  expect(body).toContain('data: "ready"');
  expect(body.indexOf('event: serialized-error')).toBeGreaterThan(
    body.indexOf('data: "ready"'),
  );
});

test('e2e, server-sent events (SSE)', async () => {
  async function* data(lastEventId: string | undefined) {
    let i = lastEventId ? Number(lastEventId) : 0;
    while (true) {
      i++;
      yield tracked(String(i), i);

      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
  type Data = inferAsyncIterableYield<ReturnType<typeof data>>;

  const written: string[] = [];

  await using server = fetchServerResource(async (request) => {
    const url = new URL(request.url);

    const lastEventId: string | null =
      request.headers.get('last-event-id') ??
      url.searchParams.get('lastEventId') ??
      url.searchParams.get('Last-Event-Id');

    const stream = sseStreamProducer({
      data: data(lastEventId ?? undefined),
      serialize: (v) => SuperJSON.serialize(v),
    })
      .pipeThrough(new TextDecoderStream())
      .pipeThrough(
        // debug stream
        new TransformStream({
          transform(chunk, controller) {
            written.push(chunk);
            controller.enqueue(chunk);
          },
        }),
      );

    return new Response(stream, {
      headers: sseHeaders,
    });
  });

  const ac = new AbortController();
  const iterable = sseStreamConsumer<{
    data: Data;
    error: unknown;
    EventSource: typeof EventSourcePolyfill;
  }>({
    url: () => server.url,
    signal: ac.signal,
    init: () => ({
      lastEventIdQueryParameterName: 'lastEventId',
    }),
    deserialize: SuperJSON.deserialize,
    EventSource: EventSourcePolyfill,
  });
  let es: EventSource | null = null;

  function range(start: number, end: number) {
    return Array.from({ length: end - start }, (_, i) => i + start);
  }

  const ITERATIONS = 10;
  const values: number[] = [];
  const allEvents: inferAsyncIterableYield<typeof iterable>[] = [];
  // Iterate through the SSE events from the server
  for await (const value of iterable) {
    // Keep track of all events received
    allEvents.push(value);
    // Store reference to current EventSource instance
    es = value.eventSource;

    // If we receive a serialized error, throw it
    if (value.type === 'serialized-error') {
      throw value.error;
    }

    // Handle data events
    if (value.type === 'data') {
      // Store the actual data value
      values.push(value.data.data);

      // After receiving ITERATIONS number of values...
      if (values.length === ITERATIONS) {
        // Simulate the server crashed
        const release = suppressLogs();

        await Promise.all([
          // Restart the server
          server.restart(),
          // Wait for the EventSource to detect the error and reconnect
          new Promise<void>((resolve) => {
            es!.addEventListener(
              'error',
              () => {
                resolve();
              },
              { once: true },
            );
          }),
        ]);

        // Restore console logs
        release();
      }

      // Break after receiving double the ITERATIONS
      if (values.length === ITERATIONS * 2) {
        break;
      }
    }
  }

  expect(values).toEqual(range(1, ITERATIONS * 2 + 1));

  expect(server.abortCount).toBe(1);
  // The break after double the ITERATIONS will trigger a second socket close
  await vi.waitFor(() => expect(server.abortCount).toBe(2), {
    timeout: 1000,
  });

  expect(allEvents.filter((it) => it.type === 'connecting')).toHaveLength(2);
});

test('SSE on serverless - emit and disconnect early', async () => {
  const ee = new EventEmitter();

  async function* data(lastEventId: Maybe<number>, signal: AbortSignal) {
    let i = lastEventId ?? 0;

    for await (const _ of on(ee, 'next', { signal })) {
      yield* yieldEvent();
    }

    function* yieldEvent() {
      i++;
      yield tracked(String(i), i);
    }
  }
  type Data = inferAsyncIterableYield<ReturnType<typeof data>>;

  type RequestTrace = {
    lastEventId: string | null;
    written: string[];
  };
  const requests: RequestTrace[] = [];
  await using server = fetchServerResource(async (request) => {
    const url = new URL(request.url);

    const stringToNumber = (v: string | null) => {
      if (v === null) {
        return null;
      }
      const num = Number(v);
      if (Number.isNaN(num)) {
        return null;
      }
      return num;
    };
    const lastEventId: string | null =
      request.headers.get('last-event-id') ??
      url.searchParams.get('lastEventId') ??
      url.searchParams.get('Last-Event-Id');

    const requestTrace: RequestTrace = {
      lastEventId,
      written: [],
    };
    requests.push(requestTrace);

    const asNumber = stringToNumber(lastEventId);

    const stream = sseStreamProducer({
      data: data(asNumber, reqAbortCtrl.signal),
      serialize: (v) => SuperJSON.serialize(v),
      emitAndEndImmediately: true,
    })
      .pipeThrough(new TextDecoderStream())
      .pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            requestTrace.written.push(chunk);
            controller.enqueue(chunk);
          },
        }),
      );

    return new Response(stream, {
      headers: sseHeaders,
    });
  });

  const reqAbortCtrl = new AbortController();

  const iterable = sseStreamConsumer<{
    data: Data;
    error: unknown;
    EventSource: typeof EventSource;
  }>({
    // from: es,
    url: () => server.url,
    signal: reqAbortCtrl.signal,
    init: () => ({}),
    deserialize: SuperJSON.deserialize,
    EventSource: globalThis.EventSource,
  });

  const emitterRun = run(async () => {
    while (!reqAbortCtrl.signal.aborted) {
      await sleep(10);
      // yield 2 events at a time to test if the client will get both without reconnecting in between
      ee.emit('next');
      ee.emit('next');
    }
  });

  function range(start: number, end: number) {
    return Array.from({ length: end - start }, (_, i) => i + start);
  }

  const ITERATIONS = 3;
  const values: number[] = [];
  for await (const value of iterable) {
    if (value.type === 'serialized-error') {
      throw value.error;
    }
    if (value.type === 'data') {
      values.push(value.data.data);
      if (values.length === ITERATIONS) {
        break;
      }
    }
  }

  // Little bit of non-determinism if the producerAbortCtrl.signal has fired
  // already...
  // But in no case should it be more than 1 (which would be the case if
  // producerAbortCtrl would not be triggered properly)
  expect(ee.listenerCount('next')).toBeLessThanOrEqual(1);

  reqAbortCtrl.abort();
  expect(ee.listenerCount('next')).toBe(0);

  // make sure for this to have terminated (without errors)
  await emitterRun;

  expect(values).toEqual(range(1, ITERATIONS + 1));

  expect(requests).toHaveLength(2);
  expect(requests).toMatchInlineSnapshot(`
    Array [
      Object {
        "lastEventId": null,
        "written": Array [
          "event: connected
    ",
          "data: {}
    ",
          "

    ",
          "data: {"json":1}
    ",
          "id: 1
    ",
          "

    ",
          "data: {"json":2}
    ",
          "id: 2
    ",
          "

    ",
        ],
      },
      Object {
        "lastEventId": "2",
        "written": Array [
          "event: connected
    ",
          "data: {}
    ",
          "

    ",
          "data: {"json":3}
    ",
          "id: 3
    ",
          "

    ",
          "data: {"json":4}
    ",
          "id: 4
    ",
          "

    ",
        ],
      },
    ]
  `);
});

test.each(['stays pending', 'resolves later'])(
  'abort ends the first SSE read when the URL %s',
  async (state) => {
    await using server = fetchServerResource(() => {
      return new Response(null, { headers: sseHeaders });
    });
    const ac = new AbortController();
    const pending = createDeferred<string>();
    const url = vi.fn(() => pending.promise);
    const opened = vi.fn();
    class Source extends EventSourcePolyfill {
      constructor(url: string) {
        super(url);
        opened();
      }
    }

    const stream = sseStreamConsumer<{
      data: unknown;
      error: unknown;
      EventSource: typeof Source;
    }>({
      url,
      init: () => undefined,
      signal: ac.signal,
      EventSource: Source,
    });
    const iterator = stream[Symbol.asyncIterator]();
    const read = vi.fn();
    using _cleanup = makeResource(ac, () => {
      ac.abort();
      pending.resolve(server.url);
      void iterator.return?.();
    });
    void iterator.next().then(read);
    await vi.waitFor(() => expect(url).toHaveBeenCalledOnce());
    ac.abort();
    if (state === 'resolves later') {
      pending.resolve(server.url);
    }

    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect.soft(read).toHaveBeenCalledWith({ done: true, value: undefined });
    expect(opened).not.toHaveBeenCalled();
    expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
  },
);

test('abort during EventSource construction closes the new source', async () => {
  await using server = fetchServerResource(() => {
    return new Response(null, { headers: sseHeaders });
  });
  const ac = new AbortController();
  const sources: EventSourcePolyfill[] = [];
  using _cleanup = makeResource(sources, () => {
    for (const source of sources) {
      source.close();
    }
  });
  class Source extends EventSourcePolyfill {
    constructor(url: string) {
      super(url);
      sources.push(this);
      ac.abort();
    }
  }

  const stream = sseStreamConsumer<{
    data: unknown;
    error: unknown;
    EventSource: typeof Source;
  }>({
    url: () => server.url,
    init: () => undefined,
    signal: ac.signal,
    EventSource: Source,
  });

  const first = await stream[Symbol.asyncIterator]().next();
  expect(first.done).toBe(true);
  expect(sources.map((source) => source.readyState)).toEqual([Source.CLOSED]);
  expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
});

test('a cancelled SSE reconnect does not open a late EventSource', async () => {
  await using server = fetchServerResource(() => {
    return new Response(
      'event: connected\ndata: {"reconnectAfterInactivityMs":20}\n\n',
      {
        headers: sseHeaders,
      },
    );
  });
  const reconnect = createDeferred<string>();
  const url = vi.fn(() => reconnect.promise).mockResolvedValueOnce(server.url);
  const sources: EventSourcePolyfill[] = [];
  using _close = makeResource(sources, () => {
    for (const source of sources) {
      source.close();
    }
  });
  class Source extends EventSourcePolyfill {
    constructor(url: string) {
      super(url);
      sources.push(this);
    }
  }

  const stream = sseStreamConsumer<{
    data: unknown;
    error: unknown;
    EventSource: typeof Source;
  }>({
    url,
    init: () => undefined,
    signal: new AbortController().signal,
    EventSource: Source,
  });
  for await (const event of stream) {
    if (event.type === 'timeout') {
      break;
    }
  }
  expect(url).toHaveBeenCalledTimes(2);
  reconnect.resolve(server.url);
  // Let the pending start() resume after the reader was cancelled.
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(sources).toHaveLength(1);
});

test('SSE consumer releases the abort listener when its stream reconnects', async () => {
  const instances: FakeEventSource[] = [];

  class FakeEventSource {
    CONNECTING = 0;
    OPEN = 1;
    CLOSED = 2;
    readyState = 1;
    private listeners = new Map<
      string,
      Set<(ev: EventSourceLike.MessageEvent) => void>
    >();

    constructor(_url: string, _eventSourceInitDict?: EventSourceLike.InitDict) {
      instances.push(this);
      // the consumer subscribes synchronously once url()/init() resolve, so a
      // macrotask safely emits after that
      setTimeout(() => {
        this.#emit(
          'connected',
          JSON.stringify({ reconnectAfterInactivityMs: 20 }),
        );
      }, 0);
    }

    addEventListener(
      type: string,
      listener: (ev: EventSourceLike.MessageEvent) => void,
    ) {
      const set = this.listeners.get(type) ?? new Set();
      set.add(listener);
      this.listeners.set(type, set);
    }

    removeEventListener(
      type: string,
      listener: (ev: EventSourceLike.MessageEvent) => void,
    ) {
      this.listeners.get(type)?.delete(listener);
    }

    close() {
      this.readyState = this.CLOSED;
    }

    #emit(type: string, data: string) {
      for (const listener of this.listeners.get(type) ?? []) {
        listener({ data, lastEventId: undefined });
      }
    }
  }

  const abortCtrl = new AbortController();

  const iterable = sseStreamConsumer<{
    data: unknown;
    error: unknown;
    EventSource: typeof FakeEventSource;
  }>({
    url: () => 'http://localhost:1234/sse',
    signal: abortCtrl.signal,
    init: () => ({}),
    EventSource: FakeEventSource,
  });

  const RECONNECTS = 4; // 1 initial stream + 4 reconnects
  let reconnects = 0;
  for await (const value of iterable) {
    if (value.type === 'timeout') {
      reconnects++;
      continue;
    }
    // once the last reconnect's EventSource reported `connected`, its abort
    // listener is registered: it must be the only one left on the signal
    if (reconnects === RECONNECTS && value.type === 'connected') {
      expect(getEventListeners(abortCtrl.signal, 'abort')).toHaveLength(1);
      break;
    }
  }

  expect(instances).toHaveLength(RECONNECTS + 1);
  // every EventSource was closed
  for (const es of instances) {
    expect(es.readyState).toBe(es.CLOSED);
  }
  // breaking out disposed the live stream: no abort listener may remain
  expect(getEventListeners(abortCtrl.signal, 'abort')).toHaveLength(0);

  abortCtrl.abort();
});

describe('untracked events after a tracked event', () => {
  async function produce(
    opts: Omit<Parameters<typeof sseStreamProducer>[0], 'data'>,
    values: unknown[],
  ) {
    async function* data() {
      yield* values;
    }
    const text = await new Response(
      sseStreamProducer({ ...opts, data: data() }),
    ).text();
    return text.split('\n\n\n');
  }

  test('clear the id for the untracked event and restore it afterwards', async () => {
    expect(
      await produce({}, [tracked('1', 'a'), 'b', 'c', tracked('2', 'd'), 'e']),
    ).toEqual([
      'event: connected\ndata: {}',
      'data: "a"\nid: 1',
      'data: "b"\nid: ',
      'event: restore-id\ndata: \nid: 1',
      'data: "c"\nid: ',
      'event: restore-id\ndata: \nid: 1',
      'data: "d"\nid: 2',
      'data: "e"\nid: ',
      'event: restore-id\ndata: \nid: 2',
      'event: return\ndata: ',
      '',
    ]);
  });

  test('restore the id the client resumed from', async () => {
    expect(await produce({ lastEventId: '1' }, ['a'])).toEqual([
      'event: connected\ndata: {}',
      'data: "a"\nid: ',
      'event: restore-id\ndata: \nid: 1',
      'event: return\ndata: ',
      '',
    ]);
  });

  test('do not change events when nothing is tracked', async () => {
    expect(await produce({}, ['a', 'b'])).toEqual([
      'event: connected\ndata: {}',
      'data: "a"',
      'data: "b"',
      'event: return\ndata: ',
      '',
    ]);
  });

  test('ignore a resumed id that would break the event stream', async () => {
    expect(
      await produce({ lastEventId: '1\ndata: "injected"' }, ['a']),
    ).toEqual([
      'event: connected\ndata: {}',
      'data: "a"',
      'event: return\ndata: ',
      '',
    ]);
  });
});

describe('tracked ids', () => {
  test.each(['1\n2', '1\r2', '1\r\n2', '1\0x'])(
    'tracked() rejects %j',
    (id) => {
      expect(() => tracked(id, 'a')).toThrow(
        new Error(
          '`id` must not contain line breaks or null characters as they are not allowed in a Server-Sent Events id',
        ),
      );
    },
  );

  test.each(['1', 'a b', '2026-10-25T10:00:00.000Z'])(
    'tracked() accepts %j',
    (id) => {
      expect(isTrackedEnvelope(tracked(id, 'a'))).toBe(true);
    },
  );

  test('an id with a line break ends the stream with an error instead of adding fields', async () => {
    async function* data() {
      yield tracked('1\ndata: "injected"', 'a');
    }
    const text = await new Response(sseStreamProducer({ data: data() })).text();
    expect(text.split('\n\n\n')).toEqual([
      'event: connected\ndata: {}',
      'event: serialized-error\ndata: null',
      '',
    ]);
  });
});

test('sse()', () => {
  const event = sse({
    id: String(1),
    data: { json: 1 },
  });
  expect(isTrackedEnvelope(event)).toBe(true);

  // no properties
  sse({
    id: String(1),
    data: { json: 1 },
    // @ts-expect-error extras is not allowed
    extras: {},
  });
});
