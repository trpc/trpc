import * as React from 'react';
import { trpc } from './utilsOptions.trpc';

// `cancel` and `reset` take options after the input, not filters
export function Component() {
  const utils = trpc.useUtils();
  const list = trpc.post.list.useQuery();
  const byId = trpc.post.byId.useQuery({ id: 1 }, { retry: false });
  const [reset, setReset] = React.useState('not called');
  const resetOptions = { throwOnError: true };

  return (
    <>
      <span>list: {list.status}</span>
      <span>byId: {byId.status}</span>
      <span>reset: {reset}</span>
      <button
        data-testid="cancel"
        onClick={() => utils.post.list.cancel(undefined, { revert: false })}
      />
      <button
        data-testid="reset"
        onClick={() =>
          utils.post.byId.reset({ id: 1 }, resetOptions).then(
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
  const utils = trpc.useUtils();
  const cancelOptions = { revert: false };

  return () =>
    Promise.all([
      utils.post.byId.cancel({ id: 1 }, cancelOptions),
      utils.post.list.reset(undefined, { throwOnError: true }),
      utils.post.list.invalidate(
        undefined,
        { exact: true },
        { cancelRefetch: false },
      ),
    ]);
}
