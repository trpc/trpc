import { fetchServerResource } from '@trpc/server/__tests__/fetchServerResource';
import '@testing-library/react';
import SuperJSON from 'superjson';
import { run } from '../utils';
import type { ConsumerOnError, ProducerOnError } from './jsonl';
import { jsonlStreamConsumer, jsonlStreamProducer } from './jsonl';
import { createDeferred } from './utils/createDeferred';
import { makeResource } from './utils/disposable';
import { readableStreamFrom } from './utils/readableStreamFrom';

test('encode/decode with superjson', async () => {
  const abortController = new AbortController();
  const data = {
    0: Promise.resolve({
      foo: {
        bar: {
          baz: 'qux',
        },
      },
      deferred: Promise.resolve(42),
    }),
    1: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        yield 1;
        yield 2;
        yield 3;
      },
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
  });

  const [stream1, stream2] = stream.tee();

  const streamEnd = run(async () => {
    const reader = stream2.pipeThrough(new TextDecoderStream()).getReader();
    const aggregated: string[] = [];
    while (true) {
      const res = await reader.read();

      if (res.value) {
        aggregated.push(res.value);
      }
      if (res.done) {
        break;
      }
    }
    return aggregated;
  });

  const aggregated = await streamEnd;

  expect(aggregated).toMatchInlineSnapshot(`
    Array [
      "{"json":{"0":[[0],[null,0,0]],"1":[[0],[null,0,1]]}}
    ",
      "{"json":[0,0,[[{"foo":{"bar":{"baz":"qux"}},"deferred":0}],["deferred",0,2]]]}
    ",
      "{"json":[1,0,[[0],[null,1,3]]]}
    ",
      "{"json":[2,0,[[42]]]}
    ",
      "{"json":[3,1,[[1]]]}
    ",
      "{"json":[3,1,[[2]]]}
    ",
      "{"json":[3,1,[[3]]]}
    ",
      "{"json":[3,0,[[]]]}
    ",
    ]
  `);

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: stream1,
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController,
  });

  {
    expect(head[0]).toBeInstanceOf(Promise);

    const value = await head[0];
    expect(value.deferred).toBeInstanceOf(Promise);

    await expect(value.deferred).resolves.toBe(42);

    expect(value.foo.bar.baz).toBe('qux');
  }
  {
    expect(head[1]).toBeInstanceOf(Promise);

    const iterable = await head[1];

    const aggregated: number[] = [];
    for await (const item of iterable) {
      aggregated.push(item);
    }
    expect(aggregated).toEqual([1, 2, 3]);
  }

  expect(abortController.signal.aborted).toBe(true);
});

test('encode/decode - error', async () => {
  const abortController = new AbortController();
  const data = {
    0: Promise.resolve({
      foo: {
        bar: {
          baz: 'qux',
        },
      },
      deferred: Promise.reject(new Error('promise')),
    }),
    1: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        yield 1;
        yield 2;
        yield 3;
        throw new Error('iterable');
      },
    }),
  } as const;

  const errors: unknown[] = [];

  const onProducerErrorSpy =
    vi.fn<(...args: Parameters<ProducerOnError>) => void>();
  const onConsumerErrorSpy =
    vi.fn<(...args: Parameters<ConsumerOnError>) => void>();

  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
    onError: onProducerErrorSpy,
  });

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: stream,
    deserialize: (v) => SuperJSON.deserialize(v),
    onError: onConsumerErrorSpy,
    abortController,
  });

  {
    expect(head[0]).toBeInstanceOf(Promise);

    const value = await head[0];
    expect(value.deferred).toBeInstanceOf(Promise);

    await expect(value.deferred).rejects.toThrowErrorMatchingInlineSnapshot(
      `[Error: Received error from server]`,
    );
  }
  {
    expect(head[1]).toBeInstanceOf(Promise);

    const iterable = await head[1];

    const aggregated: number[] = [];
    try {
      for await (const item of iterable) {
        aggregated.push(item);
      }
    } catch (err) {
      errors.push(err);
    }
    expect(aggregated).toEqual([1, 2, 3]);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchInlineSnapshot(
      `[Error: Received error from server]`,
    );
  }

  expect(onProducerErrorSpy).toHaveBeenCalledTimes(2);
  expect(onProducerErrorSpy.mock.calls).toMatchInlineSnapshot(`
    Array [
      Array [
        Object {
          "error": [Error: promise],
          "path": Array [
            "0",
            "deferred",
          ],
        },
      ],
      Array [
        Object {
          "error": [Error: iterable],
          "path": Array [
            "1",
          ],
        },
      ],
    ]
  `);

  // await meta.reader.closed;
  expect(abortController.signal.aborted).toBe(true);
  expect(onConsumerErrorSpy).toHaveBeenCalledTimes(0);
});

