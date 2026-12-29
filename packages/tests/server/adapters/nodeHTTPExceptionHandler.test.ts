// @vitest-environment node
import http from 'node:http';
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { waitError } from '@trpc/server/__tests__/waitError';
import { TRPCClientError } from '@trpc/client';
import { initTRPC, TRPCError } from '@trpc/server';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';

/** Collects what would otherwise crash the process */
function uncaughtErrors() {
  const errors: unknown[] = [];
  const onError = (error: unknown) => {
    errors.push(error);
  };
  process.on('uncaughtException', onError);
  process.on('unhandledRejection', onError);
  return makeResource({ errors }, () => {
    process.off('uncaughtException', onError);
    process.off('unhandledRejection', onError);
  });
}

test('a streamed body that fails after its headers were sent is not written again', async () => {
  using uncaught = uncaughtErrors();
  const t = initTRPC.create();
  const router = t.router({
    // `JSON.stringify` throws on a bigint
    big: t.procedure.query(() => 1n as unknown as number),
  });
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpBatchStreamLink',
  });

  await waitError(ctx.client.big.query(), TRPCClientError);
  await vi.waitFor(() => expect(ctx.onErrorSpy).toHaveBeenCalledTimes(1));
  await new Promise((resolve) => setImmediate(resolve));

  expect(uncaught.errors).toEqual([]);
});

test('a streamed body that fails after its headers were sent does not serialize the error', async () => {
  using uncaught = uncaughtErrors();
  const t = initTRPC.create({
    errorFormatter: ({ shape }) => ({
      ...shape,
      data: { ...shape.data, extra: 1n },
    }),
  });
  const router = t.router({
    // `JSON.stringify` throws on a bigint
    big: t.procedure.query(() => 1n as unknown as number),
  });
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpBatchStreamLink',
  });

  await waitError(ctx.client.big.query(), TRPCClientError);
  await vi.waitFor(() => expect(ctx.onErrorSpy).toHaveBeenCalled());
  await new Promise((resolve) => setImmediate(resolve));

  expect(uncaught.errors).toEqual([]);
});

test('a throwing errorFormatter gets an error response', async () => {
  using uncaught = uncaughtErrors();
  const t = initTRPC.create({
    errorFormatter: () => {
      throw new Error('Formatter failed');
    },
  });
  const router = t.router({
    fails: t.procedure.query(() => {
      throw new TRPCError({ code: 'CONFLICT' });
    }),
  });
  await using ctx = testServerAndClientResource(router, {
    clientLink: 'httpLink',
  });

  const error = await waitError(
    ctx.client.fails.query(undefined, { signal: AbortSignal.timeout(1000) }),
    TRPCClientError,
  );

  expect(error.message).toBe('Internal server error');
  expect(error.data).toEqual({
    code: 'INTERNAL_SERVER_ERROR',
    httpStatus: 500,
  });
  expect(uncaught.errors).toEqual([]);
});

/** A raw request, so the test can send a `Host` header that `fetch` won't */
function rawGet(url: string, headers: http.OutgoingHttpHeaders) {
  return new Promise<{
    status: number | undefined;
    headers: http.IncomingHttpHeaders;
    body: string;
  }>((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, body }),
      );
    });
    req.setTimeout(1000, () => req.destroy(new Error('No response')));
    req.on('error', reject);
  });
}

test('an errorFormatter that leaves out data.httpStatus gets an error response', async () => {
  using uncaught = uncaughtErrors();
  const t = initTRPC.create({
    errorFormatter: ({ shape }) => ({ ...shape, data: {} }),
  });
  const router = t.router({
    hello: t.procedure.query(() => 'world'),
  });
  await using ctx = testServerAndClientResource(router);

  // an invalid `Host` makes the request fail before `resolveResponse`
  const res = await rawGet(`${ctx.httpUrl}/hello`, { host: 'bad host' });

  expect(res.status).toBe(400);
  expect(res.headers['content-type']).toBe('application/json');
  expect(JSON.parse(res.body)).toMatchObject({
    error: { message: expect.any(String), data: {} },
  });
  expect(uncaught.errors).toEqual([]);
});
