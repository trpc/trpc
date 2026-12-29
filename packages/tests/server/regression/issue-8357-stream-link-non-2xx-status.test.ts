import { Readable } from 'node:stream';
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { waitError } from '@trpc/server/__tests__/waitError';
import { httpBatchStreamLink, TRPCClientError } from '@trpc/client';
import { initTRPC, TRPCError } from '@trpc/server';
import { createDeferred } from '@trpc/server/unstable-core-do-not-import';
import superjson from 'superjson';

describe.each([
  { name: 'no transformer', transformer: undefined },
  { name: 'superjson', transformer: superjson },
])('httpBatchStreamLink with non-2xx responseMeta ($name)', (scenario) => {
  const t = initTRPC.create({
    transformer: scenario.transformer,
  });

  test.each(['httpBatchLink', 'httpBatchStreamLink'] as const)(
    '%s reads body when responseMeta sets status 401',
    async (clientLink) => {
      const router = t.router({
        greeting: t.procedure.query(() => 'hello'),
        denied: t.procedure.query(() => {
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'not signed in',
          });
        }),
      });

      await using ctx = testServerAndClientResource(router, {
        server: {
          responseMeta: () => ({ status: 401 }),
        },
        clientLink,
      });

      const [greeting, denied] = await Promise.allSettled([
        ctx.client.greeting.query(),
        ctx.client.denied.query(),
      ]);

      expect(greeting).toEqual({ status: 'fulfilled', value: 'hello' });
      expect(denied.status).toBe('rejected');
      const err = (denied as PromiseRejectedResult).reason as TRPCClientError<
        typeof router
      >;
      expect(err).toBeInstanceOf(TRPCClientError);
      expect(err.message).toBe('not signed in');
      expect(err.data?.code).toBe('UNAUTHORIZED');
    },
  );

  test('streams async iterable incrementally when responseMeta sets status 401', async () => {
    const gate = createDeferred<void>();

    const router = t.router({
      items: t.procedure.query(async function* () {
        yield 'first';
        await gate.promise;
        yield 'second';
      }),
    });

    await using ctx = testServerAndClientResource(router, {
      server: {
        responseMeta: () => ({ status: 401 }),
      },
      clientLink: 'httpBatchStreamLink',
    });

    const iterable = await ctx.client.items.query();
    const iterator = iterable[Symbol.asyncIterator]();

    const first = await iterator.next();
    expect(first).toEqual({ done: false, value: 'first' });

    gate.resolve();

    const second = await iterator.next();
    expect(second).toEqual({ done: false, value: 'second' });

    const done = await iterator.next();
    expect(done).toEqual({ done: true, value: undefined });
  });

  test('still propagates plain JSON errors when batching is disabled', async () => {
    const router = t.router({
      greeting: t.procedure.query(() => 'hello'),
    });

    await using ctx = testServerAndClientResource(router, {
      server: {
        allowBatching: false,
      },
      clientLink: 'httpBatchStreamLink',
    });

    const err = await waitError(
      Promise.all([ctx.client.greeting.query(), ctx.client.greeting.query()]),
      TRPCClientError<typeof router>,
    );

    expect(err.data?.code).toBe('BAD_REQUEST');
    expect(err.message).toBe('Batching is not enabled on the server');
  });

  test('still parses pretty-printed multi-line plain JSON errors', async () => {
    const router = t.router({
      greeting: t.procedure.query(() => 'hello'),
    });

    await using ctx = testServerAndClientResource(router, {
      server: {
        middleware: (_req, res) => {
          res.statusCode = 401;
          res.setHeader('content-type', 'application/json');
          const shape = {
            message: 'Gateway denied',
            code: -32001,
            data: { code: 'UNAUTHORIZED', httpStatus: 401 },
          };
          const payload = {
            error: scenario.transformer
              ? scenario.transformer.serialize(shape)
              : shape,
          };
          res.end(JSON.stringify(payload, null, 2));
        },
      },
      clientLink: 'httpBatchStreamLink',
    });

    const err = await waitError(
      ctx.client.greeting.query(),
      TRPCClientError<typeof router>,
    );

    expect(err.message).toBe('Gateway denied');
    expect(err.data?.code).toBe('UNAUTHORIZED');
  });
});

