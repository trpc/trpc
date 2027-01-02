import type { AnyRouter, ProcedureType } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type { TRPCErrorShape, TRPCResponse } from '@trpc/server/rpc';
import type {
  AnyClientTypes,
  NodeJSReadableStreamEsque,
  WebReadableStreamEsque,
} from '@trpc/server/unstable-core-do-not-import';
import { jsonlStreamConsumer } from '@trpc/server/unstable-core-do-not-import';
import type { BatchLoader } from '../internals/dataLoader';
import { dataLoader } from '../internals/dataLoader';
import {
  allAbortSignals,
  raceAbortSignals,
  raceAbortSignalsWithCleanup,
} from '../internals/signals';
import type { NonEmptyArray } from '../internals/types';
import { TRPCClientError } from '../TRPCClientError';
import type { HTTPBatchLinkOptions } from './HTTPBatchLinkOptions';
import type { HTTPResult } from './internals/httpUtils';
import {
  fetchHTTPResponse,
  getBody,
  getUrl,
  resolveHTTPLinkOptions,
} from './internals/httpUtils';
import type { AugmentedOperationContext, Operation, TRPCLink } from './types';

/**
 * Options for {@link httpBatchStreamLink}. Takes the same options as
 * `httpBatchLink`, plus `streamHeader`.
 *
 * @see https://trpc.io/docs/client/links/httpBatchStreamLink#options
 */
export type HTTPBatchStreamLinkOptions<TRoot extends AnyClientTypes> =
  HTTPBatchLinkOptions<TRoot> & {
    /**
     * Which header to use to signal the server that the client wants a streaming response.
     * - `'trpc-accept'` (default): sends `trpc-accept: application/jsonl` header
     * - `'accept'`: sends `Accept: application/jsonl` header, which can avoid CORS preflight for cross-origin streaming queries. Be aware that `application/jsonl` is not an official MIME type and so this is not completely spec-compliant - you should test that your infrastructure supports this value.
     * @default 'trpc-accept'
     */
    streamHeader?: 'trpc-accept' | 'accept';
  };

type BatchStreamOperation = Operation & {
  releaseSignal: () => void;
  /** Aborts the op's signal once its response has nothing left to stream */
  settle: () => void;
};

type StreamBody = NodeJSReadableStreamEsque | WebReadableStreamEsque;

/**
 * Invokes `onEnd` when `stream` finishes, errors, or is cancelled, so a
 * fallback abort can be cleared once the response body is done.
 */
function watchBodyEnd(stream: StreamBody, onEnd: () => void): StreamBody {
  if (!('getReader' in stream)) {
    stream.on('end', onEnd);
    stream.on('error', onEnd);
    return stream;
  }
  const reader = stream.getReader();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          onEnd();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (cause) {
        onEnd();
        controller.error(cause);
      }
    },
    cancel(reason) {
      onEnd();
      return reader.cancel(reason);
    },
  });
}

/**
 * A terminating link that batches calls like `httpBatchLink`, but streams each
 * response back as soon as it is ready.
 *
 * @see https://trpc.io/docs/client/links/httpBatchStreamLink
 */
export function httpBatchStreamLink<TRouter extends AnyRouter>(
  opts: HTTPBatchStreamLinkOptions<TRouter['_def']['_config']['$types']>,
): TRPCLink<
  TRouter,
  // its callbacks may read the fields added to `OperationContext`
  { context: AugmentedOperationContext }
