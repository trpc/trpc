import type {
  AnyClientTypes,
  CombinedDataTransformer,
  Maybe,
  PathSeparator,
  ProcedureType,
  TRPCAcceptHeader,
  TRPCResponse,
} from '@trpc/server/unstable-core-do-not-import';
import {
  createDeferred,
  isPromise,
  makeResource,
  procedurePathToURLPath,
  resolvePathSeparator,
} from '@trpc/server/unstable-core-do-not-import';
import { getFetch } from '../../getFetch';
import { throwIfAborted } from '../../internals/signals';
import type {
  FetchEsque,
  RequestInitEsque,
  ResponseEsque,
} from '../../internals/types';
import type { TransformerOptions } from '../../unstable-internals';
import { getTransformer } from '../../unstable-internals';
import type { HTTPHeaders } from '../types';

/**
 * The options every HTTP link takes.
 * @internal
 */
export type HTTPLinkBaseOptions<
  TRoot extends Pick<AnyClientTypes, 'transformer'>,
> = {
  /** The URL of your tRPC endpoint, such as `http://localhost:3000/trpc`. */
  url: string | URL;
  /**
   * The `fetch` to use, if not the global one.
   */
  fetch?: FetchEsque;
  /**
   * Sends every call as a POST, whatever its type. The server must set
   * `allowMethodOverride: true`.
   * @see https://trpc.io/docs/rpc#overriding-the-default-http-method
   */
  methodOverride?: 'POST';
  /**
   * The character between a procedure path's segments in URLs. Must match
   * the server's `pathSeparator`.
   * @default '.'
   * @see https://trpc.io/docs/rpc#path-separator
   */
  pathSeparator?: PathSeparator;
} & TransformerOptions<TRoot>;

export interface ResolvedHTTPLinkOptions {
  url: string;
  fetch?: FetchEsque;
  transformer: CombinedDataTransformer;
  methodOverride?: 'POST';
  pathSeparator: PathSeparator;
}

export function resolveHTTPLinkOptions(
  opts: HTTPLinkBaseOptions<AnyClientTypes>,
): ResolvedHTTPLinkOptions {
  return {
    url: opts.url.toString(),
    fetch: opts.fetch,
    transformer: getTransformer(opts.transformer),
    methodOverride: opts.methodOverride,
    pathSeparator: resolvePathSeparator(opts.pathSeparator),
  };
}

// https://github.com/trpc/trpc/pull/669
function arrayToDict(array: unknown[]) {
  const dict: Record<number, unknown> = {};
  for (let index = 0; index < array.length; index++) {
    const element = array[index];
    dict[index] = element;
  }
  return dict;
}

const METHOD = {
  query: 'GET',
  mutation: 'POST',
  subscription: 'PATCH',
} as const;

export interface HTTPResult {
  json: TRPCResponse;
  meta: {
    response: ResponseEsque;
    responseJSON?: unknown;
  };
}

type GetInputOptions = {
  transformer: CombinedDataTransformer;
} & ({ input: unknown } | { inputs: unknown[] });

export function getInput(opts: GetInputOptions) {
  return 'input' in opts
    ? opts.transformer.input.serialize(opts.input)
    : arrayToDict(
        opts.inputs.map((_input) => opts.transformer.input.serialize(_input)),
      );
}

export type HTTPBaseRequestOptions = GetInputOptions &
  ResolvedHTTPLinkOptions & {
    type: ProcedureType;
    path: string;
    signal: Maybe<AbortSignal>;
  };

type GetUrl = (opts: HTTPBaseRequestOptions) => string;
type GetBody = (opts: HTTPBaseRequestOptions) => RequestInitEsque['body'];

export type ContentOptions = {
  trpcAcceptHeader?: TRPCAcceptHeader;
  trpcAcceptHeaderKey?: 'trpc-accept' | 'accept';
  contentTypeHeader?: string;
  getUrl: GetUrl;
  getBody: GetBody;
};

