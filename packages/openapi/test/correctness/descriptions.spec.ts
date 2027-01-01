import type { TRPCRequestInfo } from '@trpc/server/http';
import type { AliasOptions } from 'vite';
import type { Diagnostic } from 'vscode-languageserver-types';
import { z } from 'zod';
import type { Document, SchemaObject } from '../../src/types';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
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

type NullableCategory = {
  name: string;
  children: NullableCategory[];
} | null;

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
  signal: { aborted: boolean; reason?: unknown };
  url: string | null;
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

      const doc = await generateOpenApiDoc(router);
      await expect(doc).toBeValidOpenApiDoc();
      await expect(doc).toGenerateHeyApiTypes<{
        hello: { input: { name: string }; output: string };
      }>();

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

      const doc = await generateOpenApiDoc(router);
      await expect(doc).toBeValidOpenApiDoc();
      await expect(doc).toGenerateHeyApiTypes<{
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
      }>();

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

      const doc = await generateOpenApiDoc(router);
      await expect(doc).toBeValidOpenApiDoc();
      await expect(doc).toGenerateHeyApiTypes<{
        directArray: { input: Array<string>; output: Array<string> };
      }>();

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
      const doc = await generateOpenApiDoc(
        t.router({
          /**
           * Nullable array item descriptions
           */
          procedure: baseProcedure
            .output(
              z.object({
                items: z.array(
                  z.object({ id: z.string().describe('Item ID') }).optional(),
                ),
              }),
            )
            .query(() => ({ items: [{ id: '1' }, undefined] })),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "description": "Nullable array item descriptions",
            "output": {
              "type": "object",
              "properties": {
                "items": {
                  "type": "array",
                  "items": {
                    "anyOf": [
                      {
                        "type": "object",
                        "properties": { "id": { "type": "string", "description": "Item ID" } },
                        "required": ["id"],
                        "additionalProperties": false,
                      },
                      { "type": "null" },
                    ],
                  },
                },
              },
              "required": ["items"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { items: Array<{ id: string } | null> };
        };
      }>();
    });

    it('describes a zod array and its element properties when the element is a shared schema', async () => {
      const describedChildSchema = z.object({
        name: z.string().describe('Child name'),
      });
      const describedParentSchema = z.object({
        children: z.array(describedChildSchema).describe('Child collection'),
      });

      const doc = await generateOpenApiDoc(
        t.router({
          /**
           * Referenced child descriptions
           */
          procedure: baseProcedure
            .input(describedParentSchema)
            .query(({ input }) => input),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "description": "Referenced child descriptions",
            "input": {
              "type": "object",
              "properties": {
                "children": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "name": { "type": "string", "description": "Child name" },
                    },
                    "required": ["name"],
                    "additionalProperties": false,
                  },
                  "description": "Child collection",
                },
              },
              "required": ["children"],
              "additionalProperties": false,
            },
            "output": {
              "type": "object",
              "properties": {
                "children": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": { "name": { "type": "string" } },
                    "required": ["name"],
                    "additionalProperties": false,
                  },
                },
              },
              "required": ["children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { children: Array<{ name: string }> };
          output: { children: Array<{ name: string }> };
        };
      }>();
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

      const doc = await generateOpenApiDoc(
        t.router({
          /**
           * Referenced child leaf description in output
           */
          procedure: baseProcedure
            .output(recursiveLeafInputSchema)
            .query(() => ({ child: null as unknown as RecursiveLeafNode })),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "description": "Referenced child leaf description in output",
            "output": {
              "type": "object",
              "properties": {
                "child": {
                  "allOf": [{ "$ref": "#/components/schemas/RecursiveLeafNode" }],
                  "description": "Recursive child",
                },
              },
              "required": ["child"],
              "additionalProperties": false,
            },
          },
          "#/components/schemas": {
            "RecursiveLeafNode": {
              "type": "object",
              "properties": { "child": { "$ref": "#/components/schemas/RecursiveLeafNode" } },
              "required": ["child"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { child: RecursiveLeafNode };
        };
      }>();
    });

    it('describes a property of a nested zod object', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(
              z.object({
                address: z.object({
                  street: z.string().describe('Street name'),
                }),
              }),
            )
            .query(({ input }) => input.address.street),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": {
              "type": "object",
              "properties": {
                "address": {
                  "type": "object",
                  "properties": {
                    "street": { "type": "string", "description": "Street name" },
                  },
                  "required": ["street"],
                  "additionalProperties": false,
                },
              },
              "required": ["address"],
              "additionalProperties": false,
            },
            "output": { "type": "string" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { address: { street: string } };
          output: string;
        };
      }>();
    });

    it('describes properties of the zod objects in a direct array', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(z.array(z.object({ id: z.string().describe('User ID') })))
            .query(() => [{ id: '1' }]),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "array",
              "items": {
                "type": "object",
                "properties": { "id": { "type": "string", "description": "User ID" } },
                "required": ["id"],
                "additionalProperties": false,
              },
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: void; output: Array<{ id: string }> };
      }>();
    });

    it('describes properties of nullable objects in an array', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(
              z.array(
                z.object({ id: z.string().describe('Item ID') }).nullable(),
              ),
            )
            .query(() => []),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "array",
              "items": {
                "oneOf": [
                  {
                    "type": "object",
                    "properties": { "id": { "type": "string", "description": "Item ID" } },
                    "required": ["id"],
                    "additionalProperties": false,
                  },
                  { "type": "null" },
                ],
              },
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: void; output: Array<{ id: string } | null> };
      }>();
    });

    // hey-api has nowhere to put the description of an array item, so only the
    // document can show these.
    it('describes the elements of an array property at each level', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(
              z.object({
                tags: z.array(z.string().describe('Tag')),
                grid: z.array(
                  z.array(z.number().describe('Cell')).describe('Row'),
                ),
              }),
            )
            .query(({ input }) => input.tags.length),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": {
              "type": "object",
              "properties": {
                "tags": {
                  "type": "array",
                  "items": { "type": "string", "description": "Tag" },
                },
                "grid": {
                  "type": "array",
                  "items": {
                    "type": "array",
                    "items": { "type": "number", "description": "Cell" },
                    "description": "Row",
                  },
                },
              },
              "required": ["tags", "grid"],
              "additionalProperties": false,
            },
            "output": { "type": "number" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { tags: Array<string>; grid: Array<Array<number>> };
          output: number;
        };
      }>();
    });

    it('describes the items of a $ref array and their properties', async () => {
      const lazyCategorySchema: z.ZodType<LazyCategory> = z.lazy(() =>
        z.object({
          name: z.string().describe('Category name'),
          children: z.array(lazyCategorySchema),
        }),
      );

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(z.array(lazyCategorySchema.describe('Root category')))
            .query(() => []),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "array",
              "items": {
                "allOf": [{ "$ref": "#/components/schemas/LazyCategory" }],
                "description": "Root category",
              },
            },
          },
          "#/components/schemas": {
            "LazyCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": { "$ref": "#/components/schemas/LazyCategory" },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: void; output: Array<LazyCategory> };
      }>();
    });

    it('describes properties of a nullable component', async () => {
      const nullableCategorySchema: z.ZodType<NullableCategory> = z.lazy(() =>
        z
          .object({
            name: z.string().describe('Category name'),
            children: z.array(nullableCategorySchema),
          })
          .nullable(),
      );

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(z.array(nullableCategorySchema))
            .query(() => []),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "array",
              "items": { "$ref": "#/components/schemas/NullableCategory" },
            },
          },
          "#/components/schemas": {
            "NullableCategory": {
              "oneOf": [
                {
                  "type": "object",
                  "properties": {
                    "name": { "type": "string", "description": "Category name" },
                    "children": {
                      "type": "array",
                      "items": { "$ref": "#/components/schemas/NullableCategory" },
                    },
                  },
                  "required": ["name", "children"],
                  "additionalProperties": false,
                },
                { "type": "null" },
              ],
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: void; output: Array<NullableCategory> };
      }>();
    });

    it('describes properties of nullable zod objects', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(
              z
                .object({
                  name: z.string().describe('User name'),
                  address: z
                    .object({ street: z.string().describe('Street name') })
                    .nullable(),
                })
                .nullable(),
            )
            .query(() => null),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "oneOf": [
                {
                  "type": "object",
                  "properties": {
                    "name": { "type": "string", "description": "User name" },
                    "address": {
                      "oneOf": [
                        {
                          "type": "object",
                          "properties": {
                            "street": { "type": "string", "description": "Street name" },
                          },
                          "required": ["street"],
                          "additionalProperties": false,
                        },
                        { "type": "null" },
                      ],
                    },
                  },
                  "required": ["name", "address"],
                  "additionalProperties": false,
                },
                { "type": "null" },
              ],
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { name: string; address: { street: string } | null } | null;
        };
      }>();
    });

    describe('a named type that two procedures describe differently', () => {
      type User = { id: string };
      const userA: z.ZodType<User> = z.object({
        id: z.string().describe('A id'),
      });
      const userB: z.ZodType<User> = z.object({
        id: z.string().describe('B id'),
      });
      const router = t.router({
        a: baseProcedure.output(userA).query(() => ({ id: 'a' })),
        b: baseProcedure.output(userB).query(() => ({ id: 'b' })),
      });

      it('generates the types of both procedures', async () => {
        const doc = await generateOpenApiDoc(router);
        await expect(doc).toBeValidOpenApiDoc();
        await expect(doc).toGenerateHeyApiTypes<{
          a: { input: void; output: User };
          b: { input: void; output: User };
        }>();
      });

      it.fails('keeps both descriptions (known failure: the last procedure wins)', async () => {
        const json = JSON.stringify(await generateOpenApiDoc(router));
        expect(json).toContain('B id');
        expect(json).toContain('A id');
      });
    });

    it('keeps the description of an optional zod property', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(
              z.object({
                nickname: z.string().describe('Optional nickname').optional(),
              }),
            )
            .query(({ input }) => input.nickname ?? ''),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": {
              "type": "object",
              "properties": {
                "nickname": { "type": "string", "description": "Optional nickname" },
              },
              "additionalProperties": false,
            },
            "output": { "type": "string" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { nickname?: string };
          output: string;
        };
      }>();
    });

    it('keeps the description of a nullable zod property', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(
              z.object({
                bio: z.string().describe('User bio').nullable(),
              }),
            )
            .query(({ input }) => input.bio ?? ''),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": {
              "type": "object",
              "properties": {
                "bio": { "type": ["string", "null"], "description": "User bio" },
              },
              "required": ["bio"],
              "additionalProperties": false,
            },
            "output": { "type": "string" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { bio: string | null };
          output: string;
        };
      }>();
    });

    it('describes properties inside nested arrays of zod objects', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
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
            .query(({ input }) => input.groups.length),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": {
              "type": "object",
              "properties": {
                "groups": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "members": {
                        "type": "array",
                        "items": {
                          "type": "object",
                          "properties": {
                            "id": { "type": "string", "description": "Member ID" },
                          },
                          "required": ["id"],
                          "additionalProperties": false,
                        },
                      },
                    },
                    "required": ["members"],
                    "additionalProperties": false,
                  },
                },
              },
              "required": ["groups"],
              "additionalProperties": false,
            },
            "output": { "type": "number" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { groups: Array<{ members: Array<{ id: string }> }> };
          output: number;
        };
      }>();
    });

    it('collects descriptions from a recursive z.lazy schema without recursing forever', async () => {
      const lazyCategorySchema: z.ZodType<LazyCategory> = z.lazy(() =>
        z.object({
          name: z.string().describe('Category name'),
          children: z.array(lazyCategorySchema),
        }),
      );

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(lazyCategorySchema)
            .query(({ input }) => input.name),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": { "$ref": "#/components/schemas/LazyCategory" },
            "output": { "type": "string" },
          },
          "#/components/schemas": {
            "LazyCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": { "$ref": "#/components/schemas/LazyCategory" },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: LazyCategory;
          output: string;
        };
      }>();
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

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(deepCategorySchema)
            .query(({ input }) => input.name),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": { "$ref": "#/components/schemas/DeepCategory" },
            "output": { "type": "string" },
          },
          "#/components/schemas": {
            "DeepCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "foo": {
                        "type": "object",
                        "properties": {
                          "label": { "type": "string", "description": "Foo label" },
                          "category": { "$ref": "#/components/schemas/DeepCategory" },
                        },
                        "required": ["label", "category"],
                        "additionalProperties": false,
                      },
                    },
                    "required": ["foo"],
                    "additionalProperties": false,
                  },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: DeepCategory;
          output: string;
        };
      }>();
    });

    it('collects descriptions from a zod object that refers to itself through a getter', async () => {
      const getterCategorySchema: z.ZodType<LazyCategory> = z.object({
        name: z.string().describe('Category name'),
        get children() {
          return z.array(getterCategorySchema);
        },
      });

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(getterCategorySchema)
            .query(({ input }) => input.name),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": { "$ref": "#/components/schemas/LazyCategory" },
            "output": { "type": "string" },
          },
          "#/components/schemas": {
            "LazyCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": { "$ref": "#/components/schemas/LazyCategory" },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: LazyCategory;
          output: string;
        };
      }>();
    });

    it('describes a recursive component whose first use has its own description', async () => {
      const getterCategorySchema: z.ZodType<LazyCategory> = z.object({
        name: z.string().describe('Category name'),
        get children() {
          return z.array(getterCategorySchema);
        },
      });

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(
              z.object({
                first: getterCategorySchema
                  .optional()
                  .describe('First category'),
                second: getterCategorySchema,
              }),
            )
            .query(() => ({ second: { name: 'a', children: [] } })),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "object",
              "properties": {
                "first": {
                  "allOf": [{ "$ref": "#/components/schemas/LazyCategory" }],
                  "description": "First category",
                },
                "second": { "$ref": "#/components/schemas/LazyCategory" },
              },
              "required": ["second"],
              "additionalProperties": false,
            },
          },
          "#/components/schemas": {
            "LazyCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": { "$ref": "#/components/schemas/LazyCategory" },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { first?: LazyCategory; second: LazyCategory };
        };
      }>();
    });

    it('describes a recursive component whose first use is nullable', async () => {
      const getterCategorySchema: z.ZodType<LazyCategory> = z.object({
        name: z.string().describe('Category name'),
        get children() {
          return z.array(getterCategorySchema);
        },
      });

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(
              z.object({
                first: getterCategorySchema.nullable(),
                second: getterCategorySchema,
              }),
            )
            .query(() => ({
              first: null,
              second: { name: 'a', children: [] },
            })),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "object",
              "properties": {
                "first": {
                  "oneOf": [
                    { "$ref": "#/components/schemas/LazyCategory" },
                    { "type": "null" },
                  ],
                },
                "second": { "$ref": "#/components/schemas/LazyCategory" },
              },
              "required": ["first", "second"],
              "additionalProperties": false,
            },
          },
          "#/components/schemas": {
            "LazyCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": { "$ref": "#/components/schemas/LazyCategory" },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { first: LazyCategory | null; second: LazyCategory };
        };
      }>();
    });

    it('describes a recursive component whose first use is a nullable array', async () => {
      const getterCategorySchema: z.ZodType<LazyCategory> = z.object({
        name: z.string().describe('Category name'),
        get children() {
          return z.array(getterCategorySchema);
        },
      });

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(
              z.object({
                first: z.array(getterCategorySchema).nullable(),
                second: getterCategorySchema,
              }),
            )
            .query(() => ({
              first: null,
              second: { name: 'a', children: [] },
            })),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": {
              "type": "object",
              "properties": {
                "first": {
                  "oneOf": [
                    {
                      "type": "array",
                      "items": { "$ref": "#/components/schemas/LazyCategory" },
                    },
                    { "type": "null" },
                  ],
                },
                "second": { "$ref": "#/components/schemas/LazyCategory" },
              },
              "required": ["first", "second"],
              "additionalProperties": false,
            },
          },
          "#/components/schemas": {
            "LazyCategory": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Category name" },
                "children": {
                  "type": "array",
                  "items": { "$ref": "#/components/schemas/LazyCategory" },
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { first: LazyCategory[] | null; second: LazyCategory };
        };
      }>();
    });

    it('merges chained zod inputs and keeps both sets of descriptions', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .input(z.object({ a: z.string().describe('First') }))
            .input(z.object({ b: z.number().describe('Second') }))
            .query(({ input }) => `${input.a}${input.b}`),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "input": {
              "type": "object",
              "properties": {
                "a": { "type": "string", "description": "First" },
                "b": { "type": "number", "description": "Second" },
              },
              "required": ["a", "b"],
              "additionalProperties": false,
            },
            "output": { "type": "string" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { a: string; b: number };
          output: string;
        };
      }>();
    });
    it('describes an object every time it is used', async () => {
      const address = z.object({ street: z.string().describe('Street') });

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure
            .output(z.object({ first: address, second: address }))
            .query(() => ({ first: { street: 'a' }, second: { street: 'b' } })),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      const json = JSON.stringify(doc);
      expect(json.split('"description":"Street"')).toHaveLength(3);
    });

    describe('a recursive component whose first use is readonly', () => {
      interface Cat {
        name: string;
        children: Cat[];
      }
      const cat: z.ZodType<Cat> = z.object({
        name: z.string().describe('Category name'),
        children: z.array(z.lazy(() => cat)),
      });
      const leaf = { name: 'a', children: [] };
      const router = t.router({
        procedure: baseProcedure
          .output(z.object({ first: cat.readonly(), second: cat }))
          .query(() => ({ first: leaf, second: leaf })),
      });

      it('generates a valid document', async () => {
        const doc = await generateOpenApiDoc(router);
        await expect(doc).toBeValidOpenApiDoc();
        expect(doc.components?.schemas).toHaveProperty('Cat');
      });

      it.fails('keeps the description (known failure: later uses are skipped)', async () => {
        const doc = await generateOpenApiDoc(router);
        expect(doc.components?.schemas?.['Cat']).toMatchObject({
          properties: { name: { description: 'Category name' } },
        });
      });
    });
  });

  describe('JSDoc', () => {
    it('reads JSDoc from inline input type properties and resolves a primitive alias output to its base type', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          /**
           * Hello Procedure details
           */
          procedure: baseProcedure
            .input(
              asType<{
                /**
                 * doc comment on name
                 */
                name: string;
              }>(),
            )
            .query((): HelloInlineGreeting => `Greetings`),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "description": "Hello Procedure details",
            "input": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "doc comment on name" },
              },
              "required": ["name"],
              "additionalProperties": false,
            },
            "output": { "type": "string" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { name: string };
          output: string;
        };
      }>();
    });

    it('reads JSDoc from nested inline input properties and from an output type declared in the resolver', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          /**
           * Hello Procedure details
           */
          procedure: baseProcedure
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
            }),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "description": "Hello Procedure details",
            "input": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "doc comment on name" },
                "children": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "child": { "type": "string", "description": "Child name" },
                      "gender": {
                        "type": "string",
                        "enum": ["female", "male", "other"],
                        "description": "Child gender",
                      },
                    },
                    "required": ["child", "gender"],
                    "additionalProperties": false,
                  },
                  "description": "children list",
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
            "output": { "$ref": "#/components/schemas/HelloInlineResponse" },
          },
          "#/components/schemas": {
            "HelloInlineResponse": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Name of the user" },
                "date": {
                  "type": "string",
                  "format": "date-time",
                  "description": "Date of the greeting",
                },
              },
              "required": ["name", "date"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: {
            name: string;
            children: Array<{
              child: string;
              gender: 'female' | 'male' | 'other';
            }>;
          };
          output: { name: string; date: Date };
        };
      }>();
    });

    it('reads JSDoc from type aliases used as input and output', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          /**
           * directArrayInline procedure
           */
          procedure: baseProcedure
            .input(asType<InputStrings>())
            .mutation((opts): DirectArrayInlineOutputStrings => opts.input),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "POST /procedure": {
            "description": "directArrayInline procedure",
            "input": {
              "type": "array",
              "items": { "type": "string" },
              "description": "Array of inputs strings",
            },
            "output": {
              "type": "array",
              "items": { "type": "string" },
              "description": "Array of output strings",
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: Array<string>;
          output: Array<string>;
        };
      }>();
    });

    it('describes a procedure stored in a variable from the JSDoc on its router key', async () => {
      const undocumented = baseProcedure.query(() => 1);
      /** Variable JSDoc that the router key replaces */
      const documented = baseProcedure.query(() => 2);
      const doc = await generateOpenApiDoc(
        t.router({
          /** Key JSDoc for a variable without JSDoc */
          undocumented: undocumented,
          /** Key JSDoc for a variable with its own JSDoc */
          documented: documented,
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /undocumented": {
            "description": "Key JSDoc for a variable without JSDoc",
            "output": { "type": "number" },
          },
          "GET /documented": {
            "description": "Key JSDoc for a variable with its own JSDoc",
            "output": { "type": "number" },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        undocumented: { input: void; output: number };
        documented: { input: void; output: number };
      }>();
    });

    it('keeps JSDoc on the router and on plain-object subrouter keys out of the document', async () => {
      /**
       * Main router description
       */
      const router = t.router({
        /**
         * Subrouter zod descriptions
         */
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
        sub: t.router({
          deep: baseProcedure
            .input(z.object({ id: z.number().describe('ID') }))
            .query(({ input }) => input.id),
        }),
        /**
         * Subrouter descriptions
         */
        subrouterInline: {
          /**
           * Hello Procedure details
           */
          hello: baseProcedure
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
            }),
        },
      });

      const doc = await generateOpenApiDoc(router);
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /subrouter.hello": {
            "description": "Hello zod Procedure details",
            "input": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Name of the user" },
                "children": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "child": { "type": "string", "description": "Child name" },
                      "gender": {
                        "type": "string",
                        "enum": ["female", "male", "other"],
                        "description": "Child gender",
                      },
                    },
                    "required": ["child", "gender"],
                    "additionalProperties": false,
                  },
                  "description": "An array of children",
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
              "description": "Input to the procedure",
            },
            "output": { "type": "string" },
          },
          "GET /sub.deep": {
            "input": {
              "type": "object",
              "properties": { "id": { "type": "number", "description": "ID" } },
              "required": ["id"],
              "additionalProperties": false,
            },
            "output": { "type": "number" },
          },
          "GET /subrouterInline.hello": {
            "description": "Hello Procedure details",
            "input": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "doc comment on name" },
                "children": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "properties": {
                      "child": { "type": "string", "description": "Child name" },
                      "gender": {
                        "type": "string",
                        "enum": ["female", "male", "other"],
                        "description": "Child gender",
                      },
                    },
                    "required": ["child", "gender"],
                    "additionalProperties": false,
                  },
                  "description": "children list",
                },
              },
              "required": ["name", "children"],
              "additionalProperties": false,
            },
            "output": { "$ref": "#/components/schemas/HelloInlineResponse" },
          },
          "#/components/schemas": {
            "HelloInlineResponse": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "description": "Name of the user" },
                "date": {
                  "type": "string",
                  "format": "date-time",
                  "description": "Date of the greeting",
                },
              },
              "required": ["name", "date"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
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
        'sub.deep': {
          input: { id: number };
          output: number;
        };
        'subrouterInline.hello': {
          input: {
            name: string;
            children: Array<{
              child: string;
              gender: 'female' | 'male' | 'other';
            }>;
          };
          output: { name: string; date: Date };
        };
      }>();
      const serialized = JSON.stringify(doc);

      expect(serialized).not.toContain('Main router description');
      expect(serialized).not.toContain('Subrouter zod descriptions');
      expect(serialized).not.toContain('Subrouter descriptions');
    });
  });

  describe('node_modules JSDoc', () => {
    it('keeps JSDoc from monorepo packages linked through node_modules', async () => {
      type MonorepoImportOutput = {
        requestInfo: TRPCRequestInfo;
      };

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure.query(() => ({}) as MonorepoImportOutput),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": { "output": { "$ref": "#/components/schemas/MonorepoImportOutput" } },
          "#/components/schemas": {
            "MonorepoImportOutput": {
              "type": "object",
              "properties": {
                "requestInfo": { "$ref": "#/components/schemas/TRPCRequestInfo" },
              },
              "required": ["requestInfo"],
              "additionalProperties": false,
            },
            "TRPCRequestInfo": {
              "type": "object",
              "properties": {
                "accept": {
                  "oneOf": [
                    { "type": "string", "const": "application/jsonl" },
                    { "type": "null" },
                  ],
                  "description": "The \`trpc-accept\` header.",
                },
                "type": {
                  "type": "string",
                  "enum": ["mutation", "query", "subscription", "unknown"],
                  "description": "The type of the procedures called.",
                },
                "isBatchCall": {
                  "type": "boolean",
                  "description": "Whether the request is a batch.",
                },
                "calls": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/TRPCRequestInfoProcedureCall",
                  },
                  "description": "The procedure calls in the request.",
                },
                "connectionParams": {
                  "oneOf": [
                    {
                      "type": "object",
                      "additionalProperties": { "type": "string" },
                      "description": "An object with string keys whose values may be \`undefined\`.",
                    },
                    { "type": "null" },
                  ],
                  "description": "The connection params the client sent with \`httpSubscriptionLink\` or\\n\`createWSClient\`.",
                },
                "signal": { "$ref": "#/components/schemas/AbortSignal" },
                "url": {
                  "type": ["string", "null"],
                  "description": "The request's URL, if known.",
                },
              },
              "required": [
                "accept",
                "type",
                "isBatchCall",
                "calls",
                "connectionParams",
                "signal",
                "url",
              ],
              "additionalProperties": false,
            },
            "TRPCRequestInfoProcedureCall": {
              "type": "object",
              "properties": {
                "path": { "type": "string" },
                "batchIndex": {
                  "type": "number",
                  "description": "The index of this call in a batch request.",
                },
              },
              "required": ["path", "batchIndex"],
              "additionalProperties": false,
            },
            "AbortSignal": {
              "type": "object",
              "properties": { "aborted": { "type": "boolean" }, "reason": {} },
              "required": ["aborted"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { requestInfo: RequestInfoMirror };
        };
      }>();
    });

    it('ignores JSDoc from external packages in the local node_modules', async () => {
      type LocalNodeModulesImportOutput = {
        diagnostic: Diagnostic;
      };

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure.query(
            () => ({}) as LocalNodeModulesImportOutput,
          ),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": { "$ref": "#/components/schemas/LocalNodeModulesImportOutput" },
          },
          "#/components/schemas": {
            "LocalNodeModulesImportOutput": {
              "type": "object",
              "properties": { "diagnostic": { "$ref": "#/components/schemas/Diagnostic" } },
              "required": ["diagnostic"],
              "additionalProperties": false,
            },
            "Diagnostic": {
              "type": "object",
              "properties": {
                "range": { "$ref": "#/components/schemas/Range" },
                "severity": { "type": "number", "enum": [1, 2, 3, 4] },
                "code": { "type": ["string", "number"] },
                "codeDescription": { "$ref": "#/components/schemas/CodeDescription" },
                "source": { "type": "string" },
                "message": { "type": "string" },
                "tags": {
                  "type": "array",
                  "items": { "type": "number", "enum": [1, 2] },
                },
                "relatedInformation": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/DiagnosticRelatedInformation",
                  },
                },
                "data": {},
              },
              "required": ["range", "message"],
              "additionalProperties": false,
            },
            "Range": {
              "type": "object",
              "properties": {
                "start": { "$ref": "#/components/schemas/Position" },
                "end": { "$ref": "#/components/schemas/Position" },
              },
              "required": ["start", "end"],
              "additionalProperties": false,
            },
            "Position": {
              "type": "object",
              "properties": {
                "line": { "type": "number" },
                "character": { "type": "number" },
              },
              "required": ["line", "character"],
              "additionalProperties": false,
            },
            "CodeDescription": {
              "type": "object",
              "properties": { "href": { "type": "string" } },
              "required": ["href"],
              "additionalProperties": false,
            },
            "DiagnosticRelatedInformation": {
              "type": "object",
              "properties": {
                "location": { "$ref": "#/components/schemas/Location" },
                "message": { "type": "string" },
              },
              "required": ["location", "message"],
              "additionalProperties": false,
            },
            "Location": {
              "type": "object",
              "properties": {
                "uri": { "type": "string" },
                "range": { "$ref": "#/components/schemas/Range" },
              },
              "required": ["uri", "range"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: { diagnostic: DiagnosticMirror };
        };
      }>();
    });

    it('ignores JSDoc from external packages in the root node_modules', async () => {
      type RootNodeModulesImportOutput = {
        aliasOptions: AliasOptions;
      };

      const doc = await generateOpenApiDoc(
        t.router({
          procedure: baseProcedure.query(
            () => ({}) as RootNodeModulesImportOutput,
          ),
        }),
      );
      await expect(doc).toBeValidOpenApiDoc();
      expect(doc).toMatchInlineSnapshot(`
        {
          "GET /procedure": {
            "output": { "$ref": "#/components/schemas/RootNodeModulesImportOutput" },
          },
          "#/components/schemas": {
            "RootNodeModulesImportOutput": {
              "type": "object",
              "properties": {
                "aliasOptions": {
                  "oneOf": [
                    {
                      "type": "array",
                      "items": { "$ref": "#/components/schemas/Alias" },
                    },
                    {
                      "type": "object",
                      "additionalProperties": { "type": "string" },
                    },
                  ],
                },
              },
              "required": ["aliasOptions"],
              "additionalProperties": false,
            },
            "Alias": {
              "type": "object",
              "properties": {
                "find": {
                  "oneOf": [
                    { "type": "string" },
                    { "$ref": "#/components/schemas/RegExp" },
                  ],
                },
                "replacement": { "type": "string" },
                "customResolver": {
                  "oneOf": [
                    { "$ref": "#/components/schemas/ResolverObject" },
                    { "type": "null" },
                  ],
                },
              },
              "required": ["find", "replacement"],
              "additionalProperties": false,
            },
            "RegExp": {
              "type": "object",
              "properties": {
                "source": { "type": "string" },
                "global": { "type": "boolean" },
                "ignoreCase": { "type": "boolean" },
                "multiline": { "type": "boolean" },
                "lastIndex": { "type": "number" },
                "flags": { "type": "string" },
                "sticky": { "type": "boolean" },
                "unicode": { "type": "boolean" },
                "dotAll": { "type": "boolean" },
                "hasIndices": { "type": "boolean" },
              },
              "required": [
                "source",
                "global",
                "ignoreCase",
                "multiline",
                "lastIndex",
                "flags",
                "sticky",
                "unicode",
                "dotAll",
                "hasIndices",
              ],
              "additionalProperties": false,
            },
            "ResolverObject": { "type": "object", "additionalProperties": false },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: void;
          output: {
            aliasOptions:
              | Array<AliasMirror>
              | {
                  [key: string]: string;
                };
          };
        };
      }>();
    });
  });
});
