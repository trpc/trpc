import type { AnyRouter, ProcedureType } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type { TRPCErrorShape, TRPCResponse } from '@trpc/server/rpc';
import type { AnyClientTypes } from '@trpc/server/unstable-core-do-not-import';
import {
  isObject,
  jsonlStreamConsumer,
} from '@trpc/server/unstable-core-do-not-import';
import type { BatchLoader } from '../internals/dataLoader';
import { dataLoader } from '../internals/dataLoader';
import {
  allAbortSignals,
  raceAbortSignals,
  raceAbortSignalsWithCleanup,
} from '../internals/signals';
import type {
  NodeJSReadableStreamEsque,
  NonEmptyArray,
  WebReadableStreamEsque,
} from '../internals/types';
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

function toWebReadableStream(
  body: NodeJSReadableStreamEsque | WebReadableStreamEsque,
): WebReadableStreamEsque {
  if ('getReader' in body) {
    return body;
  }
  return {
    getReader() {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          body.on('data', (chunk) => controller.enqueue(chunk));
          body.on('end', () => controller.close());
          body.on('error', (error) => controller.error(error));
        },
      });
      return stream.getReader();
    },
  };
}

/**
 * Checks whether a line is the head of a tRPC JSONL batch stream, as opposed
 * to a plain JSON error body.
 */
function isJsonlBatchHead(opts: {
  line: string;
  batchLength: number;
  deserialize: (value: unknown) => unknown;
}): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(opts.line);
  } catch {
    return null;
  }
  let head: unknown;
  try {
    head = opts.deserialize(parsed);
  } catch {
    return null;
  }
  if (!isObject(head)) {
    return null;
  }
  for (let i = 0; i < opts.batchLength; i++) {
    const entry = head[String(i)];
    if (!Array.isArray(entry) || !Array.isArray(entry[0])) {
      return null;
    }
  }
  return head;
}

/**
 * Reads a non-2xx body only up to its first newline, so a JSONL stream keeps
 * streaming incrementally while a plain JSON error body still parses as JSON.
 */
async function inspectNonOkBody(opts: {
  body: WebReadableStreamEsque;
  batchLength: number;
  deserialize: (value: unknown) => unknown;
}): Promise<
  | {
      type: 'stream';
      stream: WebReadableStreamEsque;
      head: Record<string, unknown>;
    }
  | { type: 'json'; json: unknown }
> {
  const reader = opts.body.getReader();
  const chunks: Uint8Array[] = [];
  const lineDecoder = new TextDecoder();
  let firstLine = '';
  let foundNewline = false;

  while (!foundNewline) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    const newlineIndex = value.indexOf(0x0a);
    if (newlineIndex === -1) {
      firstLine += lineDecoder.decode(value, { stream: true });
    } else {
      firstLine += lineDecoder.decode(value.subarray(0, newlineIndex));
      foundNewline = true;
    }
  }

  if (foundNewline) {
    const head = isJsonlBatchHead({
      line: firstLine,
      batchLength: opts.batchLength,
      deserialize: opts.deserialize,
    });
    if (head) {
      let index = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const chunk = chunks[index++];
          if (chunk !== undefined) {
            controller.enqueue(chunk);
            return;
          }
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
          } else {
            controller.enqueue(value);
          }
        },
        cancel(reason) {
          return reader.cancel(reason);
        },
      });
      return { type: 'stream', stream, head };
    }
  }

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
  }
  const decoder = new TextDecoder();
  let text = '';
  for (const chunk of chunks) {
    text += decoder.decode(chunk, { stream: true });
  }
  text += decoder.decode();
  return { type: 'json', json: JSON.parse(text) };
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
          let streamBody = res.body;
          let jsonlHead: Record<string, unknown> | null = null;

          if (!res.ok) {
            // A non-2xx response can be plain JSON from before streaming
            // started (e.g. batching disabled), or a JSONL stream whose
            // status `responseMeta` set. Peek the first line to tell them
            // apart, so a JSONL body still streams incrementally.
            let plainJson: unknown;
            let isJsonl = false;
            if (res.body) {
              const inspected = await inspectNonOkBody({
                body: toWebReadableStream(res.body),
                batchLength: batchOps.length,
                deserialize: (data) =>
                  resolvedOpts.transformer.output.deserialize(data),
              });
              if (inspected.type === 'stream') {
                streamBody = inspected.stream;
                jsonlHead = inspected.head;
                isJsonl = true;
              } else {
                plainJson = inspected.json;
              }
            } else {
              plainJson = await res.json();
            }

            if (!isJsonl) {
              const json = plainJson as TRPCResponse;
              if (isObject(json) && 'error' in json) {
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
          }

          const [head] = await jsonlStreamConsumer<
            Record<string, Promise<any>>
          >({
            // oxlint-disable-next-line typescript/no-non-null-assertion
            from: streamBody!,
            deserialize: (data) => {
              // The head line was already decoded while inspecting the body.
              if (jsonlHead) {
                const head = jsonlHead;
                jsonlHead = null;
                return head;
              }
              return resolvedOpts.transformer.output.deserialize(data);
            },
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
