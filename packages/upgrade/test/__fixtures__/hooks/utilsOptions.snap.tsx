import { useQueryClient, useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { useTRPC } from './utilsOptions.trpc';

// `cancel` and `reset` take options after the input, not filters
export function Component() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const list = useQuery(trpc.post.list.queryOptions());
  const byId = useQuery(
    trpc.post.byId.queryOptions({ id: 1 }, { retry: false }),
  );
  const [reset, setReset] = React.useState('not called');
  const resetOptions = { throwOnError: true };

  return (
    <>
      <span>list: {list.status}</span>
      <span>byId: {byId.status}</span>
      <span>reset: {reset}</span>
      <button
        data-testid="cancel"
        onClick={() =>
          queryClient.cancelQueries(trpc.post.list.pathFilter(), {
            revert: false,
          })
        }
      />
      <button
        data-testid="reset"
        onClick={() =>
          queryClient
            .resetQueries(trpc.post.byId.queryFilter({ id: 1 }), resetOptions)
            .then(
              () => setReset('resolved'),
              () => setReset('rejected'),
            )
        }
      />
    </>
  );
}

// Not rendered: the other shapes, and `invalidate`, which takes filters first
export function useOtherShapes() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const cancelOptions = { revert: false };

  return () =>
    Promise.all([
      queryClient.cancelQueries(
        trpc.post.byId.queryFilter({ id: 1 }),
        cancelOptions,
      ),
      queryClient.resetQueries(trpc.post.list.pathFilter(), {
        throwOnError: true,
      }),
      queryClient.invalidateQueries(
        trpc.post.list.pathFilter({ exact: true }),
        { cancelRefetch: false },
      ),
    ]);
}
