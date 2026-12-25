import type { InferrableClientTypes } from '@trpc/server/unstable-core-do-not-import';
import { isObject } from '@trpc/server/unstable-core-do-not-import';
import { TRPCClientError } from '../TRPCClientError';

/**
 * The error of a call that was aborted with `reason`.
 *
 * The reason may be any value the caller aborted with, so it is kept as the
 * `cause` and not passed to `TRPCClientError.from()`, which would read one
 * that looks like an error response as the server's error.
 */
export function abortReasonToClientError<
  TRouterOrProcedure extends InferrableClientTypes,
>(reason: unknown): TRPCClientError<TRouterOrProcedure> {
  return new TRPCClientError<TRouterOrProcedure>(
    typeof reason === 'string'
      ? reason
      : isObject(reason) && typeof reason['message'] === 'string'
        ? reason['message']
        : 'Unknown error',
    { cause: reason as Error },
  );
}
