import * as React from 'react';
import { trpc } from './infiniteFilter.trpc';

export function Component() {
  const utils = trpc.useUtils();
  const list = trpc.post.list.useInfiniteQuery(
    { tag: 'a' },
    { getNextPageParam: (page) => page.nextCursor },
  );

  return (
    <>
      <p data-testid="item">{list.data?.pages[0]?.items[0]}</p>
      <button
        data-testid="invalidate"
        onClick={() => utils.post.list.invalidate({ tag: 'a' })}
      />
    </>
  );
}

// Not rendered: the other filters, and a procedure used as both kinds
export function useOtherFilters() {
  const utils = trpc.useUtils();

  return () =>
    Promise.all([
      utils.post.list.cancel({ tag: 'a' }),
      utils.post.list.refetch({ tag: 'a' }, { type: 'active' }),
      utils.post.list.invalidate(),
      utils.post.search.invalidate({ tag: 'a' }),
      utils.post.search.invalidate({ tag: 'a', cursor: 1 }),
      utils.post.search.invalidate(),
    ]);
}
