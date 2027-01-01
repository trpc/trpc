import { getServerAndReactClient } from './__reactHelpers';
import type { InfiniteData } from '@tanstack/react-query';
import {
  InfiniteQueryObserver,
  QueryObserver,
  skipToken,
} from '@tanstack/react-query';
import { createServerSideHelpers } from '@trpc/react-query/server';
import { initTRPC } from '@trpc/server';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';
import { z } from 'zod';

function setup() {
  const t = initTRPC.create();

  const appRouter = t.router({
    post: t.router({
      byId: t.procedure
        .input(
          z.object({
            id: z.string(),
          }),
        )
        .query(() => '__result' as const),
      list: t.procedure
        .input(
          z.object({
            cursor: z.string().optional(),
          }),
        )
        .query(() => '__infResult' as const),
      paginated: t.procedure
        .input(
          z.object({
            cursor: z.number().nullish(),
          }),
        )
        .query(({ input }) => {
          const cursor = input.cursor ?? 0;
          return { cursor, nextCursor: cursor + 1 };
        }),
      optionalCursor: t.procedure
        .input(
          z.object({
            cursor: z.number().optional(),
          }),
        )
        .query(({ input }) => {
          const cursor = input.cursor ?? 0;
          return { cursor, nextCursor: cursor + 1 };
        }),
      throwsError: t.procedure.query(() => {
        throw new Error('__error');
      }),
    }),
  });

  return getServerAndReactClient(appRouter);
}

test('fetch', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });

  const post = await ssg.post.byId.fetch({ id: '1' });
  expectTypeOf<'__result'>(post);
});

test('fetchInfinite', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });

  const post = await ssg.post.list.fetchInfinite({});
  expectTypeOf<InfiniteData<'__infResult', string | null>>(post);

  expect(post.pages).toStrictEqual(['__infResult']);
});

test('fetchInfinite with initialCursor and pages', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });

  const data = await ssg.post.paginated.fetchInfinite(
    {},
    {
      initialCursor: 5,
      pages: 2,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    },
  );

  expect(data).toStrictEqual({
    pages: [
      { cursor: 5, nextCursor: 6 },
      { cursor: 6, nextCursor: 7 },
    ],
    pageParams: [5, 6],
  });
});

test('fetchInfinite without initialCursor on an optional cursor', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });

  const data = await ssg.post.optionalCursor.fetchInfinite(
    {},
    {
      pages: 2,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    },
  );

  expect(data).toStrictEqual({
    pages: [
      { cursor: 0, nextCursor: 1 },
      { cursor: 1, nextCursor: 2 },
    ],
    pageParams: [null, 1],
  });
});

test('prefetch and dehydrate', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });
  await ssg.post.byId.prefetch({ id: '1' });

  const data = JSON.stringify(ssg.dehydrate());
  expect(data).toContain('__result');
});

test('prefetchInfinite and dehydrate', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });
  await ssg.post.list.prefetchInfinite({});

  const data = JSON.stringify(ssg.dehydrate());
  expect(data).toContain('__infResult');
});

test('prefetch faulty query and dehydrate', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: opts.client,
  });

  await ssg.post.throwsError.prefetch();

  const data = JSON.stringify(ssg.dehydrate());
  expect(data).toContain('__error');
});

test('prefetch and dehydrate', async () => {
  await using ctx = setup();
  const { opts } = ctx;
  const ssg = createServerSideHelpers({
    client: ctx.client.createClient(opts.trpcClientOptions),
  });
  await ssg.post.byId.prefetch({ id: '1' });

  const data = JSON.stringify(ssg.dehydrate());
  expect(data).toContain('__result');
});

test('skipToken keeps server helper queries idle until input is available', async () => {
  await using ctx = setup();
  const ssg = createServerSideHelpers({
    client: ctx.opts.client,
    queryClientConfig: { defaultOptions: { queries: { retry: false } } },
  });
  const post = new QueryObserver(
    ssg.queryClient,
    ssg.post.byId.queryOptions(skipToken),
  );
  const posts = new InfiniteQueryObserver(
    ssg.queryClient,
    ssg.post.paginated.infiniteQueryOptions(skipToken, {
      getNextPageParam: (page) => page.nextCursor,
    }),
  );

  using _post = makeResource({}, post.subscribe(vi.fn()));
  using _posts = makeResource({}, posts.subscribe(vi.fn()));

  expect(post.getCurrentResult().isEnabled).toBe(false);
  expect(posts.getCurrentResult().isEnabled).toBe(false);
  await Promise.all([post.refetch(), posts.refetch()]);
  expect(ctx.spyLink).not.toHaveBeenCalled();

  post.setOptions(ssg.post.byId.queryOptions({ id: '1' }));
  posts.setOptions(
    ssg.post.paginated.infiniteQueryOptions(
      {},
      {
        getNextPageParam: (page) => page.nextCursor,
      },
    ),
  );

  await vi.waitFor(() => {
    expect(post.getCurrentResult().data).toBe('__result');
    expect(posts.getCurrentResult().data?.pages).toEqual([
      { cursor: 0, nextCursor: 1 },
    ]);
  });
  expect(ctx.spyLink.mock.calls.map(([op]) => op.path).sort()).toEqual([
    'post.byId',
    'post.paginated',
  ]);
});
