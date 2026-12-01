import {
  getTRPCErrorFromUnknown,
  getTRPCErrorShape,
  isTrackedEnvelope,
} from '@trpc/server';
import {
  behaviorSubject,
  isObservable,
  observable,
  observableToAsyncIterable,
} from '@trpc/server/observable';
import { TRPC_ERROR_CODES_BY_KEY, type TRPCResult } from '@trpc/server/rpc';
import {
  callProcedure,
  isAbortError,
  isAsyncIterable,
  iteratorResource,
  makeResource,
  retryableRpcCodes,
  run,
  type AnyRouter,
  type ErrorHandlerOptions,
  type inferClientTypes,
  type inferRouterContext,
} from '@trpc/server/unstable-core-do-not-import';
import { inputWithTrackedEventId } from '../internals/inputWithTrackedEventId';
import {
  abortSignalToPromise,
  raceAbortSignals,
  throwIfAborted,
} from '../internals/signals';
import { getTransformer } from '../internals/transformer';
import type { TransformerOptions } from '../internals/transformer';
import { isTRPCClientError, TRPCClientError } from '../TRPCClientError';
import type { TRPCConnectionState } from './internals/subscriptions';
import type { TRPCLink } from './types';
import { exponentialBackoff } from './wsLink/wsClient/options';

/**
 * Restarts that follow a failed subscription at once, before the restarts
 * back off. One rides out a short blip; after that, a subscription that fails
 * again is not coming back on its own.
 */
const immediateRestarts = 1;

/**
 * `sleep()` that also ends when `abort` rejects, and clears its timer when
 * it does, so a call that was cancelled leaves no timer behind.
 */
function sleepUnlessRejected(ms: number, abort: Promise<never>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sleeping = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([sleeping, abort]).finally(() => clearTimeout(timer));
}

/**
 * Passed to {@link LocalLinkOptions.createContext}.
 */
export type LocalLinkCreateContextOptions = {
  /**
   * What tRPC knows about the call, like the `info` that adapters pass to
   * their `createContext`.
   */
  info: {
    /**
     * Aborts when the call is cancelled or unsubscribed. Pass it on to work
     * that creating the context starts, such as `fetch()` calls.
     */
    signal: AbortSignal;
  };
};

/**
 * Options for {@link localLink}.
 *
 * @see https://trpc.io/docs/client/links/localLink#options
 */
export type LocalLinkOptions<TRouter extends AnyRouter> = {
  /**
   * The router to call.
   * @see https://trpc.io/docs/client/links/localLink#router
   */
  router: TRouter;
  /**
   * Creates the context for each call. `info.signal` aborts when the call
   * is cancelled.
   * @see https://trpc.io/docs/client/links/localLink#createcontext
   */
  createContext: (
    opts: LocalLinkCreateContextOptions,
  ) => Promise<inferRouterContext<TRouter>>;
  /**
   * Called when a procedure throws.
   * @see https://trpc.io/docs/client/links/localLink#onerror
   */
  onError?: (opts: ErrorHandlerOptions<inferRouterContext<TRouter>>) => void;
} & TransformerOptions<inferClientTypes<TRouter>>;

/**
 * A terminating link that calls procedures on a router in the same process,
 * without HTTP.
 *
 * @see https://trpc.io/docs/client/links/localLink
 */
