import { TRPCError } from '../error/TRPCError';
import type { ProcedureType } from '../procedure';
import { getProcedureAtPath, type AnyRouter } from '../router';
import { emptyObject, isObject, isPlainObject } from '../utils';
import { parseConnectionParamsFromString } from './parseConnectionParams';
import type { TRPCAcceptHeader, TRPCRequestInfo } from './types';

/**
 * Split a header value on `separator`, ignoring separators inside quoted
 * strings, where a comma or a semi-colon is part of a parameter value.
 */
function splitHeaderValue(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;

  for (let i = 0; i < value.length; i++) {
    const char = value[i];

    if (char === '"') {
      quoted = !quoted;
    } else if (quoted && char === '\\') {
      // a backslash escapes the next character inside a quoted string
      current += char;
      current += value[++i] ?? '';
      continue;
    } else if (!quoted && char === separator) {
      parts.push(current);
      current = '';
      continue;
    }

    current += char;
  }

  if (quoted) {
    // an unterminated quoted string would swallow the rest of the header, so
    // fall back to splitting the value as it is
    return value.split(separator);
  }

  parts.push(current);

  return parts;
}

export function getAcceptHeader(headers: Headers): TRPCAcceptHeader | null {
  const explicit = headers.get('trpc-accept') as TRPCAcceptHeader | null;
  if (explicit !== null) {
    return explicit;
  }

  const accept = headers.get('accept');
  if (accept === null) {
    return null;
  }

  const acceptsJsonl = splitHeaderValue(accept, ',').some((entry) => {
    // media types are case-insensitive, and an entry may carry parameters
    // @see https://www.rfc-editor.org/rfc/rfc9110#section-8.3.1
    const [mediaType, ...parameters] = splitHeaderValue(entry, ';');
    if (mediaType?.trim().toLowerCase() !== 'application/jsonl') {
      return false;
    }
    // a zero quality value means "not acceptable"
    // @see https://www.rfc-editor.org/rfc/rfc9110#section-12.4.2
    const q = parameters
      .map((parameter) => {
        const index = parameter.indexOf('=');
        return index === -1
          ? [parameter, '']
          : [parameter.slice(0, index), parameter.slice(index + 1)];
      })
      .find(([key]) => key?.trim().toLowerCase() === 'q')?.[1];

    // qvalue is "0" or "1", with at most three decimals
    // @see https://www.rfc-editor.org/rfc/rfc9110#section-12.4.2
    return (
      q === undefined ||
      (/^(0(\.\d{0,3})?|1(\.0{0,3})?)$/.test(q.trim()) && Number(q) > 0)
    );
  });

  return acceptsJsonl ? 'application/jsonl' : null;
}

export function getLastEventId(opts: {
  headers: Headers;
  searchParams: URLSearchParams;
}): string | null {
  return (
    opts.headers.get('last-event-id') ??
    opts.searchParams.get('lastEventId') ??
    opts.searchParams.get('Last-Event-Id')
  );
}

type GetRequestInfoOptions = {
  path: string;
  req: Request;
  url: URL | null;
  searchParams: URLSearchParams;
  headers: Headers;
  router: AnyRouter;
  maxBatchSize?: number;
};

type ContentTypeHandler = {
  isMatch: (opts: Request) => boolean;
  parse: (opts: GetRequestInfoOptions) => Promise<TRPCRequestInfo>;
};

/**
 * Memoize a function that takes no arguments
 * @internal
 */
function memo<TReturn>(fn: () => Promise<TReturn>) {
  let promise: Promise<TReturn> | null = null;
  const sym = Symbol.for('@trpc/server/http/memo');
  let value: TReturn | typeof sym = sym;
  return {
    /**
     * Lazily read the value
     */
    read: async (): Promise<TReturn> => {
      if (value !== sym) {
        return value;
      }

      // dedupes promises and catches errors
      promise ??= fn().catch((cause) => {
        if (cause instanceof TRPCError) {
          throw cause;
        }
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: cause instanceof Error ? cause.message : 'Invalid input',
          cause,
        });
      });

      value = await promise;
      promise = null;

      return value;
    },
    /**
     * Get an already stored result
     */
    result: (): TReturn | undefined => {
      return value !== sym ? value : undefined;
    },
  };
}

/**
 * Media types are case-insensitive
 * @see https://www.rfc-editor.org/rfc/rfc9110#section-8.3.1
 */
function hasContentType(req: Request, type: string) {
  const contentType = req.headers.get('content-type')?.toLowerCase();
  return contentType?.split(';', 1)[0]?.trim() === type;
}

