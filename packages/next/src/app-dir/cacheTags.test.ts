import {
  createTRPCClient,
  createTRPCUntypedClient,
  routerType,
} from '@trpc/client';
import { initTRPC } from '@trpc/server';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';
import { revalidateTag, unstable_cache } from 'next/cache';
import { vi } from 'vitest';
import { z } from 'zod';
import { experimental_nextCacheLink } from './links/nextCache';
import { experimental_nextHttpLink } from './links/nextHttp';
import {
  experimental_createTRPCNextAppDirServer,
  experimental_revalidateEndpoint,
} from './server';
import { generateCacheTag, generateCacheTags } from './shared';

vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache: vi.fn(
    (fn: any, _keyParts?: string[], _opts?: { tags?: string[] }) => {
      return fn;
    },
  ),
}));

/**
 * `next/cache` is module-mocked, so its mock can't be created per test: clear
 * it on entry instead, and reset it (dropping any unused `mockImplementationOnce`) on exit
 */
function nextCacheMocks() {
  const mocks = { revalidateTag: vi.mocked(revalidateTag) };
  mocks.revalidateTag.mockClear();
  return makeResource(mocks, () => mocks.revalidateTag.mockReset());
}

describe('cache tags generation', () => {
  test('generateCacheTag', () => {
    expect(generateCacheTag('page.home.header', undefined)).toBe(
      'page.home.header',
    );
    expect(generateCacheTag('page.home.header', { size: 'medium' })).toBe(
      'page.home.header?input={"size":"medium"}',
    );
    expect(generateCacheTag('posts.byId', 0)).toBe('posts.byId?input=0');
    expect(generateCacheTag('posts.byFlag', false)).toBe(
      'posts.byFlag?input=false',
    );
  });

  test('generateCacheTags with nested procedure and input', () => {
    const tags = generateCacheTags('page.home.header', { size: 'medium' });
    expect(tags).toEqual([
      'page',
      'page.home',
      'page.home.header',
      'page.home.header?input={"size":"medium"}',
    ]);
  });

  test('generateCacheTags with nested procedure and no input', () => {
    const tags = generateCacheTags('page.home.header');
    expect(tags).toEqual(['page', 'page.home', 'page.home.header']);
  });

  test('generateCacheTags with single-level procedure and input', () => {
    const tags = generateCacheTags('posts', { limit: 10 });
    expect(tags).toEqual(['posts', 'posts?input={"limit":10}']);
  });

  test('generateCacheTags with falsy input', () => {
    const tags = generateCacheTags('posts.byId', 0);
    expect(tags).toEqual(['posts', 'posts.byId', 'posts.byId?input=0']);
  });

  test('generateCacheTags with empty path returns empty array', () => {
    expect(generateCacheTags('')).toEqual([]);
  });
});

describe('app-dir server proxy revalidation', () => {
  const t = initTRPC.create();
  const appRouter = t.router({
    page: t.router({
      home: t.router({
        header: t.procedure
          .input(z.object({ size: z.string() }).optional())
          .query(({ input }) => ({ size: input?.size ?? 'small' })),
      }),
    }),
  });

  const server = experimental_createTRPCNextAppDirServer({
    config: () => ({
      links: [],
    }),
  });

  const trpc = server as unknown as ReturnType<
    typeof experimental_createTRPCNextAppDirServer<typeof appRouter>
  >;

  test('revalidates leaf query with input', async () => {
    using mocks = nextCacheMocks();
    const res = await trpc.page.home.header.revalidate({ size: 'medium' });
    expect(res).toEqual({ revalidated: true });
    expect(mocks.revalidateTag).toHaveBeenCalledWith(
      'page.home.header?input={"size":"medium"}',
      { expire: 0 },
    );
  });

  test('revalidates leaf query without input', async () => {
    using mocks = nextCacheMocks();
    const res = await trpc.page.home.header.revalidate();
    expect(res).toEqual({ revalidated: true });
    expect(mocks.revalidateTag).toHaveBeenCalledWith('page.home.header', {
      expire: 0,
    });
  });

  test('revalidates subrouter under home', async () => {
    using mocks = nextCacheMocks();
    const res = await trpc.page.home.revalidate();
    expect(res).toEqual({ revalidated: true });
    expect(mocks.revalidateTag).toHaveBeenCalledWith('page.home', {
      expire: 0,
    });
  });

  test('revalidates top-level router under page', async () => {
    using mocks = nextCacheMocks();
    const res = await trpc.page.revalidate();
    expect(res).toEqual({ revalidated: true });
    expect(mocks.revalidateTag).toHaveBeenCalledWith('page', { expire: 0 });
  });

  test('returns error when revalidation fails', async () => {
    using mocks = nextCacheMocks();
    mocks.revalidateTag.mockImplementationOnce(() => {
      throw new Error('Revalidation failed');
    });
    const res = await trpc.page.revalidate();
    expect(res).toEqual({
      revalidated: false,
      error: 'Revalidation failed',
    });
  });

  test('type inference for subrouter and procedure revalidation', () => {
    expectTypeOf(trpc.page.revalidate).toBeCallableWith();
    expectTypeOf(trpc.page.home.revalidate).toBeCallableWith();
    expectTypeOf(trpc.page.home.header.revalidate).toBeCallableWith();
    expectTypeOf(trpc.page.home.header.revalidate).toBeCallableWith({
      size: 'medium',
    });
    expectTypeOf(trpc.page.home.header.revalidate).toBeCallableWith(undefined);
  });
});

