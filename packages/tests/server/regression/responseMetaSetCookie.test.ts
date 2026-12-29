import { initTRPC } from '@trpc/server';
import type { FetchCreateContextFnOptions } from '@trpc/server/adapters/fetch';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';

function createContext(opts: FetchCreateContextFnOptions) {
  return { resHeaders: opts.resHeaders };
}
const t = initTRPC.context<typeof createContext>().create();
const router = t.router({
  login: t.procedure.query((opts) => {
    opts.ctx.resHeaders.append('set-cookie', 'session=1');
    return 'ok';
  }),
});

// A cookie is not replaced by another one: each has its own `set-cookie`
// header. A plain `responseMeta` header used to overwrite the cookies that
// the procedure had set.
test.each([
  ['a string', { 'set-cookie': 'theme=dark' }],
  ['an array', { 'set-cookie': ['theme=dark'] }],
  ['Headers', new Headers({ 'set-cookie': 'theme=dark' })],
])(
  'a cookie from responseMeta as %s keeps the cookie the procedure set',
  async (_name, headers) => {
    const res = await fetchRequestHandler({
      router,
      endpoint: '/trpc',
      req: new Request('http://localhost/trpc/login'),
      createContext,
      responseMeta: () => ({ headers }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual(['session=1', 'theme=dark']);
  },
);

test('a plain responseMeta header still replaces other headers', async () => {
  const res = await fetchRequestHandler({
    router,
    endpoint: '/trpc',
    req: new Request('http://localhost/trpc/login'),
    createContext: (opts) => {
      opts.resHeaders.set('cache-control', 'no-store');
      return createContext(opts);
    },
    responseMeta: () => ({ headers: { 'cache-control': 'max-age=60' } }),
  });

  expect(res.headers.get('cache-control')).toBe('max-age=60');
});
