import { initTRPC } from '@trpc/server';
import { z } from 'zod';
import type { Document, SchemaObject } from '../../src/types';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { t } from '../harness/trpc';

class RateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super('Too many requests');
  }
}

class ConflictError extends Error {
  constructor(public readonly conflictsWith: string) {
    super('Conflict');
  }
}

type JsonRpcCode =
  | -32700
  | -32603
  | -32600
  | -32099
  | -32029
  | -32028
  | -32022
  | -32015
  | -32013
  | -32012
  | -32009
  | -32008
  | -32005
  | -32004
  | -32003
  | -32002
  | -32001;

type ErrorCodeName =
  | 'BAD_GATEWAY'
  | 'BAD_REQUEST'
  | 'CLIENT_CLOSED_REQUEST'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'GATEWAY_TIMEOUT'
  | 'INTERNAL_SERVER_ERROR'
  | 'METHOD_NOT_SUPPORTED'
  | 'NOT_FOUND'
  | 'NOT_IMPLEMENTED'
  | 'PARSE_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'PAYMENT_REQUIRED'
  | 'PRECONDITION_FAILED'
  | 'PRECONDITION_REQUIRED'
  | 'SERVICE_UNAVAILABLE'
  | 'TIMEOUT'
  | 'TOO_MANY_REQUESTS'
  | 'UNAUTHORIZED'
  | 'UNPROCESSABLE_CONTENT'
  | 'UNSUPPORTED_MEDIA_TYPE';

type DefaultErrorData = {
  code: ErrorCodeName;
  httpStatus: number;
  path?: string;
  stack?: string;
};

type DefaultErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: DefaultErrorData;
};

type RequestIdErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: {
    code: ErrorCodeName;
    httpStatus: number;
    path?: string;
    stack?: string;
    requestId: string;
  };
};

type RateLimitErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: {
    code: ErrorCodeName;
    httpStatus: number;
    path?: string;
    stack?: string;
    kind: 'RATE_LIMIT';
    retryAfterMs: number;
  };
};

type ConflictErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: {
    code: ErrorCodeName;
    httpStatus: number;
    path?: string;
    stack?: string;
    kind: 'CONFLICT';
    conflictsWith: string;
  };
};

type OptionalRetryErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: {
    code: ErrorCodeName;
    httpStatus: number;
    path?: string;
    stack?: string;
    retryAfterMs?: number;
  };
};

type KeywordNamedErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: {
    code: ErrorCodeName;
    httpStatus: number;
    path?: string;
    stack?: string;
    description?: string;
    $ref?: string;
  };
};

class SharedError extends Error {}

type SharedLeaf = { id: string; payload: any } | { id: 'ok' };
type Shared = { value: SharedLeaf };

type SharedOutput = { value: { id: string; payload?: unknown } | { id: 'ok' } };

type SharedErrorShape = {
  message: string;
  code: JsonRpcCode;
  data: {
    code: ErrorCodeName;
    httpStatus: number;
    path?: string;
    stack?: string;
    shared: SharedOutput;
  };
};

const jsonRpcCodeSchema: SchemaObject = {
  type: 'number',
  enum: [
    -32700, -32603, -32600, -32099, -32029, -32028, -32022, -32015, -32013,
    -32012, -32009, -32008, -32005, -32004, -32003, -32002, -32001,
  ],
  description: 'A JSON-RPC 2.0 error code tRPC sends, such as `-32004`.',
};

const baseErrorDataProperties: Record<string, SchemaObject> = {
  code: {
    type: 'string',
    enum: [
      'BAD_GATEWAY',
      'BAD_REQUEST',
      'CLIENT_CLOSED_REQUEST',
      'CONFLICT',
      'FORBIDDEN',
      'GATEWAY_TIMEOUT',
      'INTERNAL_SERVER_ERROR',
      'METHOD_NOT_SUPPORTED',
      'NOT_FOUND',
      'NOT_IMPLEMENTED',
      'PARSE_ERROR',
      'PAYLOAD_TOO_LARGE',
      'PAYMENT_REQUIRED',
      'PRECONDITION_FAILED',
      'PRECONDITION_REQUIRED',
      'SERVICE_UNAVAILABLE',
      'TIMEOUT',
      'TOO_MANY_REQUESTS',
      'UNAUTHORIZED',
      'UNPROCESSABLE_CONTENT',
      'UNSUPPORTED_MEDIA_TYPE',
    ],
  },
  httpStatus: { type: 'number' },
  path: {
    type: 'string',
    description: 'The path of the procedure that threw.',
  },
  stack: {
    type: 'string',
    description: "The error's stack trace, only when `isDev` is set.",
  },
};

function errorShapeSchema(data: SchemaObject): SchemaObject {
  return {
    type: 'object',
    properties: {
      message: { type: 'string' },
      code: jsonRpcCodeSchema,
      data,
    },
    required: ['message', 'code', 'data'],
    additionalProperties: false,
  };
}