test('decode - bad data', async () => {
  const abortController = new AbortController();
  const textEncoder = new TextEncoderStream();
  const writer = textEncoder.writable.getWriter();

  try {
    (async () => {
      await writer.write(
        JSON.stringify({
          error: 'bad data',
        }) + '\n',
      );
      await writer.close();
    })().catch(() => {
      // noop
    });
    await jsonlStreamConsumer({
      from: textEncoder.readable,
      deserialize: (v) => SuperJSON.deserialize(v),
      abortController,
    });
    expect(true).toBe(false);
  } catch (err) {
    // console.log('err', err);
    expect(err).toMatchInlineSnapshot(
      `[TypeError: Cannot convert undefined or null to object]`,
    );
  }
});

function serverResourceForStream(
  stream: ReadableStream,
  headers: Record<string, string> = {},
) {
  return fetchServerResource(async () => {
    return new Response(stream, {
      headers,
    });
  });
}
test('e2e, create server', async () => {
  const abortController = new AbortController();
  const data = {
    0: Promise.resolve({
      foo: {
        bar: {
          baz: 'qux',
        },
      },
      deferred: Promise.resolve(42),
      slow: new Promise<string>((resolve) => {
        setTimeout(() => {
          resolve('___________RESOLVE________');
        }, 10);
      }),
    }),
    1: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        yield 1;
        yield 2;
        yield 3;
      },
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
  });

  await using server = serverResourceForStream(stream);

  const res = await fetch(server.url);

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: res.body!,
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController,
  });

  {
    expect(head[0]).toBeInstanceOf(Promise);

    const value = await head[0];
    expect(value.deferred).toBeInstanceOf(Promise);

    await expect(value.deferred).resolves.toBe(42);

    expect(value.foo.bar.baz).toBe('qux');
  }
  {
    expect(head[1]).toBeInstanceOf(Promise);

    const iterable = await head[1];

    const aggregated: number[] = [];
    for await (const item of iterable) {
      aggregated.push(item);
    }
    expect(aggregated).toEqual([1, 2, 3]);
  }

  {
    const value = await head[0];
    expect(value.slow).toBeInstanceOf(Promise);
    await expect(value.slow).resolves.toMatchInlineSnapshot(
      `"___________RESOLVE________"`,
    );
  }
  expect(abortController.signal.aborted).toBe(true);
});

test('e2e, client aborts request halfway through', async () => {
  const clientAbort = new AbortController();

  const onFinally = vi.fn();

  const onConsumerErrorSpy =
    vi.fn<(...args: Parameters<ConsumerOnError>) => void>();
  const onProducerErrorSpy =
    vi.fn<(...args: Parameters<ProducerOnError>) => void>();

  let yielded = 0;
  const data = {
    0: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        using _ = makeResource({}, onFinally);
        for (let i = 0; i < 10; i++) {
          yielded++;
          yield i;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      },
    }),
  } as const;

  const stream = jsonlStreamProducer({
    data,
    onError: onProducerErrorSpy,
  });
  await using server = serverResourceForStream(stream);

  const res = await fetch(server.url, {
    signal: clientAbort.signal,
  });
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: res.body!,
    onError: onConsumerErrorSpy,
    abortController: clientAbort,
  });

  const iterable = await head[0];

  for await (const item of iterable) {
    if (item === 2) {
      expect(onFinally).not.toHaveBeenCalled();
      expect(clientAbort.signal.aborted).toBe(false);
      break;
    }
  }

  expect(clientAbort.signal.aborted).toBe(true);
  // wait for stopped
  await vi.waitFor(() => {
    expect(onFinally).toHaveBeenCalled();
  });

  expect(yielded).toBeLessThan(10);

  const errors = onConsumerErrorSpy.mock.calls.map(
    (it) => (it[0].error as Error).message,
  );
  expect(errors).toMatchInlineSnapshot(`
    Array [
      "This operation was aborted",
    ]
  `);
  expect(onConsumerErrorSpy).toHaveBeenCalledTimes(1);
  expect(onProducerErrorSpy).toHaveBeenCalledTimes(0);
});

