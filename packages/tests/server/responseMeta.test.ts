import type { IncomingMessage, ServerResponse } from 'http';
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { initTRPC } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import fetch from 'node-fetch';

test('set custom headers in beforeEnd', async () => {
  const onError = vi.fn();

  interface Context {
    req: IncomingMessage;
    res: ServerResponse<IncomingMessage>;
  }
  const t = initTRPC.context<Context>().create();

  const appRouter = t.router({
    ['public.q']: t.procedure.query(({}) => {
      return 'public endpoint';
    }),
    nonCachedEndpoint: t.procedure.query(({}) => {
      return 'not cached endpoint';
    }),
  });

  await using ctx = testServerAndClientResource(appRouter, {
    server: {
      onError,
      responseMeta({ ctx, paths, type, errors }) {
        // assuming you have all your public routes with the keyword `public` in them
        const allPublic = paths?.every((path) => path.includes('public'));
        // checking that no procedures errored
        const allOk = errors.length === 0;
        // checking we're doing a query request
        const isQuery = type === 'query';

        if (ctx?.res && allPublic && allOk && isQuery) {
          // cache request for 1 day + revalidate once every second
          const ONE_DAY_IN_SECONDS = 60 * 60 * 24;
          return {
            headers: new Headers([
              [
                'cache-control',
                `s-maxage=1, stale-while-revalidate=${ONE_DAY_IN_SECONDS}`,
              ],
            ]),
          };
        }
        return {};
      },
    },
  });
  {
    const res = await fetch(`${ctx.httpUrl}/public.q`);

    expect(await res.json()).toMatchInlineSnapshot(`
Object {
  "result": Object {
    "data": "public endpoint",
  },
}
`);

    expect(res.headers.get('cache-control')).toMatchInlineSnapshot(
      `"s-maxage=1, stale-while-revalidate=86400"`,
    );
  }
  {
    const res = await fetch(`${ctx.httpUrl}/nonCachedEndpoint`);

    expect(await res.json()).toMatchInlineSnapshot(`
Object {
  "result": Object {
    "data": "not cached endpoint",
  },
}
`);

    expect(res.headers.get('cache-control')).toBeNull();
  }
});

test('cookie headers', async () => {
  const onError = vi.fn();

  interface Context {
    req: IncomingMessage;
    res: ServerResponse<IncomingMessage>;
  }
  const t = initTRPC.context<Context>().create();

  const appRouter = t.router({
    cookieEndpoint: t.procedure.query(() => {
      return 'cookie endpoint';
    }),
  });

  await using ctx = testServerAndClientResource(appRouter, {
    server: {
      onError,
      responseMeta() {
        return {
          headers: new Headers([
            ['Set-Cookie', 'a=b'],
            ['Set-Cookie', 'b=c'],
          ]),
        };
      },
    },
  });

  {
    const res = await fetch(`${ctx.httpUrl}/cookieEndpoint`);

    expect(res.headers.get('set-cookie')).toMatchInlineSnapshot(`
"a=b, b=c"
`);

    expect(await res.json()).toMatchInlineSnapshot(`
Object {
  "result": Object {
    "data": "cookie endpoint",
  },
}
`);
  }
});

test('content-type replaces the default', async () => {
  const t = initTRPC.create();

  const appRouter = t.router({
    q: t.procedure.query(() => 'q'),
    m: t.procedure.mutation(() => 'm'),
  });

  await using ctx = testServerAndClientResource(appRouter, {
    server: {
      responseMeta() {
        return {
          headers: new Headers([
            ['content-type', 'application/json; charset=utf-8'],
          ]),
        };
      },
    },
  });

  const ok = await fetch(`${ctx.httpUrl}/q`);
  expect(ok.status).toBe(200);
  expect(ok.headers.get('content-type')).toBe(
    'application/json; charset=utf-8',
  );

  // rejected before the call runs
  const unsupported = await fetch(`${ctx.httpUrl}/m`, {
    method: 'POST',
    headers: {
      'content-type': 'text/plain',
    },
    body: '{}',
  });
  expect(unsupported.status).toBe(415);
  expect(unsupported.headers.get('content-type')).toBe(
    'application/json; charset=utf-8',
  );
});

