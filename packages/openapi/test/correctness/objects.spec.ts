import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

describe('objects', () => {
  it('documents a zod object as a closed object and types it without extra keys', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string() }))
      .output(z.object({ message: z.string() }))
      .query(({ input }) => ({ message: `Hello ${input.name}` }));
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          message: {
            type: 'string',
          },
        },
        required: ['message'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        name: string;
      };
      output: {
        message: string;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('leaves a passthrough zod object open and types it with an index signature', async () => {
    const procedure = baseProcedure
      .input(z.object({ known: z.string() }).passthrough())
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          known: {
            type: 'string',
          },
        },
        required: ['known'],
        additionalProperties: {},
      },
      output: {
        type: 'object',
        properties: {
          known: {
            type: 'string',
          },
        },
        required: ['known'],
        additionalProperties: {},
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        known: string;
        [key: string]: unknown;
      };
      output: {
        known: string;
        [key: string]: unknown;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a strict zod object as a closed object', async () => {
    const procedure = baseProcedure
      .input(z.object({ known: z.string() }).strict())
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          known: {
            type: 'string',
          },
        },
        required: ['known'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          known: {
            type: 'string',
          },
        },
        required: ['known'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        known: string;
      };
      output: {
        known: string;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents deeply nested zod objects inline', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          level1: z.object({
            level2: z.object({
              level3: z.object({
                value: z.string(),
              }),
            }),
          }),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          level1: {
            type: 'object',
            properties: {
              level2: {
                type: 'object',
                properties: {
                  level3: {
                    type: 'object',
                    properties: {
                      value: {
                        type: 'string',
                      },
                    },
                    required: ['value'],
                    additionalProperties: false,
                  },
                },
                required: ['level3'],
                additionalProperties: false,
              },
            },
            required: ['level2'],
            additionalProperties: false,
          },
        },
        required: ['level1'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          level1: {
            type: 'object',
            properties: {
              level2: {
                type: 'object',
                properties: {
                  level3: {
                    type: 'object',
                    properties: {
                      value: {
                        type: 'string',
                      },
                    },
                    required: ['value'],
                    additionalProperties: false,
                  },
                },
                required: ['level3'],
                additionalProperties: false,
              },
            },
            required: ['level2'],
            additionalProperties: false,
          },
        },
        required: ['level1'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        level1: {
          level2: {
            level3: {
              value: string;
            };
          };
        };
      };
      output: {
        level1: {
          level2: {
            level3: {
              value: string;
            };
          };
        };
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers deeply nested object outputs inline', async () => {
    const procedure = baseProcedure.query(() => ({
      level1: {
        level2: {
          level3: {
            value: 'deep',
          },
        },
      },
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          level1: {
            type: 'object',
            properties: {
              level2: {
                type: 'object',
                properties: {
                  level3: {
                    type: 'object',
                    properties: {
                      value: {
                        type: 'string',
                      },
                    },
                    required: ['value'],
                    additionalProperties: false,
                  },
                },
                required: ['level3'],
                additionalProperties: false,
              },
            },
            required: ['level2'],
            additionalProperties: false,
          },
        },
        required: ['level1'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        level1: {
          level2: {
            level3: {
              value: string;
            };
          };
        };
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers an object output with mixed property types', async () => {
    const procedure = baseProcedure.query(() => ({
      id: 1,
      name: 'test',
      tags: ['a', 'b'],
      metadata: { key: 'value' } as Record<string, string>,
      active: true,
      score: 9.5,
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          id: {
            type: 'number',
          },
          name: {
            type: 'string',
          },
          tags: {
            type: 'array',
            items: {
              type: 'string',
            },
          },
          metadata: {
            type: 'object',
            additionalProperties: {
              type: 'string',
            },
          },
          active: {
            type: 'boolean',
          },
          score: {
            type: 'number',
          },
        },
        required: ['id', 'name', 'tags', 'metadata', 'active', 'score'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        id: number;
        name: string;
        tags: Array<string>;
        metadata: {
          [key: string]: string;
        };
        active: boolean;
        score: number;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a spread-merged object output as one object', async () => {
    const procedure = baseProcedure.query(() => {
      const base = { id: 1 };
      const details = { name: 'Alice', email: 'alice@example.com' };
      return { ...base, ...details };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          id: {
            type: 'number',
          },
          name: {
            type: 'string',
          },
          email: {
            type: 'string',
          },
        },
        required: ['id', 'name', 'email'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        id: number;
        name: string;
        email: string;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a mutation output with Date, literal, array and nullable record properties', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string() }))
      .mutation(({ input }) => ({
        id: 1,
        name: input.name,
        createdAt: new Date(),
        status: 'created' as const,
        tags: [] as string[],
        metadata: null as Record<string, string> | null,
      }));
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          id: {
            type: 'number',
          },
          name: {
            type: 'string',
          },
          createdAt: {
            type: 'string',
            format: 'date-time',
          },
          status: {
            type: 'string',
            const: 'created',
          },
          tags: {
            type: 'array',
            items: {
              type: 'string',
            },
          },
          metadata: {
            oneOf: [
              {
                type: 'object',
                additionalProperties: {
                  type: 'string',
                },
              },
              {
                type: 'null',
              },
            ],
          },
        },
        required: ['id', 'name', 'createdAt', 'status', 'tags', 'metadata'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        name: string;
      };
      output: {
        id: number;
        name: string;
        createdAt: Date;
        status: 'created';
        tags: Array<string>;
        metadata: {
          [key: string]: string;
        } | null;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod object with optional nested objects, enums, literal unions and arrays', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          query: z.string(),
          filters: z
            .object({
              category: z
                .enum(['all', 'posts', 'users', 'comments'])
                .optional(),
              dateRange: z
                .object({
                  from: z.string(),
                  to: z.string(),
                })
                .optional(),
              tags: z.array(z.string()).optional(),
              sortBy: z
                .union([
                  z.literal('relevance'),
                  z.literal('date'),
                  z.literal('popularity'),
                ])
                .optional(),
            })
            .optional(),
          pagination: z
            .object({
              page: z.number().int().min(1),
              limit: z.number().int().min(1).max(100),
            })
            .optional(),
        }),
      )
      .output(
        z.object({
          results: z.array(
            z.object({
              id: z.string(),
              title: z.string(),
              snippet: z.string(),
              score: z.number(),
            }),
          ),
          total: z.number(),
          hasMore: z.boolean(),
        }),
      )
      .query(() => ({ results: [], total: 0, hasMore: false }));
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
          },
          filters: {
            type: 'object',
            properties: {
              category: {
                type: 'string',
                enum: ['all', 'comments', 'posts', 'users'],
              },
              dateRange: {
                type: 'object',
                properties: {
                  from: {
                    type: 'string',
                  },
                  to: {
                    type: 'string',
                  },
                },
                required: ['from', 'to'],
                additionalProperties: false,
              },
              tags: {
                type: 'array',
                items: {
                  type: 'string',
                },
              },
              sortBy: {
                type: 'string',
                enum: ['date', 'popularity', 'relevance'],
              },
            },
            additionalProperties: false,
          },
          pagination: {
            type: 'object',
            properties: {
              page: {
                type: 'number',
              },
              limit: {
                type: 'number',
              },
            },
            required: ['page', 'limit'],
            additionalProperties: false,
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          results: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                },
                title: {
                  type: 'string',
                },
                snippet: {
                  type: 'string',
                },
                score: {
                  type: 'number',
                },
              },
              required: ['id', 'title', 'snippet', 'score'],
              additionalProperties: false,
            },
          },
          total: {
            type: 'number',
          },
          hasMore: {
            type: 'boolean',
          },
        },
        required: ['results', 'total', 'hasMore'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        query: string;
        filters?: {
          category?: 'all' | 'comments' | 'posts' | 'users';
          dateRange?: {
            from: string;
            to: string;
          };
          tags?: Array<string>;
          sortBy?: 'date' | 'popularity' | 'relevance';
        };
        pagination?: {
          page: number;
          limit: number;
        };
      };
      output: {
        results: Array<{
          id: string;
          title: string;
          snippet: string;
          score: number;
        }>;
        total: number;
        hasMore: boolean;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps a literal computed property name', async () => {
    const procedure = baseProcedure.query((): { ['x-trace-id']: string } => ({
      ['x-trace-id']: 'trace-123',
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          'x-trace-id': {
            type: 'string',
          },
        },
        required: ['x-trace-id'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        'x-trace-id': string;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