test('e2e, client aborts request halfway through - through breaking async iterable', async () => {
  const clientAbort = new AbortController();

  const onFinally = vi.fn();

  const onConsumerErrorSpy =
    vi.fn<(...args: Parameters<ConsumerOnError>) => void>();
  const onProducerErrorSpy =
    vi.fn<(...args: Parameters<ProducerOnError>) => void>();

  const data = {
    0: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        using _ = makeResource({}, onFinally);

        let i = 0;
        while (true) {
          yield i++;

          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      },
    }),
  } as const;

  const stream = jsonlStreamProducer({
    data,
    onError: onProducerErrorSpy,
  });
  await using server = serverResourceForStream(stream);

  const res = await fetch(server.url, {
    signal: clientAbort.signal,
  });
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: res.body!,
    onError: onConsumerErrorSpy,
    abortController: clientAbort,
  });
  const iterable = await head[0];

  for await (const item of iterable) {
    if (item === 3) {
      // ✨ This will actually abort the full stream and the request since there's no more data to read

      expect(clientAbort.signal.aborted).toBe(false);
      expect(onFinally).not.toHaveBeenCalled();
      break;
    }
  }
  expect(clientAbort.signal.aborted).toBe(true);

  // wait for stopped
  await vi.waitFor(() => {
    expect(onFinally).toHaveBeenCalled();
  });

  const errors = onConsumerErrorSpy.mock.calls.map(
    (it) => (it[0].error as Error).message,
  );
  expect(errors).toMatchInlineSnapshot(`
    Array [
      "This operation was aborted",
    ]
  `);

  expect(onProducerErrorSpy).toHaveBeenCalledTimes(0);
  expect(onConsumerErrorSpy).toHaveBeenCalledTimes(1);
});

test('e2e, encode/decode - maxDepth', async () => {
  const onError = vi.fn<(...args: Parameters<ProducerOnError>) => void>();
  const data = {
    0: Promise.resolve({
      foo: 'bar',
      deferred: Promise.resolve(42),
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: SuperJSON.serialize,
    onError,
    maxDepth: 1,
  });

  await using server = serverResourceForStream(stream);

  const ac = new AbortController();
  const res = await fetch(server.url, {
    signal: ac.signal,
  });
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: res.body!,
    deserialize: SuperJSON.deserialize,
    abortController: ac,
  });

  {
    expect(head[0]).toBeInstanceOf(Promise);

    const value = await head[0];
    await expect(value.deferred).rejects.toMatchInlineSnapshot(
      `[Error: Received error from server]`,
    );
  }

  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls).toMatchInlineSnapshot(`
    Array [
      Array [
        Object {
          "error": [Error: Max depth reached at path: 0.deferred],
          "path": Array [
            "0",
            "deferred",
          ],
        },
      ],
    ]
  `);
});

test('should work to throw after stream is closed', async () => {
  const deferred = createDeferred<unknown>();
  const data = {
    0: Promise.resolve({
      deferred: deferred.promise,
    }),
  } as const;

  const onError = vi.fn<(...args: Parameters<ProducerOnError>) => void>();

  const ac = new AbortController();
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
    onError,
  });

  await using server = serverResourceForStream(stream);
  const res = await fetch(server.url, {
    signal: ac.signal,
  });

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: res.body!,
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController: new AbortController(),
  });

  const head0 = await head[0]; // consume the stream

  ac.abort();

  await expect(head0.deferred).rejects.toMatchInlineSnapshot(
    `[AbortError: This operation was aborted]`,
  );

  deferred.resolve({
    p: Promise.resolve({
      child: Promise.reject(new Error('throws')),
    }),
  });

  await vi.waitFor(() => {
    expect(onError).toHaveBeenCalledTimes(1);
  });

  expect(onError.mock.calls[0]![0]).toMatchInlineSnapshot(`
    Object {
      "error": [Error: throws],
      "path": Array [
        "0",
        "deferred",
        "p",
        "child",
      ],
    }
  `);
});

