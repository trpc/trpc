import type { Plugins } from '@hey-api/openapi-ts';
import type {
  TRPCCombinedDataTransformer,
  TRPCDataTransformer,
} from '@trpc/server';

/**
 * A tRPC data transformer, such as `superjson`.
 * @see https://trpc.io/docs/openapi#transformers
 */
export type DataTransformerOptions =
  | TRPCDataTransformer
  | TRPCCombinedDataTransformer;
/**
 * tRPC options for {@link configureTRPCHeyApiClient}.
 */
export interface TRPCHeyApiClientOptions {
  /**
   * The data transformer your tRPC server uses. Leave it out if the server
   * has none.
   * @see https://trpc.io/docs/openapi#with-a-transformer-superjson-devalue-etc
   */
  transformer?: DataTransformerOptions;
}

/**
 * The `~resolvers` type of the `@hey-api/typescript` plugin.
 */
export type HeyAPIResolvers = Plugins.HeyApiTypeScript.Resolvers;

/**
 * The config of a hey-api fetch client.
 */
export type HeyApiConfig = ReturnType<
  Plugins.HeyApiClientFetch.Client['getConfig']
>;

/**
 * The parts of a hey-api client config that tRPC sets.
 */
export type TRPCHeyApiClientConfig = Required<
  Pick<HeyApiConfig, 'querySerializer'>
> &
  Pick<HeyApiConfig, 'bodySerializer' | 'responseTransformer'>;

function resolveTransformer(
  transformer: DataTransformerOptions,
): TRPCCombinedDataTransformer {
  if ('input' in transformer) {
    return transformer;
  }
  return { input: transformer, output: transformer };
}

/**
 * Returns the `~resolvers` object for the `@hey-api/typescript` plugin.
 *
 * Maps `date` and `date-time` string formats to `Date` so that the
 * generated SDK uses `Date` instead of `string` for those fields.
 *
 * @example
 * ```ts
 * import { createClient } from '@hey-api/openapi-ts';
 * import { createTRPCHeyApiTypeResolvers } from '@trpc/openapi/heyapi';
 *
 * await createClient({
 *   plugins: [
 *     { name: '@hey-api/typescript', '~resolvers': createTRPCHeyApiTypeResolvers() },
 *   ],
 * });
 * ```
 *
 * @see https://trpc.io/docs/openapi#hey-api-typescript
 */
export function createTRPCHeyApiTypeResolvers(): HeyAPIResolvers {
  return {
    string(ctx) {
      if (ctx.schema.format === 'date-time' || ctx.schema.format === 'date') {
        return ctx.$.type('Date');
      }
      return undefined;
    },
    number(ctx) {
      if (ctx.schema.format === 'bigint') {
        return ctx.$.type('bigint');
      }
      return undefined;
    },
  };
}

/**
 * @internal - Prefer `configureTRPCHeyApiClient`
 */
export function createTRPCHeyApiClientConfig(opts?: TRPCHeyApiClientOptions) {
  const transformer = opts?.transformer
    ? resolveTransformer(opts.transformer)
    : undefined;

  return {
    querySerializer: (query: Record<string, unknown>) => {
      const params = new URLSearchParams();

      for (const [key, value] of Object.entries(query)) {
        if (value === undefined) {
          continue;
        }

        if (key === 'input' && transformer) {
          params.append(
            key,
            JSON.stringify(transformer.input.serialize(value)),
          );
        } else {
          params.append(key, JSON.stringify(value));
        }
      }

      return params.toString();
    },

    ...(transformer && {
      bodySerializer: (body: unknown) => {
        return JSON.stringify(transformer.input.serialize(body));
      },

      responseTransformer: async (data: unknown) => {
        if (!!data && typeof data === 'object' && 'result' in data) {
          const result = (data as any).result;
          if (!result.type || result.type === 'data') {
            result.data = transformer.output.deserialize(result.data);
          }
        }

        return data;
      },
    }),
  } as const satisfies TRPCHeyApiClientConfig;
}

/**
 * @internal - Prefer `configureTRPCHeyApiClient`
 */
export function createTRPCErrorInterceptor(
  transformerOpts: DataTransformerOptions,
) {
  const transformer = resolveTransformer(transformerOpts);
  return (error: unknown) => {
    if (!!error && typeof error === 'object' && 'error' in error) {
      (error as any).error = transformer.output.deserialize(
        (error as any).error,
      );
    }
    return error;
  };
}

const SSE_VALUE_KEY = '~trpc-sse-value';

interface SseEvent {
  event?: string;
  data?: string;
  id?: string;
  retry?: string;
}

type SseOutcome = { forward: string } | { fail: Error };

function parseSseEvent(block: string): SseEvent | null {
  const event: SseEvent = {};
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) {
      continue;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'data') {
      data.push(value);
    } else if (field === 'event' || field === 'id' || field === 'retry') {
      event[field] = value;
    }
  }
  if (data.length > 0) {
    event.data = data.join('\n');
  }
  return Object.keys(event).length > 0 ? event : null;
}