describe('deprecated headers object', () => {
  test('set custom headers in beforeEnd', async () => {
    const onError = vi.fn();

    interface Context {
      req: IncomingMessage;
      res: ServerResponse<IncomingMessage>;
    }
    const t = initTRPC.context<Context>().create();

    const appRouter = t.router({
      ['public.q']: t.procedure.query(({}) => {
        return 'public endpoint';
      }),
      nonCachedEndpoint: t.procedure.query(({}) => {
        return 'not cached endpoint';
      }),
    });

    await using ctx = testServerAndClientResource(appRouter, {
      server: {
        onError,
        responseMeta({ ctx, paths, type, errors }) {
          // assuming you have all your public routes with the keyword `public` in them
          const allPublic = paths?.every((path) => path.includes('public'));
          // checking that no procedures errored
          const allOk = errors.length === 0;
          // checking we're doing a query request
          const isQuery = type === 'query';

          if (ctx?.res && allPublic && allOk && isQuery) {
            // cache request for 1 day + revalidate once every second
            const ONE_DAY_IN_SECONDS = 60 * 60 * 24;
            return {
              headers: {
                'cache-control': `s-maxage=1, stale-while-revalidate=${ONE_DAY_IN_SECONDS}`,
              },
            };
          }
          return {};
        },
      },
    });
    {
      const res = await fetch(`${ctx.httpUrl}/public.q`);

      expect(await res.json()).toMatchInlineSnapshot(`
Object {
  "result": Object {
    "data": "public endpoint",
  },
}
`);

      expect(res.headers.get('cache-control')).toMatchInlineSnapshot(
        `"s-maxage=1, stale-while-revalidate=86400"`,
      );
    }
    {
      const res = await fetch(`${ctx.httpUrl}/nonCachedEndpoint`);

      expect(await res.json()).toMatchInlineSnapshot(`
Object {
  "result": Object {
    "data": "not cached endpoint",
  },
}
`);

      expect(res.headers.get('cache-control')).toBeNull();
    }
  });

  test('cookie headers', async () => {
    const onError = vi.fn();

    interface Context {
      req: IncomingMessage;
      res: ServerResponse<IncomingMessage>;
    }
    const t = initTRPC.context<Context>().create();

    const appRouter = t.router({
      cookieEndpoint: t.procedure.query(() => {
        return 'cookie endpoint';
      }),
    });

    await using ctx = testServerAndClientResource(appRouter, {
      server: {
        onError,
        responseMeta() {
          return {
            headers: {
              'Set-Cookie': ['a=b', 'b=c'],
            },
          };
        },
      },
    });

    {
      const res = await fetch(`${ctx.httpUrl}/cookieEndpoint`);

      expect(res.headers.get('set-cookie')).toMatchInlineSnapshot(`
"a=b, b=c"
`);

      expect(await res.json()).toMatchInlineSnapshot(`
Object {
  "result": Object {
    "data": "cookie endpoint",
  },
}
`);
    }
  });

  test('content-type array replaces the default', async () => {
    const t = initTRPC.create();

    const appRouter = t.router({
      q: t.procedure.query(() => 'q'),
    });

    await using ctx = testServerAndClientResource(appRouter, {
      server: {
        responseMeta() {
          return {
            headers: {
              'content-type': ['application/json; charset=utf-8'],
            },
          };
        },
      },
    });

    const res = await fetch(`${ctx.httpUrl}/q`);
    expect(res.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
  });
});

describe('an error after the response is built drops its headers', () => {
  const t = initTRPC.create();
  const router = t.router({
    // without a transformer, `JSON.stringify` throws on a bigint
    big: t.procedure.query(() => 1n),
    ok: t.procedure.query(() => 'ok'),
  });
  const cacheWhenOk = (opts: { errors: unknown[] }) =>
    opts.errors.length === 0
      ? { headers: new Headers([['cache-control', 's-maxage=1']]) }
      : {};

  test('node adapter', async () => {
    await using ctx = testServerAndClientResource(router, {
      server: { responseMeta: cacheWhenOk },
    });

    const single = await fetch(`${ctx.httpUrl}/big`);
    expect(single.status).toBe(500);
    expect(single.headers.get('cache-control')).toBeNull();

    const batch = await fetch(`${ctx.httpUrl}/big,ok?batch=1&input={}`);
    expect(batch.status).toBe(500);
    expect(batch.headers.get('cache-control')).toBeNull();
  });

  test('fetch adapter', async () => {
    const res = await fetchRequestHandler({
      endpoint: '',
      router,
      req: new Request('http://localhost/big'),
      responseMeta: cacheWhenOk,
    });
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBeNull();
  });
});