test('e2e, withPing', async () => {
  const deferred = createDeferred();
  const data = {
    0: Promise.resolve({
      slow: run(async () => {
        await deferred.promise;
        return 'after';
      }),
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
    pingMs: 1,
  });

  await using server = serverResourceForStream(stream);

  const res = await fetch(server.url);

  const [original, tee] = res.body!.tee();
  const text = tee.pipeThrough(new TextDecoderStream());

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: original,
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController: new AbortController(),
  });

  {
    expect(head[0]).toBeInstanceOf(Promise);

    let allData = '';
    for await (const chunk of text) {
      allData += chunk;
      if (allData.includes('    ')) break;
    }

    deferred.resolve();

    const value = await head[0];
    expect(value.slow).toBeInstanceOf(Promise);

    await expect(value.slow).resolves.toBe('after');
  }
});

// https://github.com/trpc/trpc/pull/6457
test('regression: encode/decode with superjson at top level', async () => {
  const abortController = new AbortController();
  const data = {
    0: Promise.resolve(new Date(1)),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
  });

  const [stream1, stream2] = stream.tee();

  const streamEnd = run(async () => {
    const reader = stream2.pipeThrough(new TextDecoderStream()).getReader();
    const aggregated: string[] = [];
    while (true) {
      const res = await reader.read();

      if (res.value) {
        aggregated.push(res.value);
      }
      if (res.done) {
        break;
      }
    }
    return aggregated;
  });

  const aggregated = await streamEnd;

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: stream1,
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController,
  });

  expect(aggregated).toMatchInlineSnapshot(`
    Array [
      "{"json":{"0":[[0],[null,0,0]]}}
    ",
      "{"json":[0,0,[["1970-01-01T00:00:00.001Z"]]],"meta":{"values":{"2.0.0":["Date"]},"v":1}}
    ",
    ]
  `);
  {
    expect(head[0]).toBeInstanceOf(Promise);

    const value = await head[0];
    expect(value).toBeInstanceOf(Date);

    expect(value.getTime()).toBe(1);
  }

  expect(abortController.signal.aborted).toBe(true);
});

// https://github.com/trpc/trpc/issues/7209
test('regression: buffered chunks preserved on normal stream completion', async () => {
  const abortController = new AbortController();
  const data = {
    0: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        // Yield multiple values quickly so they buffer in the ReadableStream
        for (let i = 0; i < 5; i++) {
          yield i;
        }
      },
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
  });

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: stream,
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController,
  });

  const iterable = await head[0];

  // Consume values with a slow reader so that the pipeTo pipeline completes
  // (including its close/abort callback) while chunks are still buffered.
  // Without the fix, the close handler calls controller.error() which discards
  // buffered chunks; with the fix it calls controller.close() preserving them.
  const values: number[] = [];
  for await (const item of iterable) {
    values.push(item);

    // Yield to the event loop so pipeTo can finish and fire close/abort
    await new Promise((r) => setTimeout(r, 10));
  }

  // All buffered chunks should be delivered on normal completion
  expect(values).toEqual([0, 1, 2, 3, 4]);
  expect(abortController.signal.aborted).toBe(true);
});

async function collectLines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of stream) {
    text += decoder.decode(chunk, { stream: true });
  }
  text += decoder.decode();
  return text.split('\n').filter((line) => line.length > 0);
}

test.each([false, true])(
  'reads an iterable after stream completion (truncated: %s)',
  async (truncated) => {
    const abortController = new AbortController();
    const data = {
      0: run(async function* () {
        yield 1;
        yield 2;
        return 'done';
      }),
    };
    const lines = await collectLines(jsonlStreamProducer({ data }));
    const [head] = await jsonlStreamConsumer<typeof data>({
      from: streamFromLines(truncated ? lines.slice(0, -1) : lines),
      abortController,
    });
    await vi.waitFor(() => expect(abortController.signal.aborted).toBe(true));

    const iterator = head[0][Symbol.asyncIterator]();
    await expect(iterator.next()).resolves.toEqual({ value: 1, done: false });
    await expect(iterator.next()).resolves.toEqual({ value: 2, done: false });
    if (truncated) {
      await expect(iterator.next()).rejects.toThrow(
        'Stream closed unexpectedly',
      );
    } else {
      await expect(iterator.next()).resolves.toEqual({
        value: 'done',
        done: true,
      });
    }
  },
);

