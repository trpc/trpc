import { createQueryClient } from './__queryClient';
import type { Post } from './__testHelpers';
import { createAppRouter } from './__testHelpers';
import { QueryObserver, skipToken } from '@tanstack/react-query';
import { createTRPCQueryUtils } from '@trpc/react-query';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';

describe('createTRPCQueryUtils()', () => {
  test('ensureData()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    async function prefetch() {
      const initialQuery = await clientUtils.postById.ensureData('1');
      expect(initialQuery.title).toBe('first post');

      const cachedQuery = await clientUtils.postById.ensureData('1');
      expect(cachedQuery.title).toBe('first post');

      // Update data to invalidate the cache
      clientUtils.postById.setData('1', () => {
        return {
          id: 'id',
          title: 'updated post',
          createdAt: Date.now(),
        };
      });

      const updatedQuery = await clientUtils.postById.ensureData('1');
      expect(updatedQuery.title).toBe('updated post');
    }
    await prefetch();

    // Because we are using `ensureData` here, it should always be only a single call
    // as the first invocation will fetch and cache the data, and any consecutive calls
    // will not go through `postById.fetch`, but rather get the data directly from cache.
    //
    // Calling `postById.setData` updates the cache as well, so even after update
    // number of direct calls should still be 1.
    expect(factory.resolvers.postById.mock.calls.length).toBe(1);
    expect(factory.resolvers.postById.mock.calls[0]![0]).toBe('1');
  });

  test('fetchQuery()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    const query = await clientUtils.postById.fetch('1');
    expect(query.title).toBe('first post');
  });

  test('fetchInfiniteQuery()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    const context = {
      ___TEST___: true,
    };

    const q = await clientUtils.paginatedPosts.fetchInfinite(
      { limit: 1 },
      {
        pages: 3,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
        trpc: {
          context,
        },
      },
    );

    expectTypeOf(q.pages[0]!.items).toMatchTypeOf<Post[] | undefined>();
    expect(q.pages[0]!.items[0]!.title).toBe('first post');

    expect(factory.linkSpy.up.mock.calls[0]![0]!.context).toMatchObject(
      context,
    );
  });

  test('prefetchQuery()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    const context = {
      ___TEST___: true,
    };

    await clientUtils.postById.prefetch('1', {
      trpc: {
        context,
      },
    });

    // Because we are using `prefetchQuery` here, it should always be only a single call
    // as the first invocation will fetch and cache the data, and any consecutive calls
    // will not go through `postById.fetch`, but rather get the data directly from cache.
    expect(factory.resolvers.postById.mock.calls.length).toBe(1);
    expect(factory.resolvers.postById.mock.calls[0]![0]).toBe('1');

    expect(factory.linkSpy.up.mock.calls[0]![0]!.context).toMatchObject(
      context,
    );
  });

  test('prefetchInfiniteQuery()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    const context = {
      ___TEST___: true,
    };

    const q = await clientUtils.paginatedPosts.prefetchInfinite(
      { limit: 1 },
      {
        pages: 1,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
        trpc: {
          context,
        },
      },
    );

    // Because we are using `prefetchInfiniteQuery` here, it should always be only a single call
    // as the first invocation will fetch and cache the data, and any consecutive calls
    // will not go through `paginatedPosts.fetchInfinite`, but rather get the data directly from cache.
    expect(factory.resolvers.paginatedPosts.mock.calls.length).toBe(1);
    expect(factory.linkSpy.up.mock.calls[0]![0]!.context).toMatchObject(
      context,
    );
  });

  test('invalidateQueries()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    await clientUtils.postById.fetch('1');

    expect(factory.resolvers.postById.mock.calls.length).toBe(1);
    expect(factory.resolvers.postById.mock.calls[0]![0]).toBe('1');

    await clientUtils.postById.invalidate('1', {
      refetchType: 'all',
    });

    // The cache should be invalidated, so this should be a new call
    expect(factory.resolvers.postById.mock.calls.length).toBe(2);
    expect(factory.resolvers.postById.mock.calls[1]![0]).toBe('1');
  });

  test('resetQueries()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    await clientUtils.postById.fetch('1', {
      initialData: {
        createdAt: Date.now(),
        id: '1',
        title: 'first post, reset',
      },
    });

    expect(factory.resolvers.postById.mock.calls.length).toBe(1);
    expect(factory.resolvers.postById.mock.calls[0]![0]).toBe('1');

    expect(clientUtils.postById.getData('1')?.title).toBe('first post');

    await clientUtils.postById.reset('1');

    // The cache should have the initial data if you check it
    const data = clientUtils.postById.getData('1');

    expect(data?.title).toBe('first post, reset');
  });

  test('resetQueries() passes its options to TanStack Query', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    await clientUtils.postById.fetch('1');
    // an active query, so `reset` refetches it, and the refetch fails
    const observer = new QueryObserver(queryClient, {
      queryKey: clientUtils.postById.queryOptions('1').queryKey,
      queryFn: () => Promise.reject(new Error('refetch failed')),
      retry: false,
    });
    using _subscription = makeResource({}, observer.subscribe(vi.fn()));

    await expect(
      clientUtils.postById.reset('1', { throwOnError: true }),
    ).rejects.toThrow('refetch failed');
  });

  test('refetchQueries()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    await clientUtils.postById.fetch('1');

    expect(factory.resolvers.postById.mock.calls.length).toBe(1);
    expect(factory.resolvers.postById.mock.calls[0]![0]).toBe('1');

    await clientUtils.postById.refetch('1');

    // The cache should be invalidated, so this should be a new call
    expect(factory.resolvers.postById.mock.calls.length).toBe(2);
    expect(factory.resolvers.postById.mock.calls[1]![0]).toBe('1');
  });

  test('setQueriesData()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });
    const data: Post = {
      createdAt: Date.now(),
      id: '1',
      title: 'first post, setQueriesData',
    };

    clientUtils.postById.setData('1', data);

    expect(clientUtils.postById.getData('1')).toEqual(data);
  });

  test('cancelQuery()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });
    const fetchPromise = clientUtils.postById.fetch('1', {
      queryFn: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return 'never returned' as any;
      },
    });
    await clientUtils.postById.cancel('1');
    await expect(fetchPromise).rejects.toThrow('CancelledError');
    expect(factory.resolvers.postById.mock.calls.length).toBe(0);
  });

  test('getQueryData()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });
    const data: Post = {
      createdAt: Date.now(),
      id: '1',
      title: 'first post, getQueryData',
    };

    clientUtils.postById.setData('1', data);

    expect(clientUtils.postById.getData('1')).toEqual(data);
  });

  test('set and get infinite query data', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });
    const createdAt = Date.now();

    clientUtils.paginatedPosts.setInfiniteData(
      {},
      {
        pages: [
          {
            items: [
              {
                id: 'id',
                title: 'infinitePosts.title1',
                createdAt,
              },
            ],
            nextCursor: null,
          },
        ],
        pageParams: [],
      },
    );

    expect(clientUtils.paginatedPosts.getInfiniteData({})).toEqual({
      pages: [
        {
          items: [
            {
              id: 'id',
              title: 'infinitePosts.title1',
              createdAt,
            },
          ],
          nextCursor: null,
        },
      ],
      pageParams: [],
    });
  });

  test('setMutationDefaults() and getMutationDefaults()', async () => {
    await using factory = createAppRouter();
    const { client } = factory;
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({ queryClient, client });

    clientUtils.addPost.setMutationDefaults({
      meta: {
        hello: 'trpc',
      },
      onMutate: () => ({ foo: 'bar' }),
      onSuccess: (_data, _vars, ctx) => {
        expectTypeOf(ctx).toEqualTypeOf<{ foo: string }>();
      },
      onError: (_err, _vars, ctx) => {
        expectTypeOf(ctx).toEqualTypeOf<{ foo: string } | undefined>();
      },
    });
    expect(clientUtils.addPost.getMutationDefaults()?.meta).toEqual({
      hello: 'trpc',
    });

    // In a real offline-first app, `mutationFn` would probably call, in order:
    // - `clientUtils.something.cancel()` (to prevent clashes with optimistic updates)
    // - `canonicalMutationFn(variables)` (to perform the actual mutation)
    const fn = vi.fn();
    clientUtils.addPost.setMutationDefaults((/*{canonicalMutationFn}*/) => ({
      mutationFn: (variables) => {
        return fn(variables);
      },
    }));
    clientUtils.addPost
      .getMutationDefaults()
      ?.mutationFn?.({ title: '' }, { client: queryClient, meta: undefined });
    expect(fn.mock.calls.length).toBe(1);
  });

  test('queryOptions() and infiniteQueryOptions() with skipToken', async () => {
    await using factory = createAppRouter();
    const queryClient = createQueryClient();
    const clientUtils = createTRPCQueryUtils({
      queryClient,
      client: factory.client,
    });

    const queryOptions = clientUtils.postById.queryOptions(skipToken);
    expect(queryOptions.queryFn).toBe(skipToken);

    const infiniteQueryOptions =
      clientUtils.paginatedPosts.infiniteQueryOptions(skipToken);
    expect(infiniteQueryOptions.queryFn).toBe(skipToken);
  });
});
