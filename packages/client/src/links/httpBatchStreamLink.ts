import type { AnyRouter, ProcedureType } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type { TRPCErrorShape, TRPCResponse } from '@trpc/server/rpc';
import type { AnyClientTypes } from '@trpc/server/unstable-core-do-not-import';
import {
  jsonlStreamConsumer,
  pipelineMaxBatchSizeDefault,
} from '@trpc/server/unstable-core-do-not-import';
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
import type { PipeliningLoader } from './internals/pipeline';
import type {
  AugmentedOperationContext,
  Operation,
  OperationLink,
  TRPCLink,
} from './types';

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
  // A server that pipelines takes at most this many calls, if it sets no
  // `maxBatchSize`
  const maxItems =
    opts.maxItems ??
    (opts.experimental_pipelining ? pipelineMaxBatchSizeDefault : Infinity);

  return () => {
    // Queries that read others' data, in the requests of what they read
    const pipelining = opts.experimental_pipelining?.(opts, true);
    const batchLoader = (
      type: ProcedureType,
    ): BatchLoader<BatchStreamOperation, HTTPResult> => {
      const loader: PipeliningLoader<BatchStreamOperation> = {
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
        async fetch(batchOps, request) {
          const path = batchOps.map((op) => op.path).join(',');
          const inputs = batchOps.map((op) => op.input);

          const batchSignals = allAbortSignals(
            ...batchOps.map((op) => op.signal),
          );
          const abortController = new AbortController();
          abortController.signal.addEventListener(
            'abort',
            () => {
              for (const op of batchOps) {
                op.releaseSignal();
              }
            },
            { once: true },
          );

          const responsePromise = fetchHTTPResponse({
            ...resolvedOpts,
            signal: raceAbortSignals(batchSignals, abortController.signal),
            type,
            contentTypeHeader: 'application/json',
            trpcAcceptHeader: 'application/jsonl',
            trpcAcceptHeaderKey: opts.streamHeader ?? 'trpc-accept',
            getUrl,
            getBody,
            ...request,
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

          const [head] = await jsonlStreamConsumer<
            Record<string, Promise<any>>
          >({
            // oxlint-disable-next-line typescript/no-non-null-assertion
            from: res.body!,
            deserialize: (data) =>
              resolvedOpts.transformer.output.deserialize(data),
            onError: () => abortController.abort(),
            // An op with nothing left to stream must not hold the batch open.
            onSettled: (settled) => batchOps[Number(settled.key)]?.settle(),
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

              // A slot that is `null` or missing is no envelope: it goes on
              // as it is, as `httpBatchLink` gives it
              if (
                typeof json === 'object' &&
                json !== null &&
                'result' in json
              ) {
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
      return pipelining?.loader(loader) ?? loader;
    };

    const query = dataLoader(batchLoader('query'));
    const mutation = dataLoader(batchLoader('mutation'));

    const loaders = { query, mutation };
    const handler: OperationLink<TRouter> = ({ op }) => {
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
    return pipelining?.link(handler) ?? handler;
  };
}

/**
 * @deprecated Use {@link httpBatchStreamLink} instead.
 */
export const unstable_httpBatchStreamLink = httpBatchStreamLink;