test.each([
  { kind: 'promise', missing: false },
  { kind: 'promise', missing: true },
  { kind: 'iterable', missing: false },
  { kind: 'iterable', missing: true },
])(
  'reads a nested $kind after stream completion (missing: $missing)',
  async (opts) => {
    const abortController = new AbortController();
    const child =
      opts.kind === 'promise'
        ? Promise.resolve(42)
        : run(async function* () {
            yield 42;
            return 'done';
          });
    const data = {
      0: run(async function* () {
        yield { child };
      }),
    };
    const lines = await collectLines(jsonlStreamProducer({ data }));
    // A clean EOF after the parent yield leaves its nested child unresolved.
    expect(lines[1]).toMatch(/^\[0,1,/);
    const [head] = await jsonlStreamConsumer<typeof data>({
      from: streamFromLines(opts.missing ? lines.slice(0, 2) : lines),
      abortController,
    });
    await vi.waitFor(() => expect(abortController.signal.aborted).toBe(true));

    const iterator = head[0][Symbol.asyncIterator]();
    const result = await iterator.next();
    if (result.done) {
      throw new Error('Expected a parent value');
    }
    const nested = result.value.child;
    const read = 'then' in nested ? nested : nested.next();

    if (opts.missing) {
      const settled = vi.fn();
      void read.then(settled, settled);
      await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce());
      await expect(read).rejects.toThrow('Stream closed unexpectedly');
      await expect(iterator.next()).rejects.toThrow(
        'Stream closed unexpectedly',
      );
    } else {
      await expect(read).resolves.toEqual(
        opts.kind === 'promise' ? 42 : { value: 42, done: false },
      );
      if (!('then' in nested)) {
        await expect(nested.next()).resolves.toEqual({
          value: 'done',
          done: true,
        });
      }
      await expect(iterator.next()).resolves.toEqual({
        value: undefined,
        done: true,
      });
    }
  },
);

test.each([new Error('Response interrupted'), undefined])(
  'preserves the source error when iteration starts after a stream failure: %s',
  async (error) => {
    const onError = vi.fn();
    const body = new TransformStream<Uint8Array, Uint8Array>();
    const writer = body.writable.getWriter();
    const pendingHead = jsonlStreamConsumer<{ 0: AsyncIterable<number> }>({
      from: body.readable,
      abortController: new AbortController(),
      onError,
    });
    await writer.write(new TextEncoder().encode('{"0":[[0],[null,1,0]]}\n'));
    const [head] = await pendingHead;
    await writer.abort(error);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith({ error }));

    await expect(head[0][Symbol.asyncIterator]().next()).rejects.toBe(error);
  },
);

function streamFromLines(lines: string[]): ReadableStream<Uint8Array> {
  return readableStreamFrom(
    run(async function* () {
      yield new TextEncoder().encode(lines.map((line) => line + '\n').join(''));
    }),
  );
}

test('regression: iterable errors when stream ends cleanly mid-iteration', async () => {
  const data = {
    0: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        yield 1;
        yield 2;
        yield 3;
      },
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
  });

  // head + promise resolution + 3 yields + return
  const lines = await collectLines(stream);
  expect(lines).toHaveLength(6);

  // Simulate a proxy/gateway/deploy closing the response with a clean EOF
  // after the second yield, before the iterable's return chunk arrives.
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: streamFromLines(lines.slice(0, 4)),
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController: new AbortController(),
  });

  const iterable = await head[0];
  const received: number[] = [];
  const error: unknown = await run(async () => {
    for await (const item of iterable) {
      received.push(item);
    }
  }).then(
    () => {
      throw new Error('expected iteration to error');
    },
    (cause: unknown) => cause,
  );

  expect(received).toEqual([1, 2]);
  // Without the done-check this is `TypeError: value is not iterable` from
  // destructuring `undefined` after reading past the end of the stream.
  expect(error).not.toBeInstanceOf(TypeError);
  expect(error).toBeInstanceOf(Error);
  expect(error).toHaveProperty('message', 'Stream closed unexpectedly');
});