function errorResponse(error: SchemaObject) {
  return {
    description: 'Error response',
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: { error },
          required: ['error'],
        },
      },
    },
  };
}

const defaultErrorDataSchema: SchemaObject = {
  type: 'object',
  properties: baseErrorDataProperties,
  required: ['code', 'httpStatus'],
  additionalProperties: false,
};

const defaultErrorShapeSchema = errorShapeSchema({
  $ref: '#/components/schemas/DefaultErrorData',
});

const requestIdErrorShapeSchema = errorShapeSchema({
  type: 'object',
  properties: { ...baseErrorDataProperties, requestId: { type: 'string' } },
  required: ['code', 'httpStatus', 'requestId'],
  additionalProperties: false,
});

const rateLimitErrorShapeSchema = errorShapeSchema({
  type: 'object',
  properties: {
    ...baseErrorDataProperties,
    kind: { type: 'string', const: 'RATE_LIMIT' },
    retryAfterMs: { type: 'number' },
  },
  required: ['code', 'httpStatus', 'kind', 'retryAfterMs'],
  additionalProperties: false,
});

const conflictErrorShapeSchema = errorShapeSchema({
  type: 'object',
  properties: {
    ...baseErrorDataProperties,
    kind: { type: 'string', const: 'CONFLICT' },
    conflictsWith: { type: 'string' },
  },
  required: ['code', 'httpStatus', 'kind', 'conflictsWith'],
  additionalProperties: false,
});

const optionalRetryErrorShapeSchema = errorShapeSchema({
  type: 'object',
  properties: {
    ...baseErrorDataProperties,
    retryAfterMs: { type: 'number' },
  },
  required: ['code', 'httpStatus'],
  additionalProperties: false,
});

const keywordNamedErrorShapeSchema = errorShapeSchema({
  type: 'object',
  properties: {
    ...baseErrorDataProperties,
    description: { type: 'string' },
    $ref: { type: 'string' },
  },
  required: ['code', 'httpStatus'],
  additionalProperties: false,
});

const sharedErrorRef = { $ref: '#/components/responses/Error' };

function operationDescriptions(
  doc: Document,
): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(doc.paths ?? {}).map(([route, item]) => [
      route,
      (item?.get ?? item?.post)?.description,
    ]),
  );
}

const withRequestId = initTRPC.create({
  errorFormatter(opts) {
    return {
      ...opts.shape,
      data: {
        ...opts.shape.data,
        requestId: 'req_1',
      },
    };
  },
});

describe('router-wide error formatter', () => {
  it('points every operation at a shared Error response built from DefaultErrorShape', async () => {
    const router = t.router({
      simpleQuery: t.procedure.query(() => 42),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      simpleQuery: { input: void; output: number };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      SimpleQueryError: { error: DefaultErrorShape };
      DefaultErrorShape: DefaultErrorShape;
      DefaultErrorData: DefaultErrorData;
    }>();

    expect(doc.paths?.['/simpleQuery']?.get?.responses?.['default']).toEqual(
      sharedErrorRef,
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
    });
    expect(doc.components?.schemas).toEqual({
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
    });
  });

  it("documents a custom errorFormatter's shape in the shared Error response", async () => {
    const tWithZodError = initTRPC.create({
      errorFormatter(opts) {
        const { shape } = opts;
        return {
          ...shape,
          data: {
            ...shape.data,
            zodError:
              opts.error.code === 'BAD_REQUEST'
                ? ((
                    opts.error.cause as {
                      issues?: Array<{
                        message: string;
                        path: Array<string | number>;
                      }>;
                    }
                  )?.issues ?? null)
                : null,
          },
        };
      },
    });
    const router = tWithZodError.router({
      hello: tWithZodError.procedure
        .input(z.object({ name: z.string() }))
        .query(({ input }) => `Hello ${input.name}`),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      hello: { input: { name: string }; output: string };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      HelloError: {
        error: {
          message: string;
          code: JsonRpcCode;
          data: {
            code: ErrorCodeName;
            httpStatus: number;
            path?: string;
            stack?: string;
            zodError: Array<{
              message: string;
              path: Array<string | number>;
            }> | null;
          };
        };
      };
    }>();

    expect(doc.paths?.['/hello']?.get?.responses?.['default']).toEqual(
      sharedErrorRef,
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(
        errorShapeSchema({
          type: 'object',
          properties: {
            ...baseErrorDataProperties,
            zodError: {
              oneOf: [
                {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      message: { type: 'string' },
                      path: {
                        type: 'array',
                        items: { type: ['string', 'number'] },
                      },
                    },
                    required: ['message', 'path'],
                    additionalProperties: false,
                  },
                },
                { type: 'null' },
              ],
            },
          },
          required: ['code', 'httpStatus', 'zodError'],
          additionalProperties: false,
        }),
      ),
    });
    expect(doc.components?.schemas).toBeUndefined();
  });
});

