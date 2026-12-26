import { initTRPC } from '@trpc/server';
import superjson from 'superjson';
import { createHeyApiClient } from '../harness/heyApiClient';

const t = initTRPC.create();
const router = t.router({
  events: t.procedure.subscription(async function* (): AsyncGenerator<unknown> {
    yield 1;
  }),
  plain: t.procedure.query(() => 'plain'),
});

type Chunk = string | Uint8Array;

function eventStream(chunks: Chunk[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(
            typeof chunk === 'string' ? encoder.encode(chunk) : chunk,
          );
        }
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

async function readEvents(
  chunks: Chunk[],
  opts: { transformer?: typeof superjson } = {},
) {
  await using client = await createHeyApiClient({
    router,
    transformer: opts.transformer,
    fetch: async () => eventStream(chunks),
  });
  const errors: unknown[] = [];
  const names: string[] = [];
  const { stream } = await client.sdk.events({
    onSseError: (error) => errors.push(error),
    onSseEvent: (event) => names.push(event.event ?? 'message'),
    sseMaxRetryAttempts: 1,
  });
  const values: unknown[] = [];
  for await (const value of stream) {
    values.push(value);
  }
  return { values, errors, names };
}

describe('subscription event stream', () => {
  it('reads an event that is split across chunks', async () => {
    const bytes = new TextEncoder().encode('data: "caf\u00e9 \u{1f600}"\n\n');

    const { values } = await readEvents([
      'da',
      'ta: {"n":',
      '1}\n',
      '\ndata: 2\n\n',
      bytes.slice(0, 11),
      bytes.slice(11, 15),
      bytes.slice(15),
    ]);

    expect(values).toEqual([{ n: 1 }, 2, 'caf\u00e9 \u{1f600}']);
  });

  it('reads CRLF and CR line endings', async () => {
    const { values, names } = await readEvents([
      'data: 1\r\n\r\ndata: 2\r',
      '\n\r\nevent: ping\rdata:\r\rdata: 3\r\r',
    ]);

    expect(values).toEqual([1, 2, 3]);
    expect(names).toEqual(['message', 'message', 'ping', 'message']);
  });

  it('joins the data lines of one event', async () => {
    const { values } = await readEvents([
      'data: {\ndata:   "text": "a"\ndata: }\n\n',
    ]);

    expect(values).toEqual([{ text: 'a' }]);
  });

  it('skips comments and fields it does not know', async () => {
    const { values, names } = await readEvents([
      ': keep-alive\n\n: note\ndata: 1\nextra: x\n\n',
    ]);

    expect(values).toEqual([1]);
    expect(names).toEqual(['message']);
  });

  it('drops an event that the stream cuts off', async () => {
    const { values, errors } = await readEvents(['data: 1\n\ndata: 2\n']);

    expect(values).toEqual([1]);
    expect(errors).toEqual([]);
  });

  it('yields the values that arrive in the same chunk as an error', async () => {
    const { values, errors } = await readEvents([
      'data: 1\n\ndata: 2\n\nevent: serialized-error\ndata: {"message":"boom","code":-32603,"data":{"code":"INTERNAL_SERVER_ERROR"}}\n\ndata: 3\n\n',
    ]);

    expect(values).toEqual([1, 2]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      message: 'boom',
      cause: {
        error: { code: -32603, data: { code: 'INTERNAL_SERVER_ERROR' } },
      },
    });
  });

  it('deserializes each value with the transformer', async () => {
    const { values } = await readEvents(
      [
        `data: ${JSON.stringify(superjson.serialize(new Date(0)))}\n\n`,
        `data: ${JSON.stringify(superjson.serialize(undefined))}\n\ndata:\n\n`,
      ],
      { transformer: superjson },
    );

    expect(values).toStrictEqual([new Date(0), undefined, undefined]);
  });

  it('leaves a response that is not an event stream alone', async () => {
    const response = Response.json({ result: { data: 'plain' } });
    await using client = await createHeyApiClient({
      router,
      fetch: async () => response,
    });

    const result = await client.sdk.plain();

    expect(result.response).toBe(response);
    expect(result.data).toEqual({ result: { data: 'plain' } });
  });
});
