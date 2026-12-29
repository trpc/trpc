// @vitest-environment node
import { initTRPC } from '../initTRPC';
import { octetInputParser } from './contentTypeParsers';
import { resolveResponse } from './resolveResponse';

const t = initTRPC.create();
const router = t.router({
  save: t.procedure.mutation(() => 'saved'),
});

test('an unsupported content-type error message quotes the whole header', async () => {
  const res = await resolveResponse({
    router,
    req: new Request('http://localhost/save', {
      method: 'POST',
      body: 'a=1',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }),
    path: 'save',
    createContext: async () => ({}),
    error: null,
  });

  expect(res.status).toBe(415);
  const json = (await res.json()) as { error: { message: string } };
  expect(json.error.message).toBe(
    'Unsupported content-type "application/x-www-form-urlencoded"',
  );
});

describe.each(['multipart/form-data', 'application/octet-stream'])(
  '%s requests',
  (contentType) => {
    async function post(opts: {
      path: string;
      allowMethodOverride: boolean | undefined;
      throwIn: 'createContext' | 'errorFormatter' | null;
    }) {
      const types = {
        createContext: vi.fn(),
        responseMeta: vi.fn(),
        onError: vi.fn(),
        errorFormatter: vi.fn(),
      };
      const t = initTRPC.create({
        errorFormatter({ shape, type, path }) {
          types.errorFormatter(type, path);
          if (opts.throwIn === 'errorFormatter' && path !== undefined) {
            throw new Error('Formatting failed');
          }
          return shape;
        },
      });
      const router = t.router({
        save: t.procedure.mutation(() => 'saved'),
        read: t.procedure
          .input(async (input: unknown) => {
            if (input instanceof FormData) {
              return input.get('name');
            }
            return new Response(octetInputParser.parse(input)).text();
          })
          .query(({ input }) => input),
        fail: t.procedure.query(() => {
          throw new Error('Query failed');
        }),
        updates: t.procedure.subscription(async function* () {
          yield 'updated';
        }),
      });

      const form = new FormData();
      form.set('name', 'world');
      const res = await resolveResponse({
        router,
        path: opts.path,
        allowMethodOverride: opts.allowMethodOverride,
        error: null,
        req: new Request(`http://localhost/${opts.path}`, {
          method: 'POST',
          body:
            contentType === 'multipart/form-data'
              ? form
              : new Blob(['world'], { type: contentType }),
        }),
        async createContext({ info }) {
          types.createContext(info.type);
          if (opts.throwIn === 'createContext') {
            throw new Error('Context failed');
          }
          return {};
        },
        responseMeta({ info, type }) {
          types.responseMeta(info?.type, type);
          return {};
        },
        onError({ type, path }) {
          types.onError(type, path);
        },
      });
      return { res, ...types };
    }

    test.each([
      { path: 'save', type: 'mutation', data: 'saved', override: undefined },
      { path: 'read', type: 'query', data: 'world', override: true },
    ])(
      'reports $type for $path and returns the result',
      async ({ path, type, data, override }) => {
        const ctx = await post({
          path,
          allowMethodOverride: override,
          throwIn: null,
        });
        expect(ctx.res.status).toBe(200);
        expect(await ctx.res.json()).toEqual({ result: { data } });
        expect(ctx.createContext).toHaveBeenCalledExactlyOnceWith(type);
        expect(ctx.responseMeta).toHaveBeenCalledExactlyOnceWith(type, type);
      },
    );

    test.each([
      {
        path: 'fail',
        type: 'query',
        status: 500,
        code: 'INTERNAL_SERVER_ERROR',
        override: true,
      },
      {
        path: 'read',
        type: 'query',
        status: 405,
        code: 'METHOD_NOT_SUPPORTED',
        override: undefined,
      },
      {
        path: 'missing',
        type: 'unknown',
        status: 404,
        code: 'NOT_FOUND',
        override: undefined,
      },
    ])(
      'reports $type for a $status response from $path',
      async ({ path, type, status, code, override }) => {
        const ctx = await post({
          path,
          allowMethodOverride: override,
          throwIn: null,
        });
        expect(ctx.res.status).toBe(status);
        expect(await ctx.res.json()).toMatchObject({
          error: { data: { code } },
        });
        expect(ctx.createContext).toHaveBeenCalledExactlyOnceWith(type);
        expect(ctx.onError).toHaveBeenCalledExactlyOnceWith(type, path);
        expect(ctx.errorFormatter).toHaveBeenCalledExactlyOnceWith(type, path);
        expect(ctx.responseMeta).toHaveBeenCalledExactlyOnceWith(type, type);
      },
    );

    test.each([
      {
        path: 'read',
        type: 'query',
        status: 500,
        error: { message: 'Context failed' },
      },
      // Missing procedures are rejected before the context is read.
      {
        path: 'missing',
        type: 'unknown',
        status: 404,
        error: { data: { code: 'NOT_FOUND' } },
      },
    ])(
      'reports $type when createContext throws for $path',
      async ({ path, type, status, error }) => {
        const ctx = await post({
          path,
          allowMethodOverride: true,
          throwIn: 'createContext',
        });
        expect(ctx.res.status).toBe(status);
        expect(await ctx.res.json()).toMatchObject({ error });
        expect(ctx.createContext).toHaveBeenCalledExactlyOnceWith(type);
        expect(ctx.onError).toHaveBeenCalledExactlyOnceWith(type, path);
        expect(ctx.errorFormatter).toHaveBeenCalledExactlyOnceWith(type, path);
        expect(ctx.responseMeta).toHaveBeenCalledExactlyOnceWith(type, type);
      },
    );

    test.each([
      { path: 'fail', type: 'query' },
      { path: 'missing', type: 'unknown' },
    ])(
      'preserves $type when formatting the error for $path throws',
      async ({ path, type }) => {
        const ctx = await post({
          path,
          allowMethodOverride: true,
          throwIn: 'errorFormatter',
        });
        expect(ctx.res.status).toBe(500);
        expect(await ctx.res.json()).toMatchObject({
          error: { message: 'Formatting failed' },
        });
        // The request-level error has no procedure path.
        expect(ctx.onError).toHaveBeenLastCalledWith(type, undefined);
        expect(ctx.errorFormatter).toHaveBeenLastCalledWith(type, undefined);
      },
    );

    test('a POST-overridden subscription returns an event stream', async () => {
      const ctx = await post({
        path: 'updates',
        allowMethodOverride: true,
        throwIn: null,
      });
      expect(ctx.res.status).toBe(200);
      expect(ctx.res.headers.get('content-type')).toBe('text/event-stream');
      expect(await ctx.res.text()).toContain('data: "updated"');
      expect(ctx.createContext).toHaveBeenCalledExactlyOnceWith('subscription');
    });
  },
);