export function localLink<TRouter extends AnyRouter>(
  opts: LocalLinkOptions<TRouter>,
): TRPCLink<TRouter, { context: {} }> {
  const transformer = getTransformer(opts.transformer);

  const transformChunk = (chunk: unknown) => {
    if (opts.transformer) {
      // assume transformer will do the right thing
      return chunk;
    }
    // Special case for undefined, because `JSON.stringify(undefined)` throws
    if (chunk === undefined) {
      return chunk;
    }
    const serialized = JSON.stringify(transformer.input.serialize(chunk));
    const deserialized = JSON.parse(transformer.output.deserialize(serialized));
    return deserialized;
  };

  return () =>
    ({ op }) =>
      observable((observer) => {
        let ctx: inferRouterContext<TRouter> | undefined = undefined;
        const ac = new AbortController();

        const signal = raceAbortSignals(op.signal, ac.signal);
        const signalPromise = abortSignalToPromise(signal);

        signalPromise.catch(() => {
          // prevent unhandled rejection
        });

        let input = op.input;
        async function runProcedure(newInput: unknown): Promise<unknown> {
          input = newInput;

          // don't start work for a call that was cancelled before it ran
          throwIfAborted(signal);
          ctx = await opts.createContext({ info: { signal } });
          throwIfAborted(signal);

          return callProcedure({
            router: opts.router,
            path: op.path,
            getRawInput: async () => newInput,
            ctx,
            type: op.type,
            signal,
            batchIndex: 0,
          });
        }

        function onErrorCallback(cause: unknown) {
          if (isAbortError(cause)) {
            return;
          }
          opts.onError?.({
            error: getTRPCErrorFromUnknown(cause),
            type: op.type,
            path: op.path,
            input,
            ctx,
          });
        }

        function coerceToTRPCClientError(cause: unknown) {
          if (isTRPCClientError<TRouter>(cause)) {
            return cause;
          }
          const error = getTRPCErrorFromUnknown(cause);

          const shape = getTRPCErrorShape({
            config: opts.router._def._config,
            ctx,
            error,
            input,
            path: op.path,
            type: op.type,
          });
          return TRPCClientError.from(
            { error: transformChunk(shape) },
            { cause: cause instanceof Error ? cause : undefined },
          );
        }

        run(async () => {
          switch (op.type) {
            case 'query':
            case 'mutation': {
              const result = await Promise.race([
                runProcedure(op.input),
                signalPromise,
              ]);
              if (!isAsyncIterable(result)) {
                observer.next({
                  result: { data: transformChunk(result) },
                });
                observer.complete();
                break;
              }

              observer.next({
                result: {
                  data: (async function* () {
                    await using iterator = iteratorResource(result);
                    using _finally = makeResource({}, () => {
                      observer.complete();
                    });
                    try {
                      while (true) {
                        const res = await Promise.race([
                          iterator.next(),
                          signalPromise,
                        ]);
                        if (res.done) {
                          return transformChunk(res.value);
                        }
                        yield transformChunk(res.value);
                      }
                    } catch (cause) {
                      onErrorCallback(cause);
                      throw coerceToTRPCClientError(cause);
                    }
                  })(),
                },
              });
              break;
            }
            case 'subscription': {
              const connectionState = behaviorSubject<
                TRPCConnectionState<TRPCClientError<any>>
              >({
                type: 'state',
                state: 'connecting',
                error: null,
              });

              const connectionSub = connectionState.subscribe({
                next(state) {
                  observer.next({
                    result: state,
                  });
                },
              });
              let lastEventId: string | undefined = undefined;
              // Restarts in a row that failed before the subscription emitted
              // anything
              let failedRestarts = 0;

              using _finally = makeResource({}, async () => {
                connectionState.next({
                  type: 'state',
                  state: 'idle',
                  error: null,
                });
                connectionSub.unsubscribe();
              });

              // returning from here means the stream ended, so this completes
              // below - a throw is left to the `.catch()`, which needs the
              // observer to still be open by the time it runs
              await run(async () => {
                while (true) {
                  if (failedRestarts > 0) {
                    // Wait as `wsLink` does between reconnects: the first
                    // restart is at once, the ones after it back off. Even a
                    // restart at once yields to the event loop, so timers and
                    // I/O get to run between two restarts.
                    try {
                      await sleepUnlessRejected(
                        exponentialBackoff(failedRestarts - immediateRestarts),
                        signalPromise,
                      );
                    } catch (cause) {
                      if (isAbortError(cause)) {
                        return;
                      }
                      throw cause;
                    }
                  }

                  const procedureResult = await runProcedure(
                    inputWithTrackedEventId(op.input, lastEventId),
                  );
                  const result = isObservable(procedureResult)
                    ? observableToAsyncIterable(procedureResult, signal)
                    : procedureResult;
                  if (!isAsyncIterable(result)) {
                    throw new Error('Expected an async iterable');
                  }
                  await using iterator = iteratorResource(result);

                  observer.next({
                    result: {
                      type: 'started',
                    },
                  });
                  connectionState.next({
                    type: 'state',
                    state: 'pending',
                    error: null,
                  });

                  // Use a while loop to handle errors and reconnects
                  while (true) {
                    let res;
                    try {
                      res = await Promise.race([
                        iterator.next(),
                        signalPromise,
                      ]);
                    } catch (cause) {
                      if (isAbortError(cause)) {
                        return;
                      }
                      const error = getTRPCErrorFromUnknown(cause);

                      if (
                        !retryableRpcCodes.includes(
                          TRPC_ERROR_CODES_BY_KEY[error.code],
                        )
                      ) {
                        throw coerceToTRPCClientError(error);
                      }

                      failedRestarts++;

                      onErrorCallback(error);
                      connectionState.next({
                        type: 'state',
                        state: 'connecting',
                        error: coerceToTRPCClientError(error),
                      });

                      break;
                    }

                    if (res.done) {
                      return;
                    }
                    failedRestarts = 0;
                    let chunk: TRPCResult<unknown>;
                    if (isTrackedEnvelope(res.value)) {
                      lastEventId = res.value[0];

                      chunk = {
                        id: res.value[0],
                        data: {
                          id: res.value[0],
                          data: res.value[1],
                        },
                      };
                    } else {
                      chunk = {
                        data: res.value,
                      };
                    }

                    observer.next({
                      result: {
                        ...chunk,
                        data: transformChunk(chunk.data),
                      },
                    });
                  }
                }
              });

              observer.complete();
              break;
            }
          }
        }).catch((cause) => {
          onErrorCallback(cause);
          observer.error(coerceToTRPCClientError(cause));
        });

        return () => {
          ac.abort();
        };
      });
}

/**
 * @deprecated Use {@link localLink} instead.
 * @function
 */
export const unstable_localLink = localLink;

/**
 * @deprecated Use {@link localLink} instead. This alias will be removed in a
 * future major release.
 */
export const experimental_localLink = localLink;
