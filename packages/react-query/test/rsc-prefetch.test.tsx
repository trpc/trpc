import { getServerAndReactClient } from './__reactHelpers';
import {
  defaultShouldDehydrateQuery,
  QueryClient,
} from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createHydrationHelpers } from '@trpc/react-query/rsc';
import { initTRPC } from '@trpc/server';
import React from 'react';
import { z } from 'zod';

function setup() {
  // mock of React.cache deduplication
  const cache = <T extends (...args: any[]) => any>(fn: T) => {
    const cache = new Map<string, ReturnType<T>>();
    return (...args: Parameters<T>) => {
      const key = JSON.stringify(args);
      if (cache.has(key)) {
        return cache.get(key);
      }
      const result = fn(...args);
      cache.set(key, result);
      return result;
    };
  };

  const t = initTRPC.create();
  const postByIdInvokations = vi.fn();
  const appRouter = t.router({
    post: t.router({
      byId: t.procedure
        .input(
          z.object({
            id: z.string(),
          }),
        )
        .query((opts) => {
          postByIdInvokations({
            input: opts.input,
          });

          return `__result${opts.input.id}` as const;
        }),
    }),
  });

  const ctx = getServerAndReactClient(appRouter);

  const serverQueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Since queries are prefetched on the server, we set a stale time so that
        // queries aren't immediately refetched on the client
        staleTime: 1000 * 30,
      },
      dehydrate: {
        // include pending queries in dehydration
        shouldDehydrateQuery: (query) =>
          defaultShouldDehydrateQuery(query) ||
          query.state.status === 'pending',
      },
    },
  });

  const createTRPCContext = cache(() => ({}));
  const getQueryClient = cache(() => serverQueryClient);
  const serverClient = t.createCallerFactory(appRouter)(createTRPCContext);

  const { trpc, HydrateClient } = createHydrationHelpers<typeof appRouter>(
    serverClient,
    getQueryClient,
  );

  return {
    ...ctx,
    trpc,
    HydrateClient,
    getQueryClient,
    postByIdInvokations,
  };
}

test('rsc prefetch helpers', async () => {
  await using ctx = setup();
  const { client, App, trpc, HydrateClient, getQueryClient } = ctx;

  const fetchSpy = vi.spyOn(globalThis, 'fetch');

  function MyComponent() {
    const q1 = client.post.byId.useQuery({
      id: '1',
    });

    const q2 = client.post.byId.useQuery({
      id: '2',
    });

    return (
      <>
        {q1.data}
        {q2.data}
      </>
    );
  }

  // Imaginary RSC prefetch parent component
  function Parent() {
    void trpc.post.byId.prefetch({ id: '1' });
    void trpc.post.byId.prefetch({ id: '2' });
    return (
      <HydrateClient>
        <MyComponent />
      </HydrateClient>
    );
  }

  const utils1 = render(
    <App>
      <Parent />
    </App>,
  );
  await vi.waitFor(() => {
    expect(utils1.container).toHaveTextContent('__result1');
    expect(utils1.container).toHaveTextContent('__result2');
  });
  expect(ctx.postByIdInvokations).toHaveBeenCalledTimes(2);

  // Should not have fetched from CC but taken promise from server client
  expect(fetchSpy).toHaveBeenCalledTimes(0);
});

test.each(['prefetch', 'prefetchInfinite'] as const)(
  'rsc prefetch keeps a router named %s in the caller path',
  async (name) => {
    const t = initTRPC.create();
    const nested = t.router({
      list: t.procedure.query(() => 'nested'),
    });
    const appRouter = t.router({
      list: t.procedure.query(() => 'root'),
      prefetch: nested,
      prefetchInfinite: nested,
    });
    const queryClient = new QueryClient();
    const { trpc } = createHydrationHelpers<typeof appRouter>(
      appRouter.createCaller({}),
      () => queryClient,
    );

    await trpc[name].list.prefetch();
    expect(queryClient.getQueryData([[name, 'list'], { type: 'query' }])).toBe(
      'nested',
    );
    expect(await trpc[name].list()).toBe('nested');
  },
);

test('rsc prefetchInfinite starts from initialCursor', async () => {
  const t = initTRPC.create();
  const listInvocations = vi.fn();
  const appRouter = t.router({
    list: t.procedure
      .input(
        z.object({
          cursor: z.number().nullish(),
          direction: z.enum(['forward', 'backward']).optional(),
        }),
      )
      .query((opts) => {
        listInvocations(opts.input);
        const cursor = opts.input.cursor ?? 0;
        return { items: [cursor], nextCursor: cursor + 1 };
      }),
  });
  const queryClient = new QueryClient();
  const { trpc } = createHydrationHelpers<typeof appRouter>(
    t.createCallerFactory(appRouter)({}),
    () => queryClient,
  );

  await trpc.list.prefetchInfinite({}, { initialCursor: 5 });

  expect(listInvocations.mock.calls).toEqual([
    [{ cursor: 5, direction: 'forward' }],
  ]);
  const [query] = queryClient.getQueryCache().getAll();
  expect(query?.state.data).toEqual({
    pages: [{ items: [5], nextCursor: 6 }],
    pageParams: [5],
  });
});

test('rsc prefetch skips the procedure when the query is cached', async () => {
  const t = initTRPC.create();
  const byIdInvocations = vi.fn();
  const appRouter = t.router({
    byId: t.procedure.input(z.string()).query((opts) => {
      byIdInvocations(opts.input);
      return opts.input;
    }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000 } },
  });
  const { trpc } = createHydrationHelpers<typeof appRouter>(
    t.createCallerFactory(appRouter)({}),
    () => queryClient,
  );

  // in flight: the second prefetch shares the first fetch
  await Promise.all([trpc.byId.prefetch('1'), trpc.byId.prefetch('1')]);
  // fresh: no new fetch
  await trpc.byId.prefetch('1');
  expect(byIdInvocations).toHaveBeenCalledTimes(1);

  // a direct call still runs the procedure
  expect(await trpc.byId('1')).toBe('1');
  expect(byIdInvocations).toHaveBeenCalledTimes(2);
});
