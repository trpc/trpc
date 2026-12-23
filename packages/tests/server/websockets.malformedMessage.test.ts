// @vitest-environment node
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import type { AnyRouter } from '@trpc/server';
import { initTRPC } from '@trpc/server';
import type { WSSHandlerOptions } from '@trpc/server/adapters/ws';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';
import WebSocket from 'ws';

type OnError = NonNullable<WSSHandlerOptions<AnyRouter>['onError']>;

function serverResource() {
  const t = initTRPC.create();
  const onError = vi.fn<OnError>();
  const server = testServerAndClientResource(
    t.router({ greeting: t.procedure.query(() => 'hello') }),
    { wssServer: { onError } },
  );
  server.wss.on('connection', (client) => {
    // binary frames then arrive as something other than a `Buffer`
    client.binaryType = 'arraybuffer';
  });
  return Object.assign(server, { onError });
}

/** A plain `ws` client, for frames that `wsLink` never sends. */
async function rawSocketResource(url: string) {
  const ws = new WebSocket(url);
  const responses: unknown[] = [];
  ws.on('message', (data) => {
    assert(Buffer.isBuffer(data));
    responses.push(JSON.parse(data.toString('utf8')));
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return makeResource({ ws, responses }, () => ws.terminate());
}

test.each([
  { name: 'invalid JSON', frame: 'not json', code: 'PARSE_ERROR' },
  {
    name: 'an unknown method',
    frame: JSON.stringify({ id: 1, method: 'other', params: {} }),
    code: 'PARSE_ERROR',
  },
  {
    name: 'an unexpected frame format',
    frame: new Uint8Array([1, 2, 3]),
    code: 'UNPROCESSABLE_CONTENT',
  },
])('a message with $name is reported to onError', async ({ frame, code }) => {
  await using ctx = serverResource();
  using socket = await rawSocketResource(ctx.wssUrl);

  socket.ws.send(frame);

  await vi.waitFor(() => {
    expect(socket.responses).toMatchObject([
      { id: null, error: { data: { code } } },
    ]);
  });
  expect(ctx.onError).toHaveBeenCalledOnce();
  expect(ctx.onError.mock.calls[0]![0]).toMatchObject({
    error: { code },
    type: 'unknown',
    path: undefined,
    input: undefined,
  });
});