const jsonContentTypeHandler: ContentTypeHandler = {
  isMatch(req) {
    return hasContentType(req, 'application/json');
  },
  async parse(opts) {
    const { req } = opts;
    const isBatchCall = opts.searchParams.get('batch') === '1';
    const maxBatchSize = opts.maxBatchSize;

    const paths = isBatchCall ? opts.path.split(',') : [opts.path];
    if (
      isBatchCall &&
      typeof maxBatchSize === 'number' &&
      paths.length > maxBatchSize
    ) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Batch call exceeds maximum size`,
      });
    }

    type InputRecord = Record<number, unknown>;
    const getInputs = memo(async (): Promise<InputRecord> => {
      let inputs: unknown = undefined;
      if (req.method === 'GET') {
        const queryInput = opts.searchParams.get('input');
        if (queryInput) {
          inputs = JSON.parse(queryInput);
        }
      } else {
        // `httpLink` sends no body when the input is `undefined`, so treat an
        // empty body like a GET without `?input=`
        const body = await req.text();
        if (body) {
          inputs = JSON.parse(body);
        }
      }
      if (inputs === undefined) {
        return emptyObject();
      }

      if (!isBatchCall) {
        const result: InputRecord = emptyObject();
        result[0] =
          opts.router._def._config.transformer.input.deserialize(inputs);
        return result;
      }

      if (!isObject(inputs)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: '"input" needs to be an object when doing a batch call',
        });
      }
      const acc: InputRecord = emptyObject();
      for (const index of paths.keys()) {
        const input = inputs[index];
        if (input !== undefined) {
          acc[index] =
            opts.router._def._config.transformer.input.deserialize(input);
        }
      }

      return acc;
    });

    const calls = await Promise.all(
      paths.map(
        async (path, index): Promise<TRPCRequestInfo['calls'][number]> => {
          const procedure = await getProcedureAtPath(opts.router, path);
          return {
            batchIndex: index,
            path,
            procedure,
            getRawInput: async () => {
              const inputs = await getInputs.read();
              let input = inputs[index];

              if (procedure?._def.type === 'subscription') {
                const lastEventId = getLastEventId(opts);

                if (lastEventId) {
                  if (isPlainObject(input)) {
                    input = {
                      ...input,
                      lastEventId: lastEventId,
                    };
                  } else {
                    input ??= {
                      lastEventId: lastEventId,
                    };
                  }
                }
              }
              return input;
            },
            result: () => {
              return getInputs.result()?.[index];
            },
          };
        },
      ),
    );

    const types = new Set(
      calls.map((call) => call.procedure?._def.type).filter(Boolean),
    );

    /* istanbul ignore if -- @preserve */
    if (types.size > 1) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Cannot mix procedure types in call: ${Array.from(types).join(
          ', ',
        )}`,
      });
    }
    const type: ProcedureType | 'unknown' =
      types.values().next().value ?? 'unknown';

    const connectionParamsStr = opts.searchParams.get('connectionParams');

    const info: TRPCRequestInfo = {
      isBatchCall,
      accept: getAcceptHeader(req.headers),
      calls,
      type,
      connectionParams:
        connectionParamsStr === null
          ? null
          : parseConnectionParamsFromString(connectionParamsStr),
      signal: req.signal,
      url: opts.url,
    };
    return info;
  },
};

const formDataContentTypeHandler: ContentTypeHandler = {
  isMatch(req) {
    return hasContentType(req, 'multipart/form-data');
  },
  async parse(opts) {
    const { req } = opts;
    if (req.method !== 'POST') {
      throw new TRPCError({
        code: 'METHOD_NOT_SUPPORTED',
        message:
          'Only POST requests are supported for multipart/form-data requests',
      });
    }
    const getInputs = memo(async () => {
      const fd = await req.formData();
      return fd;
    });
    const procedure = await getProcedureAtPath(opts.router, opts.path);
    return {
      accept: null,
      calls: [
        {
          batchIndex: 0,
          path: opts.path,
          getRawInput: getInputs.read,
          result: getInputs.result,
          procedure,
        },
      ],
      isBatchCall: false,
      type: 'mutation',
      connectionParams: null,
      signal: req.signal,
      url: opts.url,
    };
  },
};

const octetStreamContentTypeHandler: ContentTypeHandler = {
  isMatch(req) {
    return hasContentType(req, 'application/octet-stream');
  },
  async parse(opts) {
    const { req } = opts;
    if (req.method !== 'POST') {
      throw new TRPCError({
        code: 'METHOD_NOT_SUPPORTED',
        message:
          'Only POST requests are supported for application/octet-stream requests',
      });
    }
    const getInputs = memo(async () => {
      return req.body;
    });
    return {
      calls: [
        {
          batchIndex: 0,
          path: opts.path,
          getRawInput: getInputs.read,
          result: getInputs.result,
          procedure: await getProcedureAtPath(opts.router, opts.path),
        },
      ],
      isBatchCall: false,
      accept: null,
      type: 'mutation',
      connectionParams: null,
      signal: req.signal,
      url: opts.url,
    };
  },
};

const handlers = [
  jsonContentTypeHandler,
  formDataContentTypeHandler,
  octetStreamContentTypeHandler,
];

function getContentTypeHandler(req: Request): ContentTypeHandler {
  const handler = handlers.find((handler) => handler.isMatch(req));
  if (handler) {
    return handler;
  }

  if (!handler && req.method === 'GET') {
    // fallback to JSON for get requests so GET-requests can be opened in browser easily
    return jsonContentTypeHandler;
  }

  throw new TRPCError({
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: req.headers.has('content-type')
      ? `Unsupported content-type "${req.headers.get('content-type')}"`
      : 'Missing content-type header',
  });
}

export async function getRequestInfo(
  opts: GetRequestInfoOptions,
): Promise<TRPCRequestInfo> {
  const handler = getContentTypeHandler(opts.req);
  return await handler.parse(opts);
}
