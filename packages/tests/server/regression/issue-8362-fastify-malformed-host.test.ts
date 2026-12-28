// @vitest-environment node
import http from 'node:http';
import { initTRPC, type AnyRouter } from '@trpc/server';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import {
  makeAsyncResource,
  TRPC_ERROR_CODES_BY_KEY,
} from '@trpc/server/unstable-core-do-not-import';
import fastify from 'fastify';

const t = initTRPC.create();

const router = t.router({
  ping: t.procedure.query(() => 'pong'),
});

async function startServer(onError = vi.fn(), trpcRouter: AnyRouter = router) {
  const instance = fastify();
  instance.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: { router: trpcRouter, onError },
  });
  const url = await instance.listen({ port: 0 });

  return makeAsyncResource({ url, onError }, () => instance.close());
}

/** A raw request, so the test can send a `Host` header that `fetch` won't */
function rawGet(url: string, headers: http.OutgoingHttpHeaders) {
  return new Promise<{ status: number | undefined; body: string }>(
    (resolve, reject) => {
      const req = http.get(url, { headers }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      req.setTimeout(1000, () => req.destroy(new Error('No response')));
      req.on('error', reject);
    },
  );
}

// Regression check: without the fix, Fastify answers a malformed `Host`
// header with its own 500 and `onError` never runs
test('a malformed Host header gets a 400 and calls onError', async () => {
  await using $ = await startServer();

  const res = await rawGet(`${$.url}/trpc/ping`, { host: '[]' });

  expect(res.status).toBe(400);
  expect(JSON.parse(res.body)).toMatchObject({
    error: {
      message: 'Invalid URL',
      data: { code: 'BAD_REQUEST', httpStatus: 400 },
    },
  });
  await vi.waitFor(() => expect($.onError).toHaveBeenCalledTimes(1));
  expect($.onError.mock.calls[0]![0]).toMatchObject({
    error: { code: 'BAD_REQUEST', message: 'Invalid URL' },
    type: 'unknown',
  });
});

test('a throwing onError still gets the 400 response', async () => {
  const onError = vi.fn(() => {
    throw new Error('onError failed');
  });
  await using $ = await startServer(onError);

  const res = await rawGet(`${$.url}/trpc/ping`, { host: '[]' });

  expect(res.status).toBe(400);
  expect(JSON.parse(res.body)).toMatchObject({
    error: {
      message: 'Invalid URL',
      data: { code: 'BAD_REQUEST', httpStatus: 400 },
    },
  });
  expect(onError).toHaveBeenCalledTimes(1);
});

test('an errorFormatter that adds a BigInt still gets a 400 response', async () => {
  const tBig = initTRPC.create({
    errorFormatter: ({ shape }) => ({
      ...shape,
      data: { ...shape.data, extra: 1n },
    }),
  });
  const bigRouter = tBig.router({
    ping: tBig.procedure.query(() => 'pong'),
  });
  await using $ = await startServer(vi.fn(), bigRouter);

  const res = await rawGet(`${$.url}/trpc/ping`, { host: '[]' });

  expect(res.status).toBe(400);
  expect(JSON.parse(res.body)).toMatchObject({
    error: {
      code: TRPC_ERROR_CODES_BY_KEY.BAD_REQUEST,
      message: 'Internal server error',
      data: { code: 'BAD_REQUEST', httpStatus: 400 },
    },
  });
});