test('streams non-2xx JSONL responses with a Node-readable stream body', async () => {
  const t = initTRPC.create();
  const router = t.router({
    greeting: t.procedure.query(() => 'hello'),
  });

  await using ctx = testServerAndClientResource(router, {
    server: {
      responseMeta: () => ({ status: 401 }),
    },
    client: (opts) => ({
      links: [
        httpBatchStreamLink({
          url: opts.httpUrl,
          fetch: async (url, init) => {
            const res = await fetch(url, init);
            const nodeBody = res.body
              ? Readable.fromWeb(res.body as never)
              : null;
            return {
              ok: res.ok,
              body: nodeBody,
              json: () => res.json(),
            };
          },
        }),
      ],
    }),
  });

  await expect(ctx.client.greeting.query()).resolves.toBe('hello');
});

test('settles when a non-2xx Node-readable body closes before end or is already errored', async () => {
  const t = initTRPC.create();
  const router = t.router({
    greeting: t.procedure.query(() => 'hello'),
  });

  // Case 1: destroyed without error (emits 'close' without 'end')
  {
    await using ctx = testServerAndClientResource(router, {
      client: (opts) => ({
        links: [
          httpBatchStreamLink({
            url: opts.httpUrl,
            fetch: async () => {
              const nodeBody = new Readable({
                read() {
                  return undefined;
                },
              });
              queueMicrotask(() => {
                nodeBody.destroy();
              });
              return {
                ok: false,
                body: nodeBody,
                json: async () => ({}),
              };
            },
          }),
        ],
      }),
    });

    const err = await waitError(
      ctx.client.greeting.query(),
      TRPCClientError<typeof router>,
    );
    expect(err.message).toContain('Stream closed before end');
  }

  // Case 2: destroyed with error right before returning response (deferred 'error' still pending)
  {
    const preError = new Error('pre-existing stream failure');

    await using ctx = testServerAndClientResource(router, {
      client: (opts) => ({
        links: [
          httpBatchStreamLink({
            url: opts.httpUrl,
            fetch: async () => {
              const erroredBody = new Readable({
                read() {
                  return undefined;
                },
              });
              // Do NOT attach a test-side 'error' listener: the adapter must
              // attach its guarded listener before returning on body.errored.
              erroredBody.destroy(preError);
              return {
                ok: false,
                body: erroredBody,
                json: async () => ({}),
              };
            },
          }),
        ],
      }),
    });

    const err = await waitError(
      ctx.client.greeting.query(),
      TRPCClientError<typeof router>,
    );
    expect(err.message).toContain('pre-existing stream failure');
  }

  // Case 3: _destroy emits an error after 'end' during automatic cleanup
  {
    await using ctx = testServerAndClientResource(router, {
      server: {
        responseMeta: () => ({ status: 401 }),
      },
      client: (opts) => ({
        links: [
          httpBatchStreamLink({
            url: opts.httpUrl,
            fetch: async (url, init) => {
              const res = await fetch(url, init);
              const payload = await res.text();
              let pushed = false;
              const nodeBody = new Readable({
                read() {
                  if (!pushed) {
                    pushed = true;
                    this.push(payload);
                    this.push(null);
                  }
                },
                destroy(_err, cb) {
                  queueMicrotask(() => {
                    cb(new Error('cleanup failure'));
                  });
                },
              });
              return {
                ok: res.ok,
                body: nodeBody,
                json: async () => ({}),
              };
            },
          }),
        ],
      }),
    });

    await expect(ctx.client.greeting.query()).resolves.toBe('hello');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
});