test('regression: promise rejects when stream ends cleanly before resolution', async () => {
  const data = {
    0: Promise.resolve({
      deferred: Promise.resolve(42),
    }),
  } as const;
  const stream = jsonlStreamProducer({
    data,
    serialize: (v) => SuperJSON.serialize(v),
  });

  // head + promise resolution + deferred resolution
  const lines = await collectLines(stream);
  expect(lines).toHaveLength(3);

  // Clean EOF before the deferred promise's chunk arrives.
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: streamFromLines(lines.slice(0, 2)),
    deserialize: (v) => SuperJSON.deserialize(v),
    abortController: new AbortController(),
  });

  const value = await head[0];
  const error: unknown = await value.deferred.then(
    () => {
      throw new Error('expected rejection');
    },
    (cause: unknown) => cause,
  );

  expect(error).not.toBeInstanceOf(TypeError);
  expect(error).toBeInstanceOf(Error);
  expect(error).toHaveProperty('message', 'Stream closed unexpectedly');
});

test('regression: rejected chunk that is never read does not cause an unhandled rejection', async () => {
  const unhandled: unknown[] = [];
  const onUnhandledRejection = (reason: unknown) => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', onUnhandledRejection);

  try {
    const [head] = await jsonlStreamConsumer<Record<string, Promise<unknown>>>({
      from: streamFromLines([
        JSON.stringify({
          0: [[0], [null, 0, 0]],
          1: [[0], [null, 0, 1]],
        }),
        JSON.stringify([0, 0, [[{ result: { data: 'ok' } }]]]),
        JSON.stringify([1, 1, { msg: 'nobody reads this' }]),
      ]),
      abortController: new AbortController(),
    });

    expect(await head[0]).toEqual({ result: { data: 'ok' } });

    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    process.off('unhandledRejection', onUnhandledRejection);
  }

  expect(unhandled).toEqual([]);
});

// https://github.com/trpc/trpc/issues/7209
test('regression: stream closing before head rejects headDeferred with descriptive error', async () => {
  const abortController = new AbortController();

  // Create a ReadableStream that closes immediately with no data
  const emptyStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close();
    },
  });

  const rejection = await jsonlStreamConsumer({
    from: emptyStream,
    abortController,
  }).catch((e) => e);

  // Without the fix, close calls closeOrAbort(undefined) which rejects with undefined.
  // With the fix, handleClose rejects with a descriptive Error.
  expect(rejection).toBeInstanceOf(Error);
  expect(rejection).toHaveProperty(
    'message',
    'Stream closed before head was received',
  );
});

test('regression: a value that cannot be serialized fails only its own promise or iterable', async () => {
  const onError = vi.fn<ProducerOnError>();
  let iterableEnded = false;
  const data = {
    0: Promise.resolve(1n),
    1: Promise.resolve({
      [Symbol.asyncIterator]: async function* () {
        try {
          yield 'a';
          yield 2n;
        } finally {
          iterableEnded = true;
        }
      },
    }),
    2: Promise.resolve('ok'),
  };
  const stream = jsonlStreamProducer({
    data,
    onError,
    formatError: ({ error }) => (error as Error).message,
  });

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: stream,
    abortController: new AbortController(),
  });

  await expect(head[0]).rejects.toMatchObject({
    data: expect.stringContaining('BigInt'),
  });
  const values: unknown[] = [];
  await expect(
    run(async () => {
      for await (const value of await head[1]) {
        values.push(value);
      }
    }),
  ).rejects.toMatchObject({ data: expect.stringContaining('BigInt') });
  expect(values).toEqual(['a']);
  expect(iterableEnded).toBe(true);
  await expect(head[2]).resolves.toBe('ok');
  expect(onError.mock.calls.map(([opts]) => opts.path)).toEqual([['0'], ['1']]);
});

