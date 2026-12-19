/* istanbul ignore file -- @preserve */
// We're not actually exporting this link
import type { Unsubscribable } from '@trpc/server/observable';
import { observable } from '@trpc/server/observable';
import type { InferrableClientTypes } from '@trpc/server/unstable-core-do-not-import';
import { inputWithTrackedEventId } from '../internals/inputWithTrackedEventId';
import { TRPCClientError } from '../TRPCClientError';
import type { AugmentedOperationContext, Operation, TRPCLink } from './types';

type RetryFn<TInferrable extends InferrableClientTypes> = (
  opts: RetryFnOptions<TInferrable>,
) => boolean;

/**
 * The `context` calls can pass through `retryLink`: the fields added to
 * `OperationContext` (`TAugmented`), which its callbacks may read, and
 * `retry`.
 * @public
 */
export type RetryLinkContext<
  TInferrable extends InferrableClientTypes,
  TAugmented extends object = AugmentedOperationContext,
> = Omit<TAugmented, 'retry'> & {
  /**
   * Decides whether to retry this call, in place of the link's `retry`.
   * Anything else, such as a flag added to `OperationContext` that the
   * link's `retry` reads, is left to the link.
   * @example client.post.byId.query(input, { context: { retry: (opts) => opts.attempts <= 3 } })
   */
  retry?:
    | RetryFn<TInferrable>
    | ('retry' extends keyof TAugmented ? TAugmented['retry'] : never);
};

interface RetryLinkOptions<TInferrable extends InferrableClientTypes> {
  /**
   * The retry function. A call's `context.retry` replaces it for that call.
   */
  retry: RetryFn<TInferrable>;
  /**
   * The delay between retries in ms (defaults to 0)
   */
  retryDelayMs?: (attempt: number) => number;
}

/**
 * What a `retry` function is given.
 * @public
 */
export interface RetryFnOptions<TInferrable extends InferrableClientTypes> {
  /**
   * The operation that failed
   */
  op: Operation;
  /**
   * The error that occurred
   */
  error: TRPCClientError<TInferrable>;
  /**
   * The number of attempts that have been made (including the first call)
   */
  attempts: number;
}

/**
 * Retries failed operations. Subscriptions resume from the last tracked event
 * id. A call can pass its own `retry` in `context`.
 *
 * @see https://trpc.io/docs/client/links/retryLink
 */
export function retryLink<TInferrable extends InferrableClientTypes>(
  opts: RetryLinkOptions<TInferrable>,
): TRPCLink<TInferrable, { context: RetryLinkContext<TInferrable> }> {
  // initialized config
  return () => {
    // initialized in app
    return (callOpts) => {
      // initialized for request
      return observable((observer) => {
        let next$: Unsubscribable;
        let currentAttempt = 0;
        let disposed = false;
        let callNextTimeout: ReturnType<typeof setTimeout> | undefined =
          undefined;

        let lastEventId: string | undefined = undefined;

        const { signal } = callOpts.op;
        function abortRetry() {
          if (callOpts.op.type === 'subscription') {
            observer.complete();
          } else {
            observer.error(TRPCClientError.from(signal?.reason));
          }
        }

        attempt(1);

        function opWithLastEventId() {
          const op = callOpts.op;
          if (!lastEventId) {
            return op;
          }

          return {
            ...op,
            input: inputWithTrackedEventId(op.input, lastEventId),
          };
        }

        function attempt(attempts: number) {
          if (disposed) {
            return;
          }
          currentAttempt = attempts;
          const op = opWithLastEventId();

          const subscription = callOpts.next(op).subscribe({
            error(error) {
              const callRetry = op.context['retry'];
              // a `retry` that isn't a function is a flag for the link's own `retry`
              const retry =
                typeof callRetry === 'function'
                  ? (callRetry as RetryFn<TInferrable>)
                  : opts.retry;
              const shouldRetry = retry({
                op,
                attempts,
                error,
              });
              if (disposed) {
                return;
              }
              if (!shouldRetry) {
                observer.error(error);
                return;
              }
              const delayMs = opts.retryDelayMs?.(attempts) ?? 0;
              if (disposed) {
                return;
              }

              // No transport is listening for cancellation between attempts.
              if (signal?.aborted) {
                abortRetry();
                return;
              }
              if (delayMs <= 0) {
                attempt(attempts + 1);
                return;
              }
              signal?.addEventListener('abort', abortRetry, { once: true });
              callNextTimeout = setTimeout(() => {
                signal?.removeEventListener('abort', abortRetry);
                attempt(attempts + 1);
              }, delayMs);
            },
            next(envelope) {
              //
              if (
                (!envelope.result.type || envelope.result.type === 'data') &&
                envelope.result.id
              ) {
                //
                lastEventId = envelope.result.id;
              }

              observer.next(envelope);
            },
            complete() {
              observer.complete();
            },
          });

          // A synchronous error may have already subscribed the next attempt.
          if (disposed) {
            subscription.unsubscribe();
          } else if (currentAttempt === attempts) {
            next$ = subscription;
          }
        }
        return () => {
          disposed = true;
          clearTimeout(callNextTimeout);
          signal?.removeEventListener('abort', abortRetry);
          next$.unsubscribe();
        };
      });
    };
  };
}
