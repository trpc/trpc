import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type DisjointIntersection = { name: string } & { age: number };
type ConflictingIntersection = { id: string; label: string } & {
  id: number;
  extra: boolean;
};
type NestedRecords<TDepth extends unknown[]> = TDepth extends [
  unknown,
  ...infer TRest,
]
  ? Record<string, NestedRecords<TRest>> & Record<string, unknown>
  : { leaf: string };
type SharedA = { a: string; b?: string };
type SharedB = { a?: string; b: string; label?: string };
interface User {
  id: string;
}
interface Timestamps {
  createdAt: string;
}
interface Entity {
  id: string;
  createdAt: string;
}
interface TreeNode {
  id: string;
  children: (TreeNode & Timestamps)[];
}

describe('intersections', () => {
  it('documents a zod intersection of objects', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.intersection(
              z.object({ id: z.number() }),
              z.object({ name: z.string(), email: z.string() }),
            ),
          )
          .mutation(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "id": { "type": "number" },
              "name": { "type": "string" },
              "email": { "type": "string" },
            },
            "required": ["id", "name", "email"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "id": { "type": "number" },
              "name": { "type": "string" },
              "email": { "type": "string" },
            },
            "required": ["id", "name", "email"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { id: number; name: string; email: string };
        output: { id: number; name: string; email: string };
      };
    }>();
  });

  it('merges a disjoint intersection into one object', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): DisjointIntersection => ({
          name: 'Alice',
          age: 30,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "name": { "type": "string" }, "age": { "type": "number" } },
            "required": ["name", "age"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { name: string; age: number };
      };
    }>();
  });

  it('keeps a record open in an intersection, in either order', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        recordFirst: baseProcedure
          .input(
            z.intersection(
              z.record(z.string(), z.unknown()),
              z.object({ id: z.string() }),
            ),
          )
          .mutation(({ input }) => input),
        objectFirst: baseProcedure
          .input(
            z.object({ id: z.string() }).and(z.record(z.string(), z.unknown())),
          )
          .mutation(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /recordFirst": {
          "input": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": {},
          },
          "output": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": {},
          },
        },
        "POST /objectFirst": {
          "input": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": {},
          },
          "output": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": {},
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      recordFirst: {
        input: { id: string; [key: string]: unknown };
        output: { id: string; [key: string]: unknown };
      };
      objectFirst: {
        input: { id: string; [key: string]: unknown };
        output: { id: string; [key: string]: unknown };
      };
    }>();
  });

  it('merges named types, whose closed components would reject each other', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        interfaces: baseProcedure.query((): User & Timestamps => ({
          id: '1',
          createdAt: 'now',
        })),
        record: baseProcedure.query((): User & Record<string, unknown> => ({
          id: '1',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /interfaces": {
          "output": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "createdAt": { "type": "string" } },
            "required": ["id", "createdAt"],
            "additionalProperties": false,
          },
        },
        "GET /record": {
          "output": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": {},
          },
        },
        "#/components/schemas": {
          "User": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
          "Timestamps": {
            "type": "object",
            "properties": { "createdAt": { "type": "string" } },
            "required": ["createdAt"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      interfaces: { input: void; output: { id: string; createdAt: string } };
      record: { input: void; output: { id: string; [key: string]: unknown } };
    }>();
  });

  it('combines the value types of two records', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        objects: baseProcedure.query(
          (): Record<string, { a: string }> &
            Record<string, { b: number }> => ({}),
        ),
        primitives: baseProcedure.query(
          (): Record<string, number> & Record<string, unknown> => ({}),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /objects": {
          "output": {
            "type": "object",
            "additionalProperties": {
              "type": "object",
              "properties": { "a": { "type": "string" }, "b": { "type": "number" } },
              "required": ["a", "b"],
              "additionalProperties": false,
            },
          },
        },
        "GET /primitives": {
          "output": { "type": "object", "additionalProperties": { "type": "number" } },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      objects: {
        input: void;
        output: { [key: string]: { a: string; b: number } };
      };
      primitives: { input: void; output: { [key: string]: number } };
    }>();
  });

  it('merges record value types that share a property, in either order', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        optionalLast: baseProcedure.query(
          (): Record<string, { a: string; b?: string }> &
            Record<string, { a?: string; b: string; label?: string }> => ({}),
        ),
        optionalFirst: baseProcedure.query(
          (): Record<string, { a?: string; b: string; label?: string }> &
            Record<string, { a: string; b?: string }> => ({}),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /optionalLast": {
          "output": {
            "type": "object",
            "additionalProperties": {
              "type": "object",
              "properties": {
                "a": { "type": "string" },
                "b": { "type": "string" },
                "label": { "type": "string" },
              },
              "required": ["a", "b"],
              "additionalProperties": false,
            },
          },
        },
        "GET /optionalFirst": {
          "output": {
            "type": "object",
            "additionalProperties": {
              "type": "object",
              "properties": {
                "a": { "type": "string" },
                "b": { "type": "string" },
                "label": { "type": "string" },
              },
              "required": ["b", "a"],
              "additionalProperties": false,
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      optionalLast: {
        input: void;
        output: { [key: string]: { a: string; b: string; label?: string } };
      };
      optionalFirst: {
        input: void;
        output: { [key: string]: { a: string; b: string; label?: string } };
      };
    }>();
  });

  it('merges named record value types that share a property inside a union', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        nullable: baseProcedure.query(
          (): Record<string, SharedA | null> &
            Record<string, SharedB | null> => ({}),
        ),
        union: baseProcedure.query(
          (): Record<string, SharedA | string> &
            Record<string, SharedB | string> => ({}),
        ),
        withProperty: baseProcedure.query(
          (): { id: string } & Record<string, SharedA | string> &
            Record<string, SharedB | string> => ({ id: '1' }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /nullable": {
          "output": {
            "type": "object",
            "additionalProperties": {
              "oneOf": [
                {
                  "type": "object",
                  "properties": {
                    "a": { "type": "string" },
                    "b": { "type": "string" },
                    "label": { "type": "string" },
                  },
                  "required": ["a", "b"],
                  "additionalProperties": false,
                },
                { "type": "null" },
              ],
            },
          },
        },
        "GET /union": {
          "output": {
            "type": "object",
            "additionalProperties": {
              "oneOf": [
                { "type": "string" },
                {
                  "type": "object",
                  "properties": {
                    "a": { "type": "string" },
                    "b": { "type": "string" },
                    "label": { "type": "string" },
                  },
                  "required": ["a", "b"],
                  "additionalProperties": false,
                },
              ],
            },
          },
        },
        "GET /withProperty": {
          "output": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": {
              "oneOf": [
                { "type": "string" },
                {
                  "type": "object",
                  "properties": {
                    "a": { "type": "string" },
                    "b": { "type": "string" },
                    "label": { "type": "string" },
                  },
                  "required": ["a", "b"],
                  "additionalProperties": false,
                },
              ],
            },
          },
        },
        "#/components/schemas": {
          "SharedA": {
            "type": "object",
            "properties": { "a": { "type": "string" }, "b": { "type": "string" } },
            "required": ["a"],
            "additionalProperties": false,
          },
          "SharedB": {
            "type": "object",
            "properties": {
              "a": { "type": "string" },
              "b": { "type": "string" },
              "label": { "type": "string" },
            },
            "required": ["b"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      nullable: {
        input: void;
        output: {
          [key: string]: { a: string; b: string; label?: string } | null;
        };
      };
      union: {
        input: void;
        output: {
          [key: string]: { a: string; b: string; label?: string } | string;
        };
      };
      withProperty: {
        input: void;
        output: {
          id: string;
          [key: string]: { a: string; b: string; label?: string } | string;
        };
      };
    }>();
  });

  it.fails('merges record value types whose shared property has different schemas (known failure: an allOf of closed schemas that refuses the other keys of each side)', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<string, { a: string; b?: string }> &
            Record<string, { a: 'x'; c?: string }> => ({}),
        ),
      }),
    );
    expect(doc.paths?.['/procedure']?.get?.responses?.['200']).toMatchObject({
      content: {
        'application/json': {
          schema: {
            properties: {
              result: {
                properties: {
                  data: {
                    additionalProperties: {
                      properties: {
                        a: expect.anything(),
                        b: { type: 'string' },
                        c: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  });

  it('nests the value types of a record intersection 14 levels deep', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): NestedRecords<
            [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
          > => ({}),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    let data: object = {
      type: 'object',
      properties: { leaf: { type: 'string' } },
      required: ['leaf'],
    };
    for (let level = 0; level < 14; level++) {
      data = { type: 'object', additionalProperties: data };
    }
    expect(doc.paths?.['/procedure']?.get?.responses?.['200']).toMatchObject({
      content: {
        'application/json': {
          schema: { properties: { result: { properties: { data } } } },
        },
      },
    });
  });

  it('merges a named type with an object that repeats one of its properties', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Entity & { id: string; name: string } => ({
            id: '1',
            createdAt: 'now',
            name: 'a',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "createdAt": { "type": "string" },
              "name": { "type": "string" },
            },
            "required": ["id", "createdAt", "name"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "Entity": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "createdAt": { "type": "string" } },
            "required": ["id", "createdAt"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { id: string; createdAt: string; name: string };
      };
    }>();
  });

  it('merges two inline objects that share a property', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { id: string; a: string } & { id: string; b: number } => ({
            id: '1',
            a: 'a',
            b: 1,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "a": { "type": "string" },
              "b": { "type": "number" },
            },
            "required": ["id", "a", "b"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { id: string; a: string; b: number } };
    }>();
  });

  it.fails('merges a recursive named type intersected with another (known failure: each child is an allOf of closed $refs)', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): TreeNode => ({
          id: '1',
          children: [],
        })),
      }),
    );
    expect(doc.components?.schemas?.['TreeNode']).toMatchObject({
      properties: {
        children: {
          items: {
            type: 'object',
            properties: { createdAt: { type: 'string' } },
          },
        },
      },
    });
  });

  it.fails('keeps a numeric index signature after a string one (known failure: the numeric-key value type is dropped)', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<string, { a: string }> &
            Record<number, { b: number }> => ({}),
        ),
      }),
    );
    expect(
      JSON.stringify(doc.paths?.['/procedure']?.get?.responses?.['200']),
    ).toContain('"b":{"type":"number"}');
  });

  it.fails('keeps a numeric index signature before a string one (known failure: the numeric-key value type is dropped)', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<number, { b: number }> &
            Record<string, { a: string }> => ({}),
        ),
      }),
    );
    expect(
      JSON.stringify(doc.paths?.['/procedure']?.get?.responses?.['200']),
    ).toContain('"b":{"type":"number"}');
  });

  it('uses allOf for an intersection with conflicting property types', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          () =>
            ({
              id: 1,
              label: 'test',
              extra: true,
            }) as ConflictingIntersection,
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "allOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string" }, "label": { "type": "string" } },
                "required": ["id", "label"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "id": { "type": "number" }, "extra": { "type": "boolean" } },
                "required": ["id", "extra"],
                "additionalProperties": false,
              },
            ],
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { id: string; label: string } & { id: number; extra: boolean };
      };
    }>();
  });
});