test('regression: a value that cannot be serialized does not leave the promises and iterables inside it running', async () => {
  const onError = vi.fn<ProducerOnError>();
  const dropped = createDeferred<never>();
  let childStarted = false;
  const data = {
    0: Promise.resolve({
      child: {
        [Symbol.asyncIterator]: async function* () {
          childStarted = true;
          // never ends, so it would hold the response open
          await new Promise(() => {
            // noop
          });
          yield 'unreachable';
        },
      },
      dropped: dropped.promise,
      bad: 1n,
    }),
    1: Promise.resolve('ok'),
  };
  const [toConsumer, toEnd] = jsonlStreamProducer({
    data,
    onError,
    formatError: ({ error }) => (error as Error).message,
  }).tee();
  let streamEnded = false;
  void run(async () => {
    const reader = toEnd.getReader();
    while (!(await reader.read()).done) {
      // drain
    }
    streamEnded = true;
  });
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: toConsumer,
    abortController: new AbortController(),
  });

  await expect(head[0]).rejects.toMatchObject({
    data: expect.stringContaining('BigInt'),
  });
  await expect(head[1]).resolves.toBe('ok');
  await vi.waitFor(() => expect(streamEnded).toBe(true));
  expect(childStarted).toBe(false);

  // the dropped promise's rejection is reported, not left unhandled
  dropped.reject(new Error('dropped'));
  await vi.waitFor(() =>
    expect(onError.mock.calls.map(([opts]) => opts.path)).toEqual([
      ['0'],
      ['0', 'dropped'],
    ]),
  );
});

test('regression: an error from cleaning up an iterable fails only that iterable', async () => {
  const onError = vi.fn<ProducerOnError>();
  const sibling = createDeferred<string>();
  const cleanupError = new Error('cleanup failed');
  const data = {
    0: Promise.resolve({
      [Symbol.asyncIterator]: () => ({
        next: async () => ({ value: 1n, done: false }),
        return: async (): Promise<IteratorResult<never>> => {
          throw cleanupError;
        },
      }),
    }),
    1: sibling.promise,
  };
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: jsonlStreamProducer({
      data,
      onError,
      formatError: ({ error }) => (error as Error).message,
    }),
    abortController: new AbortController(),
  });

  await expect(
    run(async () => {
      for await (const _ of await head[0]) {
        // noop
      }
    }),
  ).rejects.toMatchObject({ data: expect.stringContaining('BigInt') });
  sibling.resolve('ok');
  await expect(head[1]).resolves.toBe('ok');
  await vi.waitFor(() =>
    expect(onError.mock.calls.map(([opts]) => opts.error)).toContain(
      cleanupError,
    ),
  );
});

test('regression: a promise inside a value that resolves after the stream is cancelled is still reported', async () => {
  const onError = vi.fn<ProducerOnError>();
  const first = createDeferred<string>();
  const second = createDeferred<{ child: Promise<never> }>();
  const child = createDeferred<never>();
  const reader = jsonlStreamProducer({
    data: { 0: first.promise, 1: second.promise },
    onError,
  }).getReader();
  await reader.read();

  const cancelled = reader.cancel();
  // the cancel lands once `0` yields, and the merge stops
  first.resolve('ok');
  await new Promise((resolve) => setTimeout(resolve));
  // `1` was still awaiting, so it finishes its line after the merge stopped
  second.resolve({ child: child.promise });
  await cancelled;

  child.reject(new Error('child'));
  await vi.waitFor(() =>
    expect(onError.mock.calls.map(([opts]) => opts.path)).toEqual([
      ['1', 'child'],
    ]),
  );
});

test('calls onSettled once every streamed part under a head key has closed', async () => {
  const late = createDeferred<number>();
  const end = createDeferred();
  const data = {
    0: Promise.resolve({ deferred: late.promise }),
    1: Promise.resolve({
      iterable: (async function* () {
        yield 1;
        await end.promise;
      })(),
    }),
    2: 'plain',
  };
  const settled: string[] = [];
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: jsonlStreamProducer({ data }),
    abortController: new AbortController(),
    onSettled: (opts) => settled.push(opts.key),
  });
  expect(head[2]).toBe('plain');
  const [zero, one] = await Promise.all([head[0], head[1]]);
  expect(settled).toEqual(['2']);

  late.resolve(42);
  expect(await zero.deferred).toBe(42);
  await vi.waitFor(() => expect(settled).toEqual(['2', '0']));

  for await (const item of one.iterable) {
    expect(item).toBe(1);
    break;
  }
  await vi.waitFor(() => expect(settled).toEqual(['2', '0', '1']));
  end.resolve();
});

