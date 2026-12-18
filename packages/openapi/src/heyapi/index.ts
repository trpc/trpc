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

const errorInterceptors = new WeakMap<
  Plugins.HeyApiClientFetch.Client,
  ReturnType<typeof createTRPCErrorInterceptor>
>();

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
  const { transformer, ...heyConfig } = opts;
  const trpcConfig = createTRPCHeyApiClientConfig({ transformer });

  client.setConfig({ ...heyConfig, ...trpcConfig });

  if (!client.interceptors.request.exists(setBodylessPostContentType)) {
    client.interceptors.request.use(setBodylessPostContentType);
  }

  const previous = errorInterceptors.get(client);
  if (transformer) {
    const next = createTRPCErrorInterceptor(transformer);
    if (
      !previous ||
      client.interceptors.error.update(previous, next) === false
    ) {
      client.interceptors.error.use(next);
    }
    errorInterceptors.set(client, next);
  } else if (previous) {
    client.interceptors.error.eject(previous);
    errorInterceptors.delete(client);
  }
}
