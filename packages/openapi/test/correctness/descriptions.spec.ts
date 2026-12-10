import type { TRPCRequestInfo } from '@trpc/server/http';
import type { AliasOptions } from 'vite';
import type { Diagnostic } from 'vscode-languageserver-types';
import { z } from 'zod';
import type { Document, SchemaObject } from '../../src/types';
import {
  assertRouterWithHeyApi,
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
  makeRouterCodegenType,
} from '../harness/assertWithHeyApi';
import { baseProcedure, t } from '../harness/trpc';

function asType<T>() {
  return (value: unknown): T => value as T;
}

function operationFragment(
  doc: Document,
  path: string,
  method: 'get' | 'post',
) {
  const operation = doc.paths?.[path]?.[method];
  const [parameter] = operation?.parameters ?? [];
  const carrier = operation?.requestBody ?? parameter;
  const input =
    carrier && !('$ref' in carrier)
      ? carrier.content?.['application/json']?.schema
      : undefined;
  const success = operation?.responses?.['200'];
  const envelope =
    success && !('$ref' in success)
      ? (success.content?.['application/json']?.schema as SchemaObject)
      : undefined;
  return {
    description: operation?.description,
    input,
    output: envelope?.properties?.['result']?.properties?.['data'],
  };
}

type LazyCategory = {
  name: string;
  children: LazyCategory[];
};

type DeepCategory = {
  name: string;
  children: Array<{
    foo: {
      label: string;
      category: DeepCategory;
    };
  }>;
};

type RecursiveLeafNode = {
  child: RecursiveLeafNode;
};

/** Hello greeting response */
type HelloInlineGreeting = string;

/** element of inputs strings */
type InputString = string;

/** Array of inputs strings */
type InputStrings = InputString[];

/** Array of output strings */
type DirectArrayInlineOutputStrings = string[];

type PositionMirror = { line: number; character: number };
type RangeMirror = { start: PositionMirror; end: PositionMirror };

type DiagnosticMirror = {
  range: RangeMirror;
  severity?: 1 | 2 | 3 | 4;
  code?: string | number;
  codeDescription?: { href: string };
  source?: string;
  message: string;
  tags?: Array<1 | 2>;
  relatedInformation?: Array<{
    location: { uri: string; range: RangeMirror };
    message: string;
  }>;
  data?: unknown;
};

type RequestInfoMirror = {
  accept: 'application/jsonl' | null;
  type: 'mutation' | 'query' | 'subscription' | 'unknown';
  isBatchCall: boolean;
  calls: Array<{ path: string; batchIndex: number }>;
  connectionParams: { [key: string]: string } | null;
  signal: { aborted: boolean; reason: unknown };
  url: {
    hash: string;
    host: string;
    hostname: string;
    href: string;
    origin: string;
    password: string;
    pathname: string;
    port: string;
    protocol: string;
    search: string;
    searchParams: { size: number };
    username: string;
  } | null;
};

type AliasMirror = {
  find:
    | string
    | {
        source: string;
        global: boolean;
        ignoreCase: boolean;
        multiline: boolean;
        lastIndex: number;
        flags: string;
        sticky: boolean;
        unicode: boolean;
        dotAll: boolean;
        hasIndices: boolean;
      };
  replacement: string;
  customResolver?: { [key: string]: never } | null;
};