describe('procedure .errors() handlers', () => {
  it('keeps the shared Error response, with the router formatter fields, for a procedure without .errors()', async () => {
    const router = withRequestId.router({
      plain: withRequestId.procedure
        .input(z.object({ name: z.string() }))
        .query(({ input }) => `Hello ${input.name}`),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      plain: { input: { name: string }; output: string };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      PlainError: { error: RequestIdErrorShape };
    }>();

    expect(doc.paths?.['/plain']?.get?.responses?.['default']).toEqual(
      sharedErrorRef,
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
    });
    expect(doc.components?.schemas).toBeUndefined();
  });

  it("unions the router-wide shape with a procedure's own .errors() shape", async () => {
    const router = withRequestId.router({
      limited: withRequestId.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      limited: { input: { message: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      LimitedErrorShape: RequestIdErrorShape | RateLimitErrorShape;
      LimitedError: { error: RequestIdErrorShape | RateLimitErrorShape };
    }>();

    expect(doc.paths?.['/limited']?.post?.responses?.['default']).toEqual({
      $ref: '#/components/responses/LimitedError',
    });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
      LimitedError: errorResponse({
        $ref: '#/components/schemas/LimitedErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      LimitedErrorShape: {
        oneOf: [requestIdErrorShapeSchema, rateLimitErrorShapeSchema],
      },
    });
  });

  it('unions every shape in a chain of .errors() handlers', async () => {
    const router = withRequestId.router({
      chained: withRequestId.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .errors((opts) => {
          if (opts.error.cause instanceof ConflictError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'CONFLICT' as const,
                conflictsWith: opts.error.cause.conflictsWith,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      chained: { input: { message: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      ChainedErrorShape:
        | RequestIdErrorShape
        | RateLimitErrorShape
        | ConflictErrorShape;
      ChainedError: {
        error: RequestIdErrorShape | RateLimitErrorShape | ConflictErrorShape;
      };
    }>();

    expect(doc.paths?.['/chained']?.post?.responses?.['default']).toEqual({
      $ref: '#/components/responses/ChainedError',
    });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
      ChainedError: errorResponse({
        $ref: '#/components/schemas/ChainedErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      ChainedErrorShape: {
        oneOf: [
          requestIdErrorShapeSchema,
          rateLimitErrorShapeSchema,
          conflictErrorShapeSchema,
        ],
      },
    });
  });

  it('collapses chained handlers that declare the same shape', async () => {
    const router = withRequestId.router({
      chainedDuplicate: withRequestId.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      chainedDuplicate: {
        input: { message: string };
        output: { ok: boolean };
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      ChainedDuplicateErrorShape: RequestIdErrorShape | RateLimitErrorShape;
      ChainedDuplicateError: {
        error: RequestIdErrorShape | RateLimitErrorShape;
      };
    }>();

    expect(
      doc.paths?.['/chainedDuplicate']?.post?.responses?.['default'],
    ).toEqual({ $ref: '#/components/responses/ChainedDuplicateError' });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
      ChainedDuplicateError: errorResponse({
        $ref: '#/components/schemas/ChainedDuplicateErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      ChainedDuplicateErrorShape: {
        oneOf: [requestIdErrorShapeSchema, rateLimitErrorShapeSchema],
      },
    });
  });

  it('treats one handler returning several shapes like a chain', async () => {
    const router = withRequestId.router({
      multiShape: withRequestId.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          if (opts.error.cause instanceof ConflictError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'CONFLICT' as const,
                conflictsWith: opts.error.cause.conflictsWith,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      multiShape: { input: { message: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      MultiShapeErrorShape:
        | RequestIdErrorShape
        | RateLimitErrorShape
        | ConflictErrorShape;
      MultiShapeError: {
        error: RequestIdErrorShape | RateLimitErrorShape | ConflictErrorShape;
      };
    }>();

    expect(doc.paths?.['/multiShape']?.post?.responses?.['default']).toEqual({
      $ref: '#/components/responses/MultiShapeError',
    });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
      MultiShapeError: errorResponse({
        $ref: '#/components/schemas/MultiShapeErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      MultiShapeErrorShape: {
        oneOf: [
          requestIdErrorShapeSchema,
          rateLimitErrorShapeSchema,
          conflictErrorShapeSchema,
        ],
      },
    });
  });

  it('keeps the shared Error response when a handler never claims an error', async () => {
    const router = withRequestId.router({
      neverClaims: withRequestId.procedure
        .errors(() => undefined)
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      neverClaims: { input: { message: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      NeverClaimsError: { error: RequestIdErrorShape };
    }>();

    expect(doc.paths?.['/neverClaims']?.post?.responses?.['default']).toEqual(
      sharedErrorRef,
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
    });
    expect(doc.components?.schemas).toBeUndefined();
  });

  it('gives each distinct error shape one response component referenced by every procedure that raises it', async () => {
    const rateLimited = withRequestId.procedure.errors((opts) => {
      if (opts.error.cause instanceof RateLimitError) {
        return {
          ...opts.shape,
          data: {
            ...opts.shape.data,
            kind: 'RATE_LIMIT' as const,
            retryAfterMs: opts.error.cause.retryAfterMs,
          },
        };
      }
      return undefined;
    });
    const router = withRequestId.router({
      /** Uses the router-wide error shape only */
      plain: withRequestId.procedure
        .input(z.object({ name: z.string() }))
        .query(({ input }) => `Hello ${input.name}`),
      /** Can additionally fail with a rate-limit error */
      limited: rateLimited
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
      /** Two chained `.errors()` handlers, each with their own shape */
      chained: rateLimited
        .errors((opts) => {
          if (opts.error.cause instanceof ConflictError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'CONFLICT' as const,
                conflictsWith: opts.error.cause.conflictsWith,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
      /** Chained handlers that declare the *same* shape */
      chainedDuplicate: rateLimited
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
      /** A handler that never claims an error - stays on the router-wide shape */
      neverClaims: withRequestId.procedure
        .errors(() => undefined)
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
      /** A single handler that can return either of two shapes */
      multiShape: withRequestId.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          if (opts.error.cause instanceof ConflictError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'CONFLICT' as const,
                conflictsWith: opts.error.cause.conflictsWith,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    expect(operationDescriptions(doc)).toEqual({
      '/plain': 'Uses the router-wide error shape only',
      '/limited': 'Can additionally fail with a rate-limit error',
      '/chained': 'Two chained `.errors()` handlers, each with their own shape',
      '/chainedDuplicate': 'Chained handlers that declare the *same* shape',
      '/neverClaims':
        'A handler that never claims an error - stays on the router-wide shape',
      '/multiShape': 'A single handler that can return either of two shapes',
    });
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      plain: { input: { name: string }; output: string };
      limited: { input: { message: string }; output: { ok: boolean } };
      chained: { input: { message: string }; output: { ok: boolean } };
      chainedDuplicate: {
        input: { message: string };
        output: { ok: boolean };
      };
      neverClaims: { input: { message: string }; output: { ok: boolean } };
      multiShape: { input: { message: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      PlainError: { error: RequestIdErrorShape };
      NeverClaimsError: { error: RequestIdErrorShape };
      LimitedError: { error: RequestIdErrorShape | RateLimitErrorShape };
      ChainedDuplicateError: {
        error: RequestIdErrorShape | RateLimitErrorShape;
      };
      ChainedError: {
        error: RequestIdErrorShape | RateLimitErrorShape | ConflictErrorShape;
      };
      MultiShapeError: {
        error: RequestIdErrorShape | RateLimitErrorShape | ConflictErrorShape;
      };
    }>();

    expect({
      plain: doc.paths?.['/plain']?.get?.responses?.['default'],
      limited: doc.paths?.['/limited']?.post?.responses?.['default'],
      chained: doc.paths?.['/chained']?.post?.responses?.['default'],
      chainedDuplicate:
        doc.paths?.['/chainedDuplicate']?.post?.responses?.['default'],
      neverClaims: doc.paths?.['/neverClaims']?.post?.responses?.['default'],
      multiShape: doc.paths?.['/multiShape']?.post?.responses?.['default'],
    }).toEqual({
      plain: sharedErrorRef,
      limited: { $ref: '#/components/responses/LimitedError' },
      chained: { $ref: '#/components/responses/ChainedError' },
      chainedDuplicate: { $ref: '#/components/responses/LimitedError' },
      neverClaims: sharedErrorRef,
      multiShape: { $ref: '#/components/responses/ChainedError' },
    });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse(requestIdErrorShapeSchema),
      LimitedError: errorResponse({
        $ref: '#/components/schemas/LimitedErrorShape',
      }),
      ChainedError: errorResponse({
        $ref: '#/components/schemas/ChainedErrorShape',
      }),
    });
    expect(Object.keys(doc.components?.responses ?? {})).toEqual([
      'Error',
      'LimitedError',
      'ChainedError',
    ]);
    expect(doc.components?.schemas).toEqual({
      LimitedErrorShape: {
        oneOf: [requestIdErrorShapeSchema, rateLimitErrorShapeSchema],
      },
      ChainedErrorShape: {
        oneOf: [
          requestIdErrorShapeSchema,
          rateLimitErrorShapeSchema,
          conflictErrorShapeSchema,
        ],
      },
    });
  });
});

describe('procedure .errors() handlers with the default error formatter', () => {
  it('keeps the shared Error response for a procedure without .errors() under the default formatter', async () => {
    const router = t.router({
      plain: t.procedure
        .input(z.object({ name: z.string() }))
        .query(({ input }) => `Hello ${input.name}`),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      plain: { input: { name: string }; output: string };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      PlainError: { error: DefaultErrorShape };
    }>();

    expect(doc.paths?.['/plain']?.get?.responses?.['default']).toEqual(
      sharedErrorRef,
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
    });
    expect(doc.components?.schemas).toEqual({
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
    });
  });

  it('gives a procedure with .errors() its own response under the default formatter', async () => {
    const router = t.router({
      limited: t.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                kind: 'RATE_LIMIT' as const,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      limited: { input: { message: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      LimitedErrorShape: DefaultErrorShape | RateLimitErrorShape;
      LimitedError: { error: DefaultErrorShape | RateLimitErrorShape };
    }>();

    expect(doc.paths?.['/limited']?.post?.responses?.['default']).toEqual({
      $ref: '#/components/responses/LimitedError',
    });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
      LimitedError: errorResponse({
        $ref: '#/components/schemas/LimitedErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      LimitedErrorShape: {
        oneOf: [
          { $ref: '#/components/schemas/DefaultErrorShape' },
          rateLimitErrorShapeSchema,
        ],
      },
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
    });
  });

  it('collapses a handler shape that renders like the router-wide one', async () => {
    const router = t.router({
      sanitized: t.procedure
        .errors((opts) => {
          if (opts.error.code === 'INTERNAL_SERVER_ERROR') {
            return { ...opts.shape, message: 'Internal error' };
          }
          return undefined;
        })
        .input(z.object({ id: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      sanitized: { input: { id: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      SanitizedError: { error: DefaultErrorShape };
    }>();

    expect(doc.paths?.['/sanitized']?.post?.responses?.['default']).toEqual(
      sharedErrorRef,
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
    });
    expect(doc.components?.schemas).toEqual({
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
    });
  });

  it('keeps a handler shape that only adds an optional field', async () => {
    const router = t.router({
      optionalExtra: t.procedure
        .errors((opts) => {
          const { cause } = opts.error;
          return {
            ...opts.shape,
            data: {
              ...opts.shape.data,
              ...(cause instanceof RateLimitError
                ? { retryAfterMs: cause.retryAfterMs }
                : {}),
            },
          };
        })
        .input(z.object({ id: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      optionalExtra: { input: { id: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      OptionalExtraErrorShape: DefaultErrorShape | OptionalRetryErrorShape;
    }>();

    expect(doc.paths?.['/optionalExtra']?.post?.responses?.['default']).toEqual(
      { $ref: '#/components/responses/OptionalExtraError' },
    );
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
      OptionalExtraError: errorResponse({
        $ref: '#/components/schemas/OptionalExtraErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      OptionalExtraErrorShape: {
        anyOf: [
          { $ref: '#/components/schemas/DefaultErrorShape' },
          optionalRetryErrorShapeSchema,
        ],
      },
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
    });
  });

  it('keeps added error data fields named like JSON Schema keywords', async () => {
    const router = t.router({
      keywordNamedExtra: t.procedure
        .errors((opts) => {
          const { cause } = opts.error;
          return {
            ...opts.shape,
            data: {
              ...opts.shape.data,
              ...(cause instanceof RateLimitError
                ? { description: cause.message, $ref: cause.message }
                : {}),
            },
          };
        })
        .input(z.object({ id: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      keywordNamedExtra: { input: { id: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      KeywordNamedExtraErrorShape: DefaultErrorShape | KeywordNamedErrorShape;
    }>();

    expect(
      doc.paths?.['/keywordNamedExtra']?.post?.responses?.['default'],
    ).toEqual({ $ref: '#/components/responses/KeywordNamedExtraError' });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
      KeywordNamedExtraError: errorResponse({
        $ref: '#/components/schemas/KeywordNamedExtraErrorShape',
      }),
    });
    expect(doc.components?.schemas).toEqual({
      KeywordNamedExtraErrorShape: {
        anyOf: [
          { $ref: '#/components/schemas/DefaultErrorShape' },
          keywordNamedErrorShapeSchema,
        ],
      },
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
    });
  });

  it('gives each distinct error shape one response component that shares DefaultErrorShape under the default formatter', async () => {
    const rateLimited = t.procedure.errors((opts) => {
      if (opts.error.cause instanceof RateLimitError) {
        return {
          ...opts.shape,
          data: {
            ...opts.shape.data,
            kind: 'RATE_LIMIT' as const,
            retryAfterMs: opts.error.cause.retryAfterMs,
          },
        };
      }
      return undefined;
    });
    /** Rewrites the message but keeps the router-wide shape's keys */
    const sanitized = t.procedure.errors((opts) => {
      if (opts.error.code === 'INTERNAL_SERVER_ERROR') {
        return { ...opts.shape, message: 'Internal error' };
      }
      return undefined;
    });
    /** Adds an optional field, which the router-wide shape doesn't have */
    const optionalExtra = t.procedure.errors((opts) => {
      const { cause } = opts.error;
      return {
        ...opts.shape,
        data: {
          ...opts.shape.data,
          ...(cause instanceof RateLimitError
            ? { retryAfterMs: cause.retryAfterMs }
            : {}),
        },
      };
    });
    /** Adds optional fields whose names are also JSON Schema keywords */
    const keywordNamedExtra = t.procedure.errors((opts) => {
      const { cause } = opts.error;
      return {
        ...opts.shape,
        data: {
          ...opts.shape.data,
          ...(cause instanceof RateLimitError
            ? { description: cause.message, $ref: cause.message }
            : {}),
        },
      };
    });
    const router = t.router({
      /** Uses the router-wide error shape only */
      plain: t.procedure
        .input(z.object({ name: z.string() }))
        .query(({ input }) => `Hello ${input.name}`),
      /** Can additionally fail with a rate-limit error */
      limited: rateLimited
        .input(z.object({ message: z.string() }))
        .mutation(() => ({ ok: true })),
      /** Its handler's shape is the router-wide one with a different message */
      sanitized: sanitized
        .input(z.object({ id: z.string() }))
        .mutation(() => ({ ok: true })),
      /** Its handler's shape adds an optional `retryAfterMs` */
      optionalExtra: optionalExtra
        .input(z.object({ id: z.string() }))
        .mutation(() => ({ ok: true })),
      /** Its handler's shape adds optional `description` and `$ref` fields */
      keywordNamedExtra: keywordNamedExtra
        .input(z.object({ id: z.string() }))
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router);
    expect(operationDescriptions(doc)).toEqual({
      '/plain': 'Uses the router-wide error shape only',
      '/limited': 'Can additionally fail with a rate-limit error',
      '/sanitized':
        "Its handler's shape is the router-wide one with a different message",
      '/optionalExtra': "Its handler's shape adds an optional `retryAfterMs`",
      '/keywordNamedExtra':
        "Its handler's shape adds optional `description` and `$ref` fields",
    });
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      plain: { input: { name: string }; output: string };
      limited: { input: { message: string }; output: { ok: boolean } };
      sanitized: { input: { id: string }; output: { ok: boolean } };
      optionalExtra: { input: { id: string }; output: { ok: boolean } };
      keywordNamedExtra: { input: { id: string }; output: { ok: boolean } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      PlainError: { error: DefaultErrorShape };
      SanitizedError: { error: DefaultErrorShape };
      LimitedError: { error: DefaultErrorShape | RateLimitErrorShape };
      OptionalExtraError: {
        error: DefaultErrorShape | OptionalRetryErrorShape;
      };
      KeywordNamedExtraError: {
        error: DefaultErrorShape | KeywordNamedErrorShape;
      };
      DefaultErrorShape: DefaultErrorShape;
      DefaultErrorData: DefaultErrorData;
    }>();

    expect({
      plain: doc.paths?.['/plain']?.get?.responses?.['default'],
      limited: doc.paths?.['/limited']?.post?.responses?.['default'],
      sanitized: doc.paths?.['/sanitized']?.post?.responses?.['default'],
      optionalExtra:
        doc.paths?.['/optionalExtra']?.post?.responses?.['default'],
      keywordNamedExtra:
        doc.paths?.['/keywordNamedExtra']?.post?.responses?.['default'],
    }).toEqual({
      plain: sharedErrorRef,
      limited: { $ref: '#/components/responses/LimitedError' },
      sanitized: sharedErrorRef,
      optionalExtra: { $ref: '#/components/responses/OptionalExtraError' },
      keywordNamedExtra: {
        $ref: '#/components/responses/KeywordNamedExtraError',
      },
    });
    expect(doc.components?.responses).toEqual({
      Error: errorResponse({ $ref: '#/components/schemas/DefaultErrorShape' }),
      LimitedError: errorResponse({
        $ref: '#/components/schemas/LimitedErrorShape',
      }),
      OptionalExtraError: errorResponse({
        $ref: '#/components/schemas/OptionalExtraErrorShape',
      }),
      KeywordNamedExtraError: errorResponse({
        $ref: '#/components/schemas/KeywordNamedExtraErrorShape',
      }),
    });
    expect(Object.keys(doc.components?.responses ?? {})).toEqual([
      'Error',
      'LimitedError',
      'OptionalExtraError',
      'KeywordNamedExtraError',
    ]);
    expect(doc.components?.schemas).toEqual({
      DefaultErrorShape: defaultErrorShapeSchema,
      DefaultErrorData: defaultErrorDataSchema,
      LimitedErrorShape: {
        oneOf: [
          { $ref: '#/components/schemas/DefaultErrorShape' },
          rateLimitErrorShapeSchema,
        ],
      },
      OptionalExtraErrorShape: {
        anyOf: [
          { $ref: '#/components/schemas/DefaultErrorShape' },
          optionalRetryErrorShapeSchema,
        ],
      },
      KeywordNamedExtraErrorShape: {
        anyOf: [
          { $ref: '#/components/schemas/DefaultErrorShape' },
          keywordNamedErrorShapeSchema,
        ],
      },
    });
  });

  it('uses anyOf for an overlapping union in an error shape converted before the query response', async () => {
    const withShared = t.procedure.errors((opts) => {
      if (opts.error.cause instanceof SharedError) {
        const shared: Shared = { value: { id: 'ok' } };
        return {
          ...opts.shape,
          data: {
            ...opts.shape.data,
            shared,
          },
        };
      }
      return undefined;
    });
    const doc = await generateOpenApiDoc(
      t.router({
        withError: withShared
          .input(z.object({}))
          .mutation(() => ({ ok: true })),
        throwsShared: withShared.input(z.object({})).mutation(() => {
          throw new SharedError('shared');
        }),
        queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /withError": {
          "input": { "type": "object", "additionalProperties": { "not": {} } },
          "output": {
            "type": "object",
            "properties": { "ok": { "type": "boolean" } },
            "required": ["ok"],
            "additionalProperties": false,
          },
          "responses": { "default": { "$ref": "#/components/responses/WithErrorError" } },
        },
        "POST /throwsShared": {
          "input": { "type": "object", "additionalProperties": { "not": {} } },
          "output": { "not": {} },
          "responses": { "default": { "$ref": "#/components/responses/WithErrorError" } },
        },
        "GET /queryShared": { "output": { "$ref": "#/components/schemas/Shared" } },
        "#/components/schemas": {
          "Shared": {
            "type": "object",
            "properties": {
              "value": {
                "anyOf": [
                  {
                    "type": "object",
                    "properties": { "id": { "type": "string" }, "payload": {} },
                    "required": ["id"],
                    "additionalProperties": false,
                  },
                  {
                    "type": "object",
                    "properties": { "id": { "type": "string", "const": "ok" } },
                    "required": ["id"],
                    "additionalProperties": false,
                  },
                ],
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
          "WithErrorErrorShape": {
            "oneOf": [
              { "$ref": "#/components/schemas/DefaultErrorShape" },
              {
                "type": "object",
                "properties": {
                  "message": { "type": "string" },
                  "code": {
                    "type": "number",
                    "enum": [
                      -32700,
                      -32603,
                      -32600,
                      -32099,
                      -32029,
                      -32028,
                      -32022,
                      -32015,
                      -32013,
                      -32012,
                      -32009,
                      -32008,
                      -32005,
                      -32004,
                      -32003,
                      -32002,
                      -32001,
                    ],
                    "description": "A JSON-RPC 2.0 error code tRPC sends, such as \`-32004\`.",
                  },
                  "data": {
                    "type": "object",
                    "properties": {
                      "code": {
                        "type": "string",
                        "enum": [
                          "BAD_GATEWAY",
                          "BAD_REQUEST",
                          "CLIENT_CLOSED_REQUEST",
                          "CONFLICT",
                          "FORBIDDEN",
                          "GATEWAY_TIMEOUT",
                          "INTERNAL_SERVER_ERROR",
                          "METHOD_NOT_SUPPORTED",
                          "NOT_FOUND",
                          "NOT_IMPLEMENTED",
                          "PARSE_ERROR",
                          "PAYLOAD_TOO_LARGE",
                          "PAYMENT_REQUIRED",
                          "PRECONDITION_FAILED",
                          "PRECONDITION_REQUIRED",
                          "SERVICE_UNAVAILABLE",
                          "TIMEOUT",
                          "TOO_MANY_REQUESTS",
                          "UNAUTHORIZED",
                          "UNPROCESSABLE_CONTENT",
                          "UNSUPPORTED_MEDIA_TYPE",
                        ],
                      },
                      "httpStatus": { "type": "number" },
                      "path": {
                        "type": "string",
                        "description": "The path of the procedure that threw.",
                      },
                      "stack": {
                        "type": "string",
                        "description": "The error's stack trace, only when \`isDev\` is set.",
                      },
                      "shared": { "$ref": "#/components/schemas/Shared" },
                    },
                    "required": ["code", "httpStatus", "shared"],
                    "additionalProperties": false,
                  },
                },
                "required": ["message", "code", "data"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "#/components/responses": {
          "WithErrorError": {
            "description": "Error response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "error": { "$ref": "#/components/schemas/WithErrorErrorShape" },
                  },
                  "required": ["error"],
                },
              },
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      withError: {
        input: { [key: string]: unknown };
        output: { ok: boolean };
      };
      throwsShared: { input: { [key: string]: unknown }; output: unknown };
      queryShared: { input: void; output: SharedOutput };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      Shared: SharedOutput;
      WithErrorErrorShape: DefaultErrorShape | SharedErrorShape;
    }>();
  });

  it('uses anyOf for an overlapping union in an error shape converted after the query response', async () => {
    const withShared = t.procedure.errors((opts) => {
      if (opts.error.cause instanceof SharedError) {
        const shared: Shared = { value: { id: 'ok' } };
        return {
          ...opts.shape,
          data: {
            ...opts.shape.data,
            shared,
          },
        };
      }
      return undefined;
    });
    const doc = await generateOpenApiDoc(
      t.router({
        queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
        withError: withShared
          .input(z.object({}))
          .mutation(() => ({ ok: true })),
        throwsShared: withShared.input(z.object({})).mutation(() => {
          throw new SharedError('shared');
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /queryShared": { "output": { "$ref": "#/components/schemas/Shared" } },
        "POST /withError": {
          "input": { "type": "object", "additionalProperties": { "not": {} } },
          "output": {
            "type": "object",
            "properties": { "ok": { "type": "boolean" } },
            "required": ["ok"],
            "additionalProperties": false,
          },
          "responses": { "default": { "$ref": "#/components/responses/WithErrorError" } },
        },
        "POST /throwsShared": {
          "input": { "type": "object", "additionalProperties": { "not": {} } },
          "output": { "not": {} },
          "responses": { "default": { "$ref": "#/components/responses/WithErrorError" } },
        },
        "#/components/schemas": {
          "Shared": {
            "type": "object",
            "properties": {
              "value": {
                "anyOf": [
                  {
                    "type": "object",
                    "properties": { "id": { "type": "string" }, "payload": {} },
                    "required": ["id"],
                    "additionalProperties": false,
                  },
                  {
                    "type": "object",
                    "properties": { "id": { "type": "string", "const": "ok" } },
                    "required": ["id"],
                    "additionalProperties": false,
                  },
                ],
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
          "WithErrorErrorShape": {
            "oneOf": [
              { "$ref": "#/components/schemas/DefaultErrorShape" },
              {
                "type": "object",
                "properties": {
                  "message": { "type": "string" },
                  "code": {
                    "type": "number",
                    "enum": [
                      -32700,
                      -32603,
                      -32600,
                      -32099,
                      -32029,
                      -32028,
                      -32022,
                      -32015,
                      -32013,
                      -32012,
                      -32009,
                      -32008,
                      -32005,
                      -32004,
                      -32003,
                      -32002,
                      -32001,
                    ],
                    "description": "A JSON-RPC 2.0 error code tRPC sends, such as \`-32004\`.",
                  },
                  "data": {
                    "type": "object",
                    "properties": {
                      "code": {
                        "type": "string",
                        "enum": [
                          "BAD_GATEWAY",
                          "BAD_REQUEST",
                          "CLIENT_CLOSED_REQUEST",
                          "CONFLICT",
                          "FORBIDDEN",
                          "GATEWAY_TIMEOUT",
                          "INTERNAL_SERVER_ERROR",
                          "METHOD_NOT_SUPPORTED",
                          "NOT_FOUND",
                          "NOT_IMPLEMENTED",
                          "PARSE_ERROR",
                          "PAYLOAD_TOO_LARGE",
                          "PAYMENT_REQUIRED",
                          "PRECONDITION_FAILED",
                          "PRECONDITION_REQUIRED",
                          "SERVICE_UNAVAILABLE",
                          "TIMEOUT",
                          "TOO_MANY_REQUESTS",
                          "UNAUTHORIZED",
                          "UNPROCESSABLE_CONTENT",
                          "UNSUPPORTED_MEDIA_TYPE",
                        ],
                      },
                      "httpStatus": { "type": "number" },
                      "path": {
                        "type": "string",
                        "description": "The path of the procedure that threw.",
                      },
                      "stack": {
                        "type": "string",
                        "description": "The error's stack trace, only when \`isDev\` is set.",
                      },
                      "shared": { "$ref": "#/components/schemas/Shared" },
                    },
                    "required": ["code", "httpStatus", "shared"],
                    "additionalProperties": false,
                  },
                },
                "required": ["message", "code", "data"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "#/components/responses": {
          "WithErrorError": {
            "description": "Error response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "error": { "$ref": "#/components/schemas/WithErrorErrorShape" },
                  },
                  "required": ["error"],
                },
              },
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      queryShared: { input: void; output: SharedOutput };
      withError: {
        input: { [key: string]: unknown };
        output: { ok: boolean };
      };
      throwsShared: { input: { [key: string]: unknown }; output: unknown };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      Shared: SharedOutput;
      WithErrorErrorShape: DefaultErrorShape | SharedErrorShape;
    }>();
  });
});
