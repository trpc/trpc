import { observable } from '@trpc/server/observable';
import type {
  AnyClientTypes,
  AnyRouter,
} from '@trpc/server/unstable-core-do-not-import';
import { transformResult } from '@trpc/server/unstable-core-do-not-import';
import { raceAbortSignalsWithCleanup } from '../internals/signals';
import { TRPCClientError } from '../TRPCClientError';
import type {
  HTTPLinkBaseOptions,
  HTTPResult,
  Requester,
} from './internals/httpUtils';
import {
  getUrl,
  httpRequest,
  jsonHttpRequester,
  resolveHTTPLinkOptions,
} from './internals/httpUtils';
import {
  isFormData,
  isOctetType,
  type HTTPHeaders,
  type Operation,
  type AugmentedOperationContext,
  type TRPCLink,
} from './types';
import type { inferLinkTransformer } from './types';

/**
 * The options of `httpLink`.
 * @see https://trpc.io/docs/client/links/httpLink#httplink-options
 */
export type HTTPLinkOptions<TRoot extends AnyClientTypes> =
  HTTPLinkBaseOptions<TRoot> & {
    /**
     * Headers for each request: an object, or a function of the operation
     * that returns them.
     * @see https://trpc.io/docs/client/headers
     */
    headers?:
      | HTTPHeaders
      | ((opts: { op: Operation }) => HTTPHeaders | Promise<HTTPHeaders>);
  };

const universalRequester: Requester = (opts) => {
  if ('input' in opts) {
    const { input } = opts;
    if (isFormData(input)) {
      if (opts.type !== 'mutation' && opts.methodOverride !== 'POST') {
        throw new Error('FormData is only supported for mutations');
      }

      return httpRequest({
        ...opts,
        // The browser will set this automatically and include the boundary= in it
        contentTypeHeader: undefined,
        getUrl,
        getBody: () => input,
      });
    }

    if (isOctetType(input)) {
      if (opts.type !== 'mutation' && opts.methodOverride !== 'POST') {
        throw new Error('Octet type input is only supported for mutations');
      }

      return httpRequest({
        ...opts,
        contentTypeHeader: 'application/octet-stream',
        getUrl,
        getBody: () => input,
      });
    }
  }

  return jsonHttpRequester(opts);
};

/**
 * A terminating link that sends each call in its own HTTP request. It can
 * send `FormData` and binary inputs.
 * @see https://trpc.io/docs/client/links/httpLink
 */
export function httpLink<
  TRouter extends AnyRouter = AnyRouter,
  // captured so an inline link can declare whether it has one
  TTransformer = unknown,
>(
  opts: HTTPLinkOptions<TRouter['_def']['_config']['$types']> & {
    transformer?: TTransformer;
  },
): TRPCLink<
  TRouter,
  {
    // its callbacks may read the fields added to `OperationContext`
    context: AugmentedOperationContext;
    transformer: inferLinkTransformer<
      TRouter['_def']['_config']['$types'],
      TTransformer
    >;
  }
> {
  const resolvedOpts = resolveHTTPLinkOptions(opts);
  return () => {
    return (operationOpts) => {
      const { op } = operationOpts;
      return observable((observer) => {
        const { path, input, type } = op;
        /* istanbul ignore if -- @preserve */
        if (type === 'subscription') {
          throw new Error(
            'Subscriptions are unsupported by `httpLink` - use `httpSubscriptionLink` or `wsLink`',
          );
        }

        const ac = new AbortController();
        const { signal, cleanup } = raceAbortSignalsWithCleanup(
          op.signal,
          ac.signal,
        );
        let request: Promise<HTTPResult>;
        try {
          request = universalRequester({
            ...resolvedOpts,
            type,
            path,
            input,
            signal,
            headers() {
              if (!opts.headers) {
                return {};
              }
              if (typeof opts.headers === 'function') {
                return opts.headers({
                  op,
                });
              }
              return opts.headers;
            },
          });
        } catch (cause) {
          cleanup();
          throw cause;
        }
        let isDone = false;
        let meta: HTTPResult['meta'] | undefined = undefined;
        request
          .then((res) => {
            isDone = true;
            meta = res.meta;
            const transformed = transformResult(
              res.json,
              resolvedOpts.transformer.output,
            );

            if (!transformed.ok) {
              observer.error(
                TRPCClientError.from(transformed.error, {
                  meta,
                }),
              );
              return;
            }
            observer.next({
              context: res.meta,
              result: transformed.result,
            });
            observer.complete();
          })
          .catch((cause) => {
            isDone = true;
            observer.error(TRPCClientError.from(cause, { meta }));
          });

        return () => {
          if (!isDone) {
            ac.abort();
          }
          cleanup();
        };
      });
    };
  };
}
