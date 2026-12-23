import { useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import * as React from 'react';
import { useTRPC } from './infiniteFilter.trpc';

export function Component() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery(
    trpc.post.list.infiniteQueryOptions(
      { tag: 'a' },
      { getNextPageParam: (page) => page.nextCursor },
    ),
  );

  return (
    <>
      <p data-testid="item">{list.data?.pages[0]?.items[0]}</p>
      <button
        data-testid="invalidate"
        onClick={() =>
          queryClient.invalidateQueries(
            trpc.post.list.infiniteQueryFilter({ tag: 'a' }),
          )
        }
      />
    </>
  );
}

// Not rendered: the other filters, and a procedure used as both kinds
export function useOtherFilters() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  // TODO(@trpc/upgrade): `queryFilter` skips the infinite queries of `post.search`, use `infiniteQueryFilter` for those, see https://trpc.io/docs/client/tanstack-react-query/migrating
  return () =>
    Promise.all([
      queryClient.cancelQueries(
        trpc.post.list.infiniteQueryFilter({ tag: 'a' }),
      ),
      queryClient.refetchQueries(
        trpc.post.list.infiniteQueryFilter({ tag: 'a' }, { type: 'active' }),
      ),
      queryClient.invalidateQueries(trpc.post.list.pathFilter()),
      queryClient.invalidateQueries(trpc.post.search.queryFilter({ tag: 'a' })),
      queryClient.invalidateQueries(
        trpc.post.search.infiniteQueryFilter({ tag: 'a', cursor: 1 }),
      ),
      queryClient.invalidateQueries(trpc.post.search.pathFilter()),
    ]);
}