describe('experimental_revalidateEndpoint', () => {
  // Next 16 warns about `revalidateTag(tag)` and wants a cache-life profile;
  // `{ expire: 0 }` keeps the immediate expiry that one argument gave
  test('expires the tag immediately', async () => {
    using mocks = nextCacheMocks();
    const res = await experimental_revalidateEndpoint(
      new Request('http://localhost/api/revalidate', {
        method: 'POST',
        body: JSON.stringify({ cacheTag: 'posts' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(mocks.revalidateTag).toHaveBeenCalledWith('posts', { expire: 0 });
  });
});

describe('app-dir links attach hierarchical tags', () => {
  const t = initTRPC.create();
  const router = t.router({
    page: t.router({
      home: t.router({
        header: t.procedure
          .input(z.object({ size: z.string() }))
          .query(({ input }) => `size:${input.size}`),
      }),
    }),
  });

  test('experimental_nextHttpLink attaches hierarchical cache tags to fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          result: {
            data: 'size:medium',
          },
        }),
        {
          headers: { 'content-type': 'application/json' },
          status: 200,
        },
      ),
    );
    globalThis.fetch = fetchMock;

    const client = createTRPCUntypedClient<typeof router>({
      links: [
        experimental_nextHttpLink({
          url: 'http://localhost:3000/api/trpc',
          batch: false,
        }),
      ],
    });

    await client.query('page.home.header', { size: 'medium' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, fetchOpts] = fetchMock.mock.calls[0]!;
    expect(fetchOpts?.next?.tags).toEqual([
      'page',
      'page.home',
      'page.home.header',
      'page.home.header?input={"size":"medium"}',
    ]);
  });

  test('experimental_nextHttpLink with `batch: true` sends concurrent calls in one request', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const count = new URL(url).pathname.split('/').pop()!.split(',').length;
      return new Response(
        JSON.stringify(
          Array.from({ length: count }, () => ({ result: { data: 'ok' } })),
        ),
        { headers: { 'content-type': 'application/json' }, status: 200 },
      );
    });
    globalThis.fetch = fetchMock as any;

    const client = createTRPCUntypedClient<typeof router>({
      links: [
        experimental_nextHttpLink({
          url: 'http://localhost:3000/api/trpc',
          batch: true,
          revalidate: 60,
          headers: () => ({ 'x-trpc-source': 'test' }),
        }),
      ],
    });

    await Promise.all([
      client.query('page.home.header', { size: 'small' }),
      client.query('page.home.header', { size: 'large' }),
      client.query(
        'page.home.header',
        { size: 'fresh' },
        { context: { revalidate: 5 } },
      ),
    ]);

    // calls with the same `revalidate` share a request
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [sharedOpts, ownOpts] = fetchMock.mock.calls.map(
      (call: any[]) => call[1],
    );
    expect(sharedOpts.next).toEqual({
      revalidate: 60,
      tags: [
        'page',
        'page.home',
        'page.home.header',
        'page.home.header?input={"size":"small"}',
        'page.home.header?input={"size":"large"}',
      ],
    });
    expect(ownOpts.next).toEqual({
      revalidate: 5,
      tags: [
        'page',
        'page.home',
        'page.home.header',
        'page.home.header?input={"size":"fresh"}',
      ],
    });
    // the user's headers are sent, and nothing else is added to them
    expect(sharedOpts.headers).toEqual({ 'x-trpc-source': 'test' });
  });

  test('experimental_nextHttpLink with `batch: true` keeps each request within 128 cache tags', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const count = new URL(url).pathname.split('/').pop()!.split(',').length;
      return new Response(
        JSON.stringify(
          Array.from({ length: count }, () => ({ result: { data: 'ok' } })),
        ),
        { headers: { 'content-type': 'application/json' }, status: 200 },
      );
    });
    globalThis.fetch = fetchMock as any;

    const client = createTRPCUntypedClient<typeof router>({
      links: [
        experimental_nextHttpLink({
          url: 'http://localhost:3000/api/trpc',
          batch: true,
          revalidate: 60,
        }),
      ],
    });

    // 3 shared tags plus one per input: 203 tags, more than one fetch keeps
    const inputs = Array.from({ length: 200 }, (_, i) => ({ size: `s${i}` }));
    await Promise.all(
      inputs.map((input) => client.query('page.home.header', input)),
    );

    const tagLists = fetchMock.mock.calls.map(
      (call: any[]) => call[1].next.tags as string[],
    );
    expect(tagLists.length).toBeGreaterThan(1);
    for (const tags of tagLists) {
      expect(tags.length).toBeLessThanOrEqual(128);
    }
    // every input's tag is on the request that fetched it
    let fetched = 0;
    for (const [url, fetchOpts] of fetchMock.mock.calls as any[]) {
      const batchInputs = Object.values(
        JSON.parse(new URL(url).searchParams.get('input')!),
      );
      fetched += batchInputs.length;
      for (const input of batchInputs) {
        expect(fetchOpts.next.tags).toContain(
          generateCacheTag('page.home.header', input),
        );
      }
    }
    expect(fetched).toBe(inputs.length);
  });

  test('experimental_nextHttpLink with `batch: true` keeps a batch within 128 cache tags when calls arrive in later tasks', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const count = new URL(url).pathname.split('/').pop()!.split(',').length;
      return new Response(
        JSON.stringify(
          Array.from({ length: count }, () => ({ result: { data: 'ok' } })),
        ),
        { headers: { 'content-type': 'application/json' }, status: 200 },
      );
    });
    globalThis.fetch = fetchMock as any;

    const client = createTRPCUntypedClient<typeof router>({
      links: [
        experimental_nextHttpLink({
          url: 'http://localhost:3000/api/trpc',
          batch: true,
          revalidate: 60,
        }),
      ],
    });

    const calls: Promise<unknown>[] = [];
    // a batch of its own, whose send comes before the timer below
    calls.push(
      client.query(
        'page.home.header',
        { size: 'own' },
        { context: { revalidate: 5 } },
      ),
    );
    // runs after that batch is sent but before the next one is, and adds
    // calls to the batch still waiting
    const later = new Promise<void>((resolve) => {
      setTimeout(() => {
        for (let i = 0; i < 20; i++) {
          calls.push(client.query('page.home.header', { size: `late${i}` }));
        }
        resolve();
      });
    });
    for (let i = 0; i < 120; i++) {
      calls.push(client.query('page.home.header', { size: `s${i}` }));
    }
    await later;
    await Promise.all(calls);

    let fetched = 0;
    for (const [url, fetchOpts] of fetchMock.mock.calls as any[]) {
      expect(fetchOpts.next.tags.length).toBeLessThanOrEqual(128);
      const batchInputs = Object.values(
        JSON.parse(new URL(url).searchParams.get('input')!),
      );
      fetched += batchInputs.length;
      for (const input of batchInputs) {
        expect(fetchOpts.next.tags).toContain(
          generateCacheTag('page.home.header', input),
        );
      }
    }
    expect(fetched).toBe(141);
  });

  test('experimental_nextCacheLink attaches hierarchical cache tags to unstable_cache', async () => {
    const unstableCacheMock = vi.fn(
      (fn: any, _keyParts?: string[], _opts?: any) => fn,
    );
    vi.mocked(unstable_cache).mockImplementation(unstableCacheMock as any);

    const client = createTRPCUntypedClient<typeof router>({
      links: [
        experimental_nextCacheLink({
          router,
          createContext: async () => ({}),
        }),
      ],
    });

    await client.query('page.home.header', { size: 'medium' });

    expect(unstableCacheMock).toHaveBeenCalled();
    const callArgs = unstableCacheMock.mock.calls[0]!;
    expect(callArgs[1]).toEqual(['page', 'home', 'header']);
    expect(callArgs[2]).toMatchObject({
      tags: [
        'page',
        'page.home',
        'page.home.header',
        'page.home.header?input={"size":"medium"}',
      ],
    });
  });
});