export const getUrl: GetUrl = (opts) => {
  // Only the first '?' separates the path from the query.
  const queryIndex = opts.url.indexOf('?');
  const base = (
    queryIndex === -1 ? opts.url : opts.url.slice(0, queryIndex)
  ).replace(/\/$/, '');

  let url = base + '/' + procedurePathToURLPath(opts.path, opts.pathSeparator);
  const queryParts: string[] = [];

  if (queryIndex !== -1 && queryIndex + 1 < opts.url.length) {
    queryParts.push(opts.url.slice(queryIndex + 1));
  }
  if ('inputs' in opts) {
    queryParts.push('batch=1');
  }
  // a POST-overridden query sends its input in the body, so don't serialize
  // it here: the requester may send it as is, e.g. FormData
  if (
    (opts.type === 'query' || opts.type === 'subscription') &&
    opts.methodOverride !== 'POST'
  ) {
    const input = getInput(opts);
    if (input !== undefined) {
      queryParts.push(`input=${encodeURIComponent(JSON.stringify(input))}`);
    }
  }
  if (queryParts.length) {
    url += '?' + queryParts.join('&');
  }
  return url;
};

export const getBody: GetBody = (opts) => {
  if (opts.type === 'query' && opts.methodOverride !== 'POST') {
    return undefined;
  }
  const input = getInput(opts);
  return input !== undefined ? JSON.stringify(input) : undefined;
};

export type Requester = (
  opts: HTTPBaseRequestOptions & {
    headers: () => HTTPHeaders | Promise<HTTPHeaders>;
  },
) => Promise<HTTPResult>;

export const jsonHttpRequester: Requester = (opts) => {
  return httpRequest({
    ...opts,
    contentTypeHeader: 'application/json',
    getUrl,
    getBody,
  });
};

export type HTTPRequestOptions = ContentOptions &
  HTTPBaseRequestOptions & {
    headers: () => HTTPHeaders | Promise<HTTPHeaders>;
  };

async function getHeaders(opts: HTTPRequestOptions) {
  const { signal } = opts;
  const headers = opts.headers();
  if (!signal || !isPromise(headers)) {
    return headers;
  }

  const aborted = createDeferred<never>();
  const onAbort = () => aborted.reject(signal.reason);
  if (signal.aborted) {
    onAbort();
  } else {
    signal.addEventListener('abort', onAbort, { once: true });
  }
  using _cleanup = makeResource({}, () =>
    signal.removeEventListener('abort', onAbort),
  );
  return await Promise.race([aborted.promise, headers]);
}

export async function fetchHTTPResponse(opts: HTTPRequestOptions) {
  throwIfAborted(opts.signal);

  const url = opts.getUrl(opts);
  const body = opts.getBody(opts);
  const method = opts.methodOverride ?? METHOD[opts.type];
  const resolvedHeaders = await (async () => {
    const heads = await getHeaders(opts);
    if (Symbol.iterator in heads) {
      return Object.fromEntries(heads);
    }
    // `fetch` would send a header set to `undefined` as the string "undefined"
    return Object.fromEntries(
      Object.entries(heads).filter(([, value]) => value !== undefined),
    );
  })();
  // Header names are case-insensitive, so a `Content-Type` set by the caller
  // replaces ours instead of being sent alongside it
  const hasContentType = Object.keys(resolvedHeaders).some(
    (key) => key.toLowerCase() === 'content-type',
  );
  const headers = {
    ...(opts.contentTypeHeader && method !== 'GET' && !hasContentType
      ? { 'content-type': opts.contentTypeHeader }
      : {}),
    ...(opts.trpcAcceptHeader
      ? { [opts.trpcAcceptHeaderKey ?? 'trpc-accept']: opts.trpcAcceptHeader }
      : undefined),
    ...resolvedHeaders,
  };

  throwIfAborted(opts.signal);
  return getFetch(opts.fetch)(url, {
    method,
    signal: opts.signal,
    body,
    headers,
  });
}

export async function httpRequest(
  opts: HTTPRequestOptions,
): Promise<HTTPResult> {
  const meta = {} as HTTPResult['meta'];

  const res = await fetchHTTPResponse(opts);
  meta.response = res;

  const json = await res.json();

  meta.responseJSON = json;

  return {
    json: json as TRPCResponse,
    meta,
  };
}
