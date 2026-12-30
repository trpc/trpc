import {
  useQueryClient,
  useSuspenseQuery,
  useSuspenseInfiniteQuery,
} from '@tanstack/react-query';
import { useTRPC } from './suspenseDestructuring.trpc';

export function Component() {
  const trpc = useTRPC();
  const channelId = '1';

  const query = useSuspenseQuery(trpc.post.list.queryOptions());
  const data = query.data;

  const [a, b] = [1, 2];

  const query2 = useSuspenseInfiniteQuery(
    trpc.post.infinite.infiniteQueryOptions(
      { channelId },
      {
        getNextPageParam: (d) => d.nextCursor,
        // No need to refetch as we have a subscription
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
        refetchOnMount: false,
      },
    ),
  );

  const query3 = useSuspenseInfiniteQuery(
    trpc.post.infinite.infiniteQueryOptions(
      { channelId },
      {
        getNextPageParam: (d) => d.nextCursor,
      },
    ),
  );

  const data3 = query3.data;

  const { data: data4 } = useSuspenseInfiniteQuery(
    trpc.post.infinite.infiniteQueryOptions(
      { channelId },
      {
        getNextPageParam: (d) => d.nextCursor,
      },
    ),
  );

  const {
    data: { pages },
  } = useSuspenseInfiniteQuery(
    trpc.post.infinite.infiniteQueryOptions(
      { channelId },
      {
        getNextPageParam: (d) => d.nextCursor,
      },
    ),
  );

  const { data: data5, refetch } = useSuspenseQuery(
    trpc.post.list.queryOptions(),
  );

  const { isFetching } = useSuspenseQuery(trpc.post.list.queryOptions());

  return useQueryClient().isFetching() ? 'loading' : 'loaded';
}