describe('descriptions', () => {
  describe('zod .describe()', () => {
    it('describes the operation from JSDoc and the input from zod .describe(), preferring zod over JSDoc', async () => {
      const router = t.router({
        /**
         * Hello zod Procedure details
         */
        hello: baseProcedure
          .input(
            z
              .object({
                /**
                 * doc comment on name
                 */
                name: z.string().describe('Name of the user'),
              })
              .describe('Input to the procedure'),
          )
          .query(({ input }) => `Hello ${input.name}`),
      });
      const expectedCodegenType = makeRouterCodegenType<{
        procedures: { hello: { input: { name: string }; output: string } };
      }>();

      const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

      expect(operationFragment(doc, '/hello', 'get')).toEqual({
        description: 'Hello zod Procedure details',
        input: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Name of the user' },
          },
          required: ['name'],
          additionalProperties: false,
          description: 'Input to the procedure',
        },
        output: { type: 'string' },
      });
    });

    it('reads JSDoc and zod descriptions on a procedure in a plain-object subrouter, including array element objects', async () => {
      const router = t.router({
        subrouter: {
          /**
           * Hello zod Procedure details
           */
          hello: baseProcedure
            .input(
              z
                .object({
                  /**
                   * doc comment on name
                   */
                  name: z.string().describe('Name of the user'),
                  /**
                   * children list
                   */
                  children: z
                    .array(
                      z.object({
                        child: z.string().describe('Child name'),
                        gender: z
                          .enum(['male', 'female', 'other'])
                          .describe('Child gender'),
                      }),
                    )
                    .describe('An array of children'),
                })
                .describe('Input to the procedure'),
            )
            .query(({ input }) => `Hello ${input.name}`),
        },
      });
      const expectedCodegenType = makeRouterCodegenType<{
        procedures: {
          'subrouter.hello': {
            input: {
              name: string;
              children: Array<{
                child: string;
                gender: 'female' | 'male' | 'other';
              }>;
            };
            output: string;
          };
        };
      }>();

      const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

      expect(operationFragment(doc, '/subrouter.hello', 'get')).toEqual({
        description: 'Hello zod Procedure details',
        input: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Name of the user' },
            children: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  child: { type: 'string', description: 'Child name' },
                  gender: {
                    type: 'string',
                    enum: ['female', 'male', 'other'],
                    description: 'Child gender',
                  },
                },
                required: ['child', 'gender'],
                additionalProperties: false,
              },
              description: 'An array of children',
            },
          },
          required: ['name', 'children'],
          additionalProperties: false,
          description: 'Input to the procedure',
        },
        output: { type: 'string' },
      });
    });

    it('describes a direct zod array input and output and their elements', async () => {
      const router = t.router({
        /**
         * direct array zod procedure
         */
        directArray: baseProcedure
          .input(
            z
              .array(z.string().describe('element of inputs strings'))
              .describe('Array of inputs strings'),
          )
          .output(
            z
              .array(z.string().describe('element of output strings'))
              .describe('Array of output strings'),
          )
          .mutation((opts) => opts.input),
      });
      const expectedCodegenType = makeRouterCodegenType<{
        procedures: {
          directArray: { input: Array<string>; output: Array<string> };
        };
      }>();

      const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

      expect(operationFragment(doc, '/directArray', 'post')).toEqual({
        description: 'direct array zod procedure',
        input: {
          type: 'array',
          items: { type: 'string', description: 'element of inputs strings' },
          description: 'Array of inputs strings',
        },
        output: {
          type: 'array',
          items: { type: 'string', description: 'element of output strings' },
          description: 'Array of output strings',
        },
      });
    });

    it('describes properties inside optional array items', async () => {
      /**
       * Nullable array item descriptions
       */
      const procedure = baseProcedure
        .output(
          z.object({
            items: z.array(
              z.object({ id: z.string().describe('Item ID') }).optional(),
            ),
          }),
        )
        .query(() => ({ items: [{ id: '1' }, undefined] }));
      const openapi = makeOpenApi({
        description: 'Nullable array item descriptions',
        output: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                anyOf: [
                  {
                    type: 'object',
                    properties: {
                      id: { type: 'string', description: 'Item ID' },
                    },
                    required: ['id'],
                    additionalProperties: false,
                  },
                  { type: 'null' },
                ],
              },
            },
          },
          required: ['items'],
          additionalProperties: false,
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: void;
        output: { items: Array<{ id: string } | null> };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('describes a zod array and its element properties when the element is a shared schema', async () => {
      const describedChildSchema = z.object({
        name: z.string().describe('Child name'),
      });
      const describedParentSchema = z.object({
        children: z.array(describedChildSchema).describe('Child collection'),
      });
      /**
       * Referenced child descriptions
       */
      const procedure = baseProcedure
        .input(describedParentSchema)
        .query(({ input }) => input);
      const openapi = makeOpenApi({
        description: 'Referenced child descriptions',
        input: {
          type: 'object',
          properties: {
            children: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'Child name' },
                },
                required: ['name'],
                additionalProperties: false,
              },
              description: 'Child collection',
            },
          },
          required: ['children'],
          additionalProperties: false,
        },
        output: {
          type: 'object',
          properties: {
            children: {
              type: 'array',
              items: {
                type: 'object',
                properties: { name: { type: 'string' } },
                required: ['name'],
                additionalProperties: false,
              },
            },
          },
          required: ['children'],
          additionalProperties: false,
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { children: Array<{ name: string }> };
        output: { children: Array<{ name: string }> };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('wraps a described $ref property in allOf to carry the description', async () => {
      const recursiveLeafNodeSchema: z.ZodType<RecursiveLeafNode> = z.lazy(() =>
        z.object({
          child: recursiveLeafNodeSchema,
        }),
      );
      const recursiveLeafInputSchema = z.object({
        child: recursiveLeafNodeSchema.describe('Recursive child'),
      });
      /**
       * Referenced child leaf description in output
       */
      const procedure = baseProcedure
        .output(recursiveLeafInputSchema)
        .query(() => ({ child: null as unknown as RecursiveLeafNode }));
      const openapi = makeOpenApi({
        description: 'Referenced child leaf description in output',
        output: {
          type: 'object',
          properties: {
            child: {
              allOf: [{ $ref: '#/components/schemas/RecursiveLeafNode' }],
              description: 'Recursive child',
            },
          },
          required: ['child'],
          additionalProperties: false,
        },
        components: {
          RecursiveLeafNode: {
            type: 'object',
            properties: {
              child: { $ref: '#/components/schemas/RecursiveLeafNode' },
            },
            required: ['child'],
            additionalProperties: false,
          },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: void;
        output: { child: RecursiveLeafNode };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('describes a property of a nested zod object', async () => {
      const procedure = baseProcedure
        .input(
          z.object({
            address: z.object({
              street: z.string().describe('Street name'),
            }),
          }),
        )
        .query(({ input }) => input.address.street);
      const openapi = makeOpenApi({
        input: {
          type: 'object',
          properties: {
            address: {
              type: 'object',
              properties: {
                street: { type: 'string', description: 'Street name' },
              },
              required: ['street'],
              additionalProperties: false,
            },
          },
          required: ['address'],
          additionalProperties: false,
        },
        output: { type: 'string' },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { address: { street: string } };
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('keeps the description of an optional zod property', async () => {
      const procedure = baseProcedure
        .input(
          z.object({
            nickname: z.string().describe('Optional nickname').optional(),
          }),
        )
        .query(({ input }) => input.nickname ?? '');
      const openapi = makeOpenApi({
        input: {
          type: 'object',
          properties: {
            nickname: { type: 'string', description: 'Optional nickname' },
          },
          additionalProperties: false,
        },
        output: { type: 'string' },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { nickname?: string };
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('keeps the description of a nullable zod property', async () => {
      const procedure = baseProcedure
        .input(
          z.object({
            bio: z.string().describe('User bio').nullable(),
          }),
        )
        .query(({ input }) => input.bio ?? '');
      const openapi = makeOpenApi({
        input: {
          type: 'object',
          properties: {
            bio: { type: ['string', 'null'], description: 'User bio' },
          },
          required: ['bio'],
          additionalProperties: false,
        },
        output: { type: 'string' },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { bio: string | null };
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('describes properties inside nested arrays of zod objects', async () => {
      const procedure = baseProcedure
        .input(
          z.object({
            groups: z.array(
              z.object({
                members: z.array(
                  z.object({
                    id: z.string().describe('Member ID'),
                  }),
                ),
              }),
            ),
          }),
        )
        .query(({ input }) => input.groups.length);
      const openapi = makeOpenApi({
        input: {
          type: 'object',
          properties: {
            groups: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  members: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', description: 'Member ID' },
                      },
                      required: ['id'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['members'],
                additionalProperties: false,
              },
            },
          },
          required: ['groups'],
          additionalProperties: false,
        },
        output: { type: 'number' },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { groups: Array<{ members: Array<{ id: string }> }> };
        output: number;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('collects descriptions from a recursive z.lazy schema without recursing forever', async () => {
      const lazyCategorySchema: z.ZodType<LazyCategory> = z.lazy(() =>
        z.object({
          name: z.string().describe('Category name'),
          children: z.array(lazyCategorySchema),
        }),
      );
      const procedure = baseProcedure
        .input(lazyCategorySchema)
        .query(({ input }) => input.name);
      const openapi = makeOpenApi({
        input: { $ref: '#/components/schemas/LazyCategory' },
        output: { type: 'string' },
        components: {
          LazyCategory: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Category name' },
              children: {
                type: 'array',
                items: { $ref: '#/components/schemas/LazyCategory' },
              },
            },
            required: ['name', 'children'],
            additionalProperties: false,
          },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: LazyCategory;
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('collects descriptions through a deeper z.lazy cycle without recursing forever', async () => {
      const deepCategorySchema: z.ZodType<DeepCategory> = z.lazy(() =>
        z.object({
          name: z.string().describe('Category name'),
          children: z.array(
            z.object({
              foo: z.object({
                label: z.string().describe('Foo label'),
                category: deepCategorySchema,
              }),
            }),
          ),
        }),
      );
      const procedure = baseProcedure
        .input(deepCategorySchema)
        .query(({ input }) => input.name);
      const openapi = makeOpenApi({
        input: { $ref: '#/components/schemas/DeepCategory' },
        output: { type: 'string' },
        components: {
          DeepCategory: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Category name' },
              children: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    foo: {
                      type: 'object',
                      properties: {
                        label: { type: 'string', description: 'Foo label' },
                        category: {
                          $ref: '#/components/schemas/DeepCategory',
                        },
                      },
                      required: ['label', 'category'],
                      additionalProperties: false,
                    },
                  },
                  required: ['foo'],
                  additionalProperties: false,
                },
              },
            },
            required: ['name', 'children'],
            additionalProperties: false,
          },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: DeepCategory;
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('merges chained zod inputs and keeps both sets of descriptions', async () => {
      const procedure = baseProcedure
        .input(z.object({ a: z.string().describe('First') }))
        .input(z.object({ b: z.number().describe('Second') }))
        .query(({ input }) => `${input.a}${input.b}`);
      const openapi = makeOpenApi({
        input: {
          type: 'object',
          properties: {
            a: { type: 'string', description: 'First' },
            b: { type: 'number', description: 'Second' },
          },
          required: ['a', 'b'],
          additionalProperties: false,
        },
        output: { type: 'string' },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { a: string; b: number };
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });
  });

  describe('JSDoc', () => {
    it('reads JSDoc from inline input type properties and resolves a primitive alias output to its base type', async () => {
      /**
       * Hello Procedure details
       */
      const procedure = baseProcedure
        .input(
          asType<{
            /**
             * doc comment on name
             */
            name: string;
          }>(),
        )
        .query((): HelloInlineGreeting => `Greetings`);
      const openapi = makeOpenApi({
        description: 'Hello Procedure details',
        input: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'doc comment on name' },
          },
          required: ['name'],
          additionalProperties: false,
        },
        output: { type: 'string' },
      });
      const expectedCodegenType = makeCodegenType<{
        input: { name: string };
        output: string;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('reads JSDoc from nested inline input properties and from an output type declared in the resolver', async () => {
      /**
       * Hello Procedure details
       */
      const procedure = baseProcedure
        .input(
          asType<{
            /**
             * doc comment on name
             */
            name: string;
            /**
             * children list
             */
            children: {
              /** Child name */
              child: string;
              /** Child gender */
              gender: 'male' | 'female' | 'other';
            }[];
          }>(),
        )
        .query(() => {
          /**
           * Response type for the hello procedure
           */
          type HelloInlineResponse = {
            /**
             * Name of the user
             */
            name: string;
            /**
             * Date of the greeting
             */
            date: Date;
          };

          const response: HelloInlineResponse = {
            name: 'hello',
            date: new Date(),
          };
          return response;
        });
      const openapi = makeOpenApi({
        description: 'Hello Procedure details',
        input: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'doc comment on name' },
            children: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  child: { type: 'string', description: 'Child name' },
                  gender: {
                    type: 'string',
                    enum: ['female', 'male', 'other'],
                    description: 'Child gender',
                  },
                },
                required: ['child', 'gender'],
                additionalProperties: false,
              },
              description: 'children list',
            },
          },
          required: ['name', 'children'],
          additionalProperties: false,
        },
        output: { $ref: '#/components/schemas/HelloInlineResponse' },
        components: {
          HelloInlineResponse: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Name of the user' },
              date: {
                type: 'string',
                format: 'date-time',
                description: 'Date of the greeting',
              },
            },
            required: ['name', 'date'],
            additionalProperties: false,
          },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: {
          name: string;
          children: Array<{
            child: string;
            gender: 'female' | 'male' | 'other';
          }>;
        };
        output: { name: string; date: Date };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('reads JSDoc from type aliases used as input and output', async () => {
      /**
       * directArrayInline procedure
       */
      const procedure = baseProcedure
        .input(asType<InputStrings>())
        .mutation((opts): DirectArrayInlineOutputStrings => opts.input);
      const openapi = makeOpenApi({
        description: 'directArrayInline procedure',
        input: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of inputs strings',
        },
        output: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of output strings',
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: Array<string>;
        output: Array<string>;
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });
  });

  describe('node_modules JSDoc', () => {
    it('keeps JSDoc from monorepo packages linked through node_modules', async () => {
      type MonorepoImportOutput = {
        requestInfo: TRPCRequestInfo;
      };
      const procedure = baseProcedure.query(() => ({}) as MonorepoImportOutput);
      const openapi = makeOpenApi({
        output: { $ref: '#/components/schemas/MonorepoImportOutput' },
        components: {
          MonorepoImportOutput: {
            type: 'object',
            properties: {
              requestInfo: { $ref: '#/components/schemas/TRPCRequestInfo' },
            },
            required: ['requestInfo'],
            additionalProperties: false,
          },
          TRPCRequestInfo: {
            type: 'object',
            properties: {
              accept: {
                oneOf: [
                  { type: 'string', const: 'application/jsonl' },
                  { type: 'null' },
                ],
                description: 'The `trpc-accept` header.',
              },
              type: {
                type: 'string',
                enum: ['mutation', 'query', 'subscription', 'unknown'],
                description: 'The type of the procedures called.',
              },
              isBatchCall: {
                type: 'boolean',
                description: 'Whether the request is a batch.',
              },
              calls: {
                type: 'array',
                items: {
                  $ref: '#/components/schemas/TRPCRequestInfoProcedureCall',
                },
                description: 'The procedure calls in the request.',
              },
              connectionParams: {
                oneOf: [
                  {
                    type: 'object',
                    additionalProperties: { type: 'string' },
                    description:
                      'An object with string keys whose values may be `undefined`.',
                  },
                  { type: 'null' },
                ],
                description:
                  'The connection params the client sent with `httpSubscriptionLink` or\n`createWSClient`.',
              },
              signal: { $ref: '#/components/schemas/AbortSignal' },
              url: {
                oneOf: [{ $ref: '#/components/schemas/URL' }, { type: 'null' }],
                description: "The request's URL, if known.",
              },
            },
            required: [
              'accept',
              'type',
              'isBatchCall',
              'calls',
              'connectionParams',
              'signal',
              'url',
            ],
            additionalProperties: false,
          },
          TRPCRequestInfoProcedureCall: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              batchIndex: {
                type: 'number',
                description: 'The index of this call in a batch request.',
              },
            },
            required: ['path', 'batchIndex'],
            additionalProperties: false,
          },
          AbortSignal: {
            type: 'object',
            properties: { aborted: { type: 'boolean' }, reason: {} },
            required: ['aborted', 'reason'],
            additionalProperties: false,
          },
          URL: {
            type: 'object',
            properties: {
              hash: { type: 'string' },
              host: { type: 'string' },
              hostname: { type: 'string' },
              href: { type: 'string' },
              origin: { type: 'string' },
              password: { type: 'string' },
              pathname: { type: 'string' },
              port: { type: 'string' },
              protocol: { type: 'string' },
              search: { type: 'string' },
              searchParams: { $ref: '#/components/schemas/URLSearchParams' },
              username: { type: 'string' },
            },
            required: [
              'hash',
              'host',
              'hostname',
              'href',
              'origin',
              'password',
              'pathname',
              'port',
              'protocol',
              'search',
              'searchParams',
              'username',
            ],
            additionalProperties: false,
          },
          URLSearchParams: {
            type: 'object',
            properties: { size: { type: 'number' } },
            required: ['size'],
            additionalProperties: false,
          },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: void;
        output: { requestInfo: RequestInfoMirror };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('ignores JSDoc from external packages in the local node_modules', async () => {
      type LocalNodeModulesImportOutput = {
        diagnostic: Diagnostic;
      };
      const procedure = baseProcedure.query(
        () => ({}) as LocalNodeModulesImportOutput,
      );
      const openapi = makeOpenApi({
        output: {
          $ref: '#/components/schemas/LocalNodeModulesImportOutput',
        },
        components: {
          LocalNodeModulesImportOutput: {
            type: 'object',
            properties: {
              diagnostic: { $ref: '#/components/schemas/Diagnostic' },
            },
            required: ['diagnostic'],
            additionalProperties: false,
          },
          Diagnostic: {
            type: 'object',
            properties: {
              range: { $ref: '#/components/schemas/Range' },
              severity: { type: 'number', enum: [1, 2, 3, 4] },
              code: { type: ['string', 'number'] },
              codeDescription: {
                $ref: '#/components/schemas/CodeDescription',
              },
              source: { type: 'string' },
              message: { type: 'string' },
              tags: { type: 'array', items: { type: 'number', enum: [1, 2] } },
              relatedInformation: {
                type: 'array',
                items: {
                  $ref: '#/components/schemas/DiagnosticRelatedInformation',
                },
              },
              data: {},
            },
            required: ['range', 'message'],
            additionalProperties: false,
          },
          Range: {
            type: 'object',
            properties: {
              start: { $ref: '#/components/schemas/Position' },
              end: { $ref: '#/components/schemas/Position' },
            },
            required: ['start', 'end'],
            additionalProperties: false,
          },
          CodeDescription: {
            type: 'object',
            properties: { href: { type: 'string' } },
            required: ['href'],
            additionalProperties: false,
          },
          DiagnosticRelatedInformation: {
            type: 'object',
            properties: {
              location: { $ref: '#/components/schemas/Location' },
              message: { type: 'string' },
            },
            required: ['location', 'message'],
            additionalProperties: false,
          },
          Position: {
            type: 'object',
            properties: {
              line: { type: 'number' },
              character: { type: 'number' },
            },
            required: ['line', 'character'],
            additionalProperties: false,
          },
          Location: {
            type: 'object',
            properties: {
              uri: { type: 'string' },
              range: { $ref: '#/components/schemas/Range' },
            },
            required: ['uri', 'range'],
            additionalProperties: false,
          },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: void;
        output: { diagnostic: DiagnosticMirror };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });

    it('ignores JSDoc from external packages in the root node_modules', async () => {
      type RootNodeModulesImportOutput = {
        aliasOptions: AliasOptions;
      };
      const procedure = baseProcedure.query(
        () => ({}) as RootNodeModulesImportOutput,
      );
      const openapi = makeOpenApi({
        output: { $ref: '#/components/schemas/RootNodeModulesImportOutput' },
        components: {
          RootNodeModulesImportOutput: {
            type: 'object',
            properties: {
              aliasOptions: {
                oneOf: [
                  {
                    type: 'array',
                    items: { $ref: '#/components/schemas/Alias' },
                  },
                  { type: 'object', additionalProperties: { type: 'string' } },
                ],
              },
            },
            required: ['aliasOptions'],
            additionalProperties: false,
          },
          Alias: {
            type: 'object',
            properties: {
              find: {
                oneOf: [
                  { type: 'string' },
                  { $ref: '#/components/schemas/RegExp' },
                ],
              },
              replacement: { type: 'string' },
              customResolver: {
                oneOf: [
                  { $ref: '#/components/schemas/ResolverObject' },
                  { type: 'null' },
                ],
              },
            },
            required: ['find', 'replacement'],
            additionalProperties: false,
          },
          RegExp: {
            type: 'object',
            properties: {
              source: { type: 'string' },
              global: { type: 'boolean' },
              ignoreCase: { type: 'boolean' },
              multiline: { type: 'boolean' },
              lastIndex: { type: 'number' },
              flags: { type: 'string' },
              sticky: { type: 'boolean' },
              unicode: { type: 'boolean' },
              dotAll: { type: 'boolean' },
              hasIndices: { type: 'boolean' },
            },
            required: [
              'source',
              'global',
              'ignoreCase',
              'multiline',
              'lastIndex',
              'flags',
              'sticky',
              'unicode',
              'dotAll',
              'hasIndices',
            ],
            additionalProperties: false,
          },
          ResolverObject: { type: 'object', additionalProperties: false },
        },
      });
      const expectedCodegenType = makeCodegenType<{
        input: void;
        output: {
          aliasOptions:
            | Array<AliasMirror>
            | {
                [key: string]: string;
              };
        };
      }>();

      await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
    });
  });
});