/** The consumer's `Map` of stream controllers, told by the values it holds */
function isControllerMap(map: unknown) {
  if (!(map instanceof Map)) {
    return false;
  }
  const first = [...map.values()][0] as { enqueue?: unknown } | undefined;
  return typeof first?.enqueue === 'function';
}

test('closing many controllers does not rescan the controller map', async () => {
  const count = 50;
  const data = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [i, Promise.resolve(i)]),
  );
  const lines = await collectLines(jsonlStreamProducer({ data }));

  using valuesSpy = vi.spyOn(Map.prototype, 'values');
  const abortController = new AbortController();
  await jsonlStreamConsumer({
    from: streamFromLines(lines),
    abortController,
  });
  await vi.waitFor(() => expect(abortController.signal.aborted).toBe(true));
  // copied, as `isControllerMap()` calls `values()` and adds to the contexts
  const maps = [...valuesSpy.mock.contexts];

  // `closeAll()` walks the map once, `isEmpty()` used to walk it again per close
  const scans = maps.filter(isControllerMap).length;
  expect(scans).toBeLessThanOrEqual(1);
});

function streamFromLinesInChunks(
  lines: string[],
  chunkSize: number,
): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(
    lines.map((line) => line + '\n').join(''),
  );
  return readableStreamFrom(
    run(async function* () {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        yield bytes.slice(i, i + chunkSize);
      }
    }),
  );
}

test('decodes lines split across many small chunks', async () => {
  const data = {
    0: Promise.resolve({ text: 'ä€😀'.repeat(200) }),
    1: Promise.resolve([1, 2, 3]),
  };
  const lines = await collectLines(jsonlStreamProducer({ data }));

  const [head] = await jsonlStreamConsumer<typeof data>({
    from: streamFromLinesInChunks(lines, 7),
    abortController: new AbortController(),
  });

  expect(await head[0]).toEqual({ text: 'ä€😀'.repeat(200) });
  expect(await head[1]).toEqual([1, 2, 3]);
});

test('a line spread over many chunks is not rescanned for every chunk', async () => {
  const text = 'x'.repeat(200_000);
  const data = { 0: Promise.resolve(text) };
  const lines = await collectLines(jsonlStreamProducer({ data }));
  const totalLength = lines.join('\n').length;

  using splitSpy = vi.spyOn(String.prototype, 'split');
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: streamFromLinesInChunks(lines, 1_000),
    abortController: new AbortController(),
  });
  expect(await head[0]).toBe(text);

  // the accumulator used to split the whole buffered line again on every
  // chunk, which is quadratic in the length of a line
  const scanned = splitSpy.mock.contexts
    .map((context) => String(context))
    .filter((str) => str.includes('xxxx'))
    .reduce((sum, str) => sum + str.length, 0);
  expect(scanned).toBeLessThanOrEqual(totalLength * 2);
});

test('calls onReceived instead of aborting when every chunk was fully read', async () => {
  const abortController = new AbortController();
  const onReceived = vi.fn();
  const data = {
    0: Promise.resolve(1),
    1: run(async function* () {
      yield 2;
      yield 3;
    }),
  };
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: jsonlStreamProducer({ data }),
    abortController,
    onReceived,
  });

  expect(await head[0]).toBe(1);
  const items: number[] = [];
  for await (const item of head[1]) {
    items.push(item);
  }
  expect(items).toEqual([2, 3]);

  await vi.waitFor(() => expect(onReceived).toHaveBeenCalledOnce());
  expect(abortController.signal.aborted).toBe(false);
});

test('aborts when an iterable is stopped early even if onReceived is set', async () => {
  const abortController = new AbortController();
  const onReceived = vi.fn();
  const data = {
    0: run(async function* () {
      yield 1;
      yield 2;
      yield 3;
    }),
  };
  const [head] = await jsonlStreamConsumer<typeof data>({
    from: jsonlStreamProducer({ data }),
    abortController,
    onReceived,
  });

  for await (const item of head[0]) {
    expect(item).toBe(1);
    break;
  }

  await vi.waitFor(() => expect(abortController.signal.aborted).toBe(true));
  expect(onReceived).not.toHaveBeenCalled();
});