describe('app-dir links type `context.revalidate`', () => {
  const t = initTRPC.create();
  const router = t.router({
    post: t.procedure.query(() => 'post'),
  });

  test('experimental_nextHttpLink reads a typed per-call revalidate', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ result: { data: 'post' } }), {
        headers: { 'content-type': 'application/json' },
        status: 200,
      }),
    );
    globalThis.fetch = fetchMock;
    const client = createTRPCClient({
      router: routerType<typeof router>(),
      links: [
        experimental_nextHttpLink({
          url: 'http://localhost:3000/api/trpc',
          revalidate: 60,
        }),
      ],
    });

    await client.post.query(undefined, { context: { revalidate: 5 } });
    expect(fetchMock.mock.calls[0]![1]?.next?.revalidate).toBe(5);

    void (() => {
      // @ts-expect-error -- `revalidate` is a number or `false`
      void client.post.query(undefined, { context: { revalidate: '5' } });
      // `headers` may read any field, so others are taken too
      void client.post.query(undefined, { context: { token: 't' } });
    });
  });

  test('experimental_nextCacheLink declares `revalidate` too', () => {
    const client = createTRPCClient({
      router: routerType<typeof router>(),
      links: [
        experimental_nextCacheLink({ router, createContext: async () => ({}) }),
      ],
    });
    void (() => {
      void client.post.query(undefined, { context: { revalidate: false } });
      // @ts-expect-error -- `revalidate` is a number or `false`
      void client.post.query(undefined, { context: { revalidate: true } });
    });
  });
});
