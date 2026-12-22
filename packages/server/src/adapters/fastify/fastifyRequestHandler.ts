/**
 * If you're making an adapter for tRPC and looking at this file for reference, you should import types and functions from `@trpc/server` and `@trpc/server/http`
 *
 * @example
 * ```ts
 * import type { AnyTRPCRouter } from '@trpc/server'
 * import type { HTTPBaseHandlerOptions } from '@trpc/server/http'
 * ```
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
// @trpc/server
import { transformTRPCResponse, type AnyRouter } from '../../@trpc/server';
// @trpc/server/http
import {
  resolveResponse,
  type HTTPBaseHandlerOptions,
  type ResolveHTTPRequestOptionsContextFn,
} from '../../@trpc/server/http';
// @trpc/server/node-http
import type { NodeHTTPRequest } from '../node-http';
import {
  incomingMessageToRequest,
  internal_reportException,
  type NodeHTTPCreateContextOption,
} from '../node-http';
import { mergeVary } from '../node-http/writeResponse';

/** The options of the Fastify adapter's request handler. */
export type FastifyHandlerOptions<
  TRouter extends AnyRouter,
  TRequest extends FastifyRequest,
  TResponse extends FastifyReply,
> = HTTPBaseHandlerOptions<TRouter, TRequest> & {
  /**
   * The largest request body, in bytes. A larger one gets a
   * `PAYLOAD_TOO_LARGE` error. It applies to bodies tRPC streams:
   * `multipart/form-data` and `application/octet-stream`. JSON bodies are
   * read by Fastify, so limit them with Fastify's `bodyLimit`.
   */
  maxBodySize?: number;
} & NodeHTTPCreateContextOption<TRouter, TRequest, TResponse>;

export type FastifyRequestHandlerOptions<
  TRouter extends AnyRouter,
  TRequest extends FastifyRequest,
  TResponse extends FastifyReply,
> = FastifyHandlerOptions<TRouter, TRequest, TResponse> & {
  req: TRequest;
  res: TResponse;
  path: string;
};

/**
 * Handles one Fastify request for a router. `fastifyTRPCPlugin` uses it;
 * call it yourself to mount tRPC on your own route.
 */
export async function fastifyRequestHandler<
  TRouter extends AnyRouter,
  TRequest extends FastifyRequest,
  TResponse extends FastifyReply,
>(opts: FastifyRequestHandlerOptions<TRouter, TRequest, TResponse>) {
  const createContext: ResolveHTTPRequestOptionsContextFn<TRouter> = async (
    innerOpts,
  ) => {
    return await opts.createContext?.({
      ...opts,
      ...innerOpts,
    });
  };

  const incomingMessage: NodeHTTPRequest = opts.req.raw;

  // monkey-path body to the IncomingMessage
  if ('body' in opts.req) {
    incomingMessage.body = opts.req.body;
  }
  let req: Request;
  try {
    req = incomingMessageToRequest(incomingMessage, opts.res.raw, {
      maxBodySize: opts.maxBodySize ?? null,
    });
  } catch (cause) {
    // such as a `Host` header that `URL` can't parse. Fastify would answer 500
    // in its own error format, without calling `onError`
    const { status, shape } = internal_reportException(opts, cause);
    const transformed = transformTRPCResponse(opts.router._def._config, {
      error: shape,
    });
    await opts.res
      .status(status)
      .header('content-type', 'application/json')
      .send(JSON.stringify(transformed));
    return;
  }

  const res = await resolveResponse({
    ...opts,
    req,
    error: null,
    createContext,
    onError(o) {
      opts?.onError?.({
        ...o,
        req: opts.req,
      });
    },
  });

  // Fastify replaces a header the reply already has with the Response's, so
  // keep the `Vary: Origin` that a hook such as `@fastify/cors` set
  const vary = opts.res.getHeader('vary');
  if (vary !== undefined) {
    res.headers.set('vary', mergeVary(vary, res.headers.get('vary')));
  }

  await opts.res.send(withReplyStatus({ response: res, reply: opts.res }));
}

/**
 * Fastify sends a Response's status in place of the reply's, so keep a status
 * a procedure or middleware set on the reply, as the Node.js adapters do.
 */
function withReplyStatus(opts: { response: Response; reply: FastifyReply }) {
  const status = opts.reply.statusCode;
  // 200 is the reply's default, and a Response only takes 200 to 599
  if (status === 200 || status < 200 || status > 599) {
    return opts.response;
  }
  if (status === 204 || status === 205 || status === 304) {
    // these can't have a body: cancel it so that calls streaming into it stop,
    // and drop the chunked framing it would have been sent with
    opts.response.body?.cancel().catch(() => {
      // an errored body has already reported its failure
    });
    const headers = new Headers(opts.response.headers);
    headers.delete('transfer-encoding');
    return new Response(null, { status, headers });
  }
  return new Response(opts.response.body, {
    status,
    headers: opts.response.headers,
  });
}