function resolveSseEvent(
  event: SseEvent,
  transformer: TRPCCombinedDataTransformer | undefined,
): SseOutcome {
  const name = event.event ?? 'message';
  if (name === 'serialized-error') {
    const serialized: unknown = JSON.parse(event.data ?? 'null');
    const error: unknown = transformer
      ? transformer.output.deserialize(serialized)
      : serialized;
    const message =
      !!error &&
      typeof error === 'object' &&
      'message' in error &&
      typeof error.message === 'string'
        ? error.message
        : 'The subscription failed';
    return { fail: new Error(message, { cause: { error } }) };
  }

  const lines: string[] = [];
  if (name !== 'message') {
    lines.push(`event: ${name}`);
  } else if (event.data !== undefined) {
    const value = `{${JSON.stringify(SSE_VALUE_KEY)}:[${event.data}]}`;
    lines.push(...value.split('\n').map((line) => `data: ${line}`));
  }
  if (event.id !== undefined) {
    lines.push(`id: ${event.id}`);
  }
  if (event.retry !== undefined) {
    lines.push(`retry: ${event.retry}`);
  }
  return { forward: `${lines.join('\n')}\n\n` };
}

function rewriteSseStream(
  body: ReadableStream<Uint8Array>,
  transformer: TRPCCombinedDataTransformer | undefined,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const outcomes: SseOutcome[] = [];
  let buffer = '';

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        let outcome = outcomes.shift();
        while (!outcome) {
          const chunk = await reader.read();
          const text =
            buffer + decoder.decode(chunk.value, { stream: !chunk.done });
          const held = !chunk.done && text.endsWith('\r') ? '\r' : '';
          const blocks = text
            .slice(0, text.length - held.length)
            .replace(/\r\n?/g, '\n')
            .split('\n\n');
          buffer = (blocks.pop() ?? '') + held;
          for (const block of blocks) {
            const event = parseSseEvent(block);
            if (event) {
              outcomes.push(resolveSseEvent(event, transformer));
            }
          }
          outcome = outcomes.shift();
          if (chunk.done && !outcome) {
            controller.close();
            return;
          }
        }

        if ('fail' in outcome) {
          controller.error(outcome.fail);
          await reader.cancel();
        } else {
          controller.enqueue(encoder.encode(outcome.forward));
        }
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    },
    { highWaterMark: 0 },
  );
}

function createSseFetch(
  baseFetch: HeyApiConfig['fetch'],
  transformer: TRPCCombinedDataTransformer | undefined,
): NonNullable<HeyApiConfig['fetch']> {
  return async (input, init) => {
    const response = await (baseFetch ?? globalThis.fetch)(input, init);
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.body || !contentType.startsWith('text/event-stream')) {
      return response;
    }
    return new Response(rewriteSseStream(response.body, transformer), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}

function isSseValue(data: unknown): data is Record<string, unknown[]> {
  if (!data || typeof data !== 'object') {
    return false;
  }
  const keys = Object.keys(data);
  return (
    keys.length === 1 &&
    keys[0] === SSE_VALUE_KEY &&
    Array.isArray((data as Record<string, unknown>)[SSE_VALUE_KEY])
  );
}

function setBodylessPostContentType(request: Request) {
  // Hey API drops Content-Type for empty bodies. tRPC still needs it to
  // recognize a JSON mutation with omitted input.
  if (
    request.method === 'POST' &&
    request.body === null &&
    !request.headers.has('content-type')
  ) {
    request.headers.set('content-type', 'application/json');
  }
  return request;
}

/**
 * Configures a hey-api client for use with a tRPC OpenAPI backend.
 *
 * Sets up querySerializer, bodySerializer, responseTransformer, and
 * an error interceptor (for transformer-based error deserialization)
 * in a single call.
 *
 * @example
 * ```ts
 * import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
 * import superjson from 'superjson';
 * import { client } from './generated/client.gen';
 *
 * configureTRPCHeyApiClient(client, {
 *   baseUrl: 'http://localhost:3000',
 *   transformer: superjson,
 * });
 * ```
 *
 * @see https://trpc.io/docs/openapi#with-a-transformer-superjson-devalue-etc
 */
export function configureTRPCHeyApiClient(
  client: Plugins.HeyApiClientFetch.Client,
  opts: TRPCHeyApiClientOptions &
    Omit<HeyApiConfig, keyof TRPCHeyApiClientConfig>,
) {
  const { transformer, fetch: baseFetch, ...heyConfig } = opts;
  const trpcConfig = createTRPCHeyApiClientConfig({ transformer });
  const resolved = transformer && resolveTransformer(transformer);

  client.setConfig({
    ...heyConfig,
    ...trpcConfig,
    fetch: createSseFetch(baseFetch, resolved),
    responseTransformer: async (data: unknown) => {
      if (isSseValue(data)) {
        const values = data[SSE_VALUE_KEY] ?? [];
        return values.length > 0 && resolved
          ? resolved.output.deserialize(values[0])
          : values[0];
      }
      return trpcConfig.responseTransformer
        ? trpcConfig.responseTransformer(data)
        : data;
    },
  });

  if (!client.interceptors.request.exists(setBodylessPostContentType)) {
    client.interceptors.request.use(setBodylessPostContentType);
  }

  if (transformer) {
    client.interceptors.error.use(createTRPCErrorInterceptor(transformer));
  }
}