> {
  const resolvedOpts = resolveHTTPLinkOptions(opts);
  const maxURLLength = opts.maxURLLength ?? Infinity;
  const maxItems = opts.maxItems ?? Infinity;

  return () => {
    const batchLoader = (
      type: ProcedureType,
    ): BatchLoader<BatchStreamOperation, HTTPResult> => {
      return {
        validate(batchOps) {
          if (maxURLLength === Infinity && maxItems === Infinity) {
            // escape hatch for quick calcs
            return true;
          }
          if (batchOps.length > maxItems) {
            return false;
          }
          const path = batchOps.map((op) => op.path).join(',');
          const inputs = batchOps.map((op) => op.input);

          const url = getUrl({
            ...resolvedOpts,
            type,
            path,
            inputs,
            signal: null,
          });

          return url.length <= maxURLLength;
        },
        async fetch(batchOps) {
          const path = batchOps.map((op) => op.path).join(',');
          const inputs = batchOps.map((op) => op.input);

          const batchSignals = allAbortSignals(
            ...batchOps.map((op) => op.signal),
          );
          const abortController = new AbortController();
          const releaseSignals = () => {
            for (const op of batchOps) {
              op.releaseSignal();
            }
          };
          abortController.signal.addEventListener('abort', releaseSignals, {
            once: true,
          });

          const responsePromise = fetchHTTPResponse({
            ...resolvedOpts,
            signal: raceAbortSignals(batchSignals, abortController.signal),
            type,
            contentTypeHeader: 'application/json',
            trpcAcceptHeader: 'application/jsonl',
            trpcAcceptHeaderKey: opts.streamHeader ?? 'trpc-accept',
            getUrl,
            getBody,
            inputs,
            path,
            headers() {
              if (!opts.headers) {
                return {};
              }
              if (typeof opts.headers === 'function') {
                return opts.headers({
                  opList: batchOps as NonEmptyArray<BatchStreamOperation>,
                });
              }
              return opts.headers;
            },
          });

          const res = await responsePromise;

          if (!res.ok) {
            // Server returned a non-2xx response (e.g. batching disabled).
            // The body is plain JSON, not JSONL, so parse it directly and
            // propagate the same error to every operation in the batch.
            const json = (await res.json()) as TRPCResponse;
            if ('error' in json) {
              json.error = resolvedOpts.transformer.output.deserialize(
                json.error,
              );
            }

            return batchOps.map((): Promise<HTTPResult> =>
              Promise.resolve({
                json,
                meta: {
                  response: res,
                },
              }),
            );
          }

          let bodyEnded = false;
          let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
          const onBodyEnded = () => {
            bodyEnded = true;
            if (fallbackTimer !== undefined) {
              clearTimeout(fallbackTimer);
              fallbackTimer = undefined;
            }
          };

          const [head] = await jsonlStreamConsumer<
            Record<string, Promise<any>>
          >({
            // oxlint-disable-next-line typescript/no-non-null-assertion
            from: watchBodyEnd(res.body!, onBodyEnded),
            deserialize: (data) =>
              resolvedOpts.transformer.output.deserialize(data),
            onError: () => {
              onBodyEnded();
              abortController.abort();
            },
            // An op with nothing left to stream must not hold the batch open.
            onSettled: (settled) => batchOps[Number(settled.key)]?.settle(),
            // Nothing is left to cancel, so let the response end on its own.
            onReceived: () => {
              releaseSignals();
              if (bodyEnded) {
                return;
              }
              fallbackTimer = setTimeout(() => {
                abortController.abort();
              }, 1_000);
              (fallbackTimer as { unref?: () => void }).unref?.();
            },
            formatError(opts) {
              const error = opts.error as TRPCErrorShape;
              return TRPCClientError.from({
                error,
              });
            },
            abortController,
          });
          const promises = Object.keys(batchOps).map(
            async (key): Promise<HTTPResult> => {
              let json: TRPCResponse = await Promise.resolve(head[key]);

              if ('result' in json) {
                /**
                 * Not very pretty, but we need to unwrap nested data as promises
                 * Our stream producer will only resolve top-level async values or async values that are directly nested in another async value
                 */
                const result = await Promise.resolve(json.result);
                json = {
                  result: {
                    data: await Promise.resolve(result.data),
                  },
                };
              }

              return {
                json,
                meta: {
                  response: res,
                },
              };
            },
          );
          return promises;
        },
      };
    };

    const query = dataLoader(batchLoader('query'));
    const mutation = dataLoader(batchLoader('mutation'));

    const loaders = { query, mutation };
    return ({ op }) => {
      return observable((observer) => {
        /* istanbul ignore if -- @preserve */
        if (op.type === 'subscription') {
          throw new Error(
            'Subscriptions are unsupported by `httpBatchStreamLink` - use `httpSubscriptionLink` or `wsLink`',
          );
        }
        const ac = new AbortController();
        const loader = loaders[op.type];
        const { signal, cleanup } = raceAbortSignalsWithCleanup(
          op.signal,
          ac.signal,
        );
        const promise = loader.load({
          ...op,
          signal,
          releaseSignal: cleanup,
          settle: () => ac.abort(),
        });

        let isDone = false;
        let _res = undefined as HTTPResult | undefined;
        promise
          .then((res) => {
            isDone = true;
            _res = res;
            if ('error' in res.json) {
              // A failed op has nothing left to stream, so it must not hold the batch open.
              ac.abort();
              observer.error(
                TRPCClientError.from(res.json, {
                  meta: res.meta,
                }),
              );
              return;
            } else if ('result' in res.json) {
              observer.next({
                context: res.meta,
                result: res.json.result,
              });
              observer.complete();
              return;
            }

            observer.complete();
          })
          .catch((err) => {
            isDone = true;
            ac.abort();
            observer.error(
              TRPCClientError.from(err, {
                meta: _res?.meta,
              }),
            );
          });

        return () => {
          if (!isDone) {
            ac.abort();
          }
        };
      });
    };
  };
}

/**
 * @deprecated Use {@link httpBatchStreamLink} instead.
 */
export const unstable_httpBatchStreamLink = httpBatchStreamLink;
