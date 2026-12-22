import type { AnyRouter, ProcedureType } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import type { TRPCErrorShape, TRPCResponse } from '@trpc/server/rpc';
import type { AnyClientTypes } from '@trpc/server/unstable-core-do-not-import';
import { jsonlStreamConsumer } from '@trpc/server/unstable-core-do-not-import';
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
  const encoder = new TextEncoder();
  let settled = false;
  let onData: ((chunk: Uint8Array | string) => void) | undefined;
  let onEnd: (() => void) | undefined;
  let onError: ((error: unknown) => void) | undefined;
  let onClose: (() => void) | undefined;

  const detachData = () => {
    const remove = body.off?.bind(body) ?? body.removeListener?.bind(body);
    if (!remove) {
      return;
    }
    if (onData) remove('data', onData);
    if (onEnd) remove('end', onEnd);
  };

  const detachAll = () => {
    const remove = body.off?.bind(body) ?? body.removeListener?.bind(body);
    if (!remove) {
      return;
    }
    if (onData) remove('data', onData);
    if (onEnd) remove('end', onEnd);
    if (onError) remove('error', onError);
    if (onClose) remove('close', onClose);
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      // Keep guarded error/close listeners installed before terminal-state checks
      // and until 'close' so deferred or _destroy cleanup errors cannot surface
      // as uncaught exceptions in Node.js.
      onError = (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        detachData();
        controller.error(error);
      };
      onClose = () => {
        if (!settled) {
          settled = true;
          controller.error(new Error('Stream closed before end'));
        }
        detachAll();
      };

      body.on('error', onError);
      body.on('close', onClose);

      if (body.errored) {
        settled = true;
        controller.error(body.errored);
        return;
      }
      if (body.readableEnded) {
        settled = true;
        controller.close();
        return;
      }
      if (body.destroyed) {
        settled = true;
        controller.error(new Error('Stream closed before end'));
        return;
      }

      onData = (chunk: Uint8Array | string) => {
        if (settled) {
          return;
        }
        controller.enqueue(
          typeof chunk === 'string'
            ? encoder.encode(chunk)
            : new Uint8Array(chunk),
        );
      };
      onEnd = () => {
        if (settled) {
          return;
        }
        settled = true;
        detachData();
        controller.close();
      };

      body.on('data', onData);
      body.on('end', onEnd);
    },
    cancel() {
      settled = true;
      detachData();
      body.destroy?.();
    },
  });
}

function isBatchStreamHead(opts: {
  line: string;
  batchLength: number;
  deserialize: (value: unknown) => unknown;
}) {
  if (opts.batchLength <= 0) {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(opts.line);
  } catch {
    return false;
  }
  let head: unknown;
  try {
    head = opts.deserialize(parsed);
  } catch {
    return false;
  }
  if (typeof head !== 'object' || head === null || Array.isArray(head)) {
    return false;
  }
  const record = head as Record<string, unknown>;
  for (let i = 0; i < opts.batchLength; i++) {
    const entry = record[String(i)];
    if (
      !Array.isArray(entry) ||
      entry.length === 0 ||
      !Array.isArray(entry[0])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Inspects a non-2xx response body only up to its first newline so a streamed
 * tRPC JSONL batch (e.g. when `responseMeta` sets a 4xx status) continues
 * streaming incrementally without buffering the whole body, while plain JSON
 * error bodies still parse as JSON.
 */
async function inspectNonOkBody(opts: {
  body: WebReadableStreamEsque;
  batchLength: number;
  deserialize: (value: unknown) => unknown;
}): Promise<
  | { type: 'stream'; stream: WebReadableStreamEsque }
  | { type: 'json'; json: unknown }
> {
  const reader = opts.body.getReader();
  const buffered: Uint8Array[] = [];
  const lineDecoder = new TextDecoder();
  let firstLine = '';
  let foundNewline = false;

  while (!foundNewline) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffered.push(value);
    const newlineIdx = value.indexOf(0x0a);
    if (newlineIdx !== -1) {
      firstLine += lineDecoder.decode(value.subarray(0, newlineIdx), {
        stream: false,
      });
      foundNewline = true;
    } else {
      firstLine += lineDecoder.decode(value, { stream: true });
    }
  }

  if (
    foundNewline &&
    isBatchStreamHead({
      line: firstLine,
      batchLength: opts.batchLength,
      deserialize: opts.deserialize,
    })
  ) {
    let bufferedIndex = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const chunk = buffered[bufferedIndex];
        if (chunk !== undefined) {
          bufferedIndex++;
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
    return { type: 'stream', stream };
  }

  // Plain JSON (or non-JSON) error body: drain remaining chunks and parse.
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffered.push(value);
  }
  const fullDecoder = new TextDecoder();
  let text = '';
  for (const chunk of buffered) {
    text += fullDecoder.decode(chunk, { stream: true });
  }
  text += fullDecoder.decode();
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

          if (!res.ok) {
            // A non-2xx response can be either a plain JSON error returned
            // before streaming starts (e.g. batching disabled) or a streamed
            // JSONL batch whose status was overridden by `responseMeta`.
            let plainJson: unknown;
            let isJsonlStream = false;

            if (res.body) {
              const inspected = await inspectNonOkBody({
                body: toWebReadableStream(res.body),
                batchLength: batchOps.length,
                deserialize: (data) =>
                  resolvedOpts.transformer.output.deserialize(data) as unknown,
              });
              if (inspected.type === 'stream') {
                streamBody = inspected.stream;
                isJsonlStream = true;
              } else {
                plainJson = inspected.json;
              }
            } else {
              plainJson = await res.json();
            }

            if (!isJsonlStream) {
              const json = plainJson as TRPCResponse;
              if (
                typeof json === 'object' &&
                json !== null &&
                'error' in json
              ) {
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
