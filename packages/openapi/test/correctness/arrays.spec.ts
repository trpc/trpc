import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('arrays', () => {
  it('documents zod arrays of primitives, objects and arrays', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              tags: z.array(z.string()),
              items: z.array(
                z.object({
                  id: z.number(),
                  label: z.string(),
                  active: z.boolean(),
                }),
              ),
              matrix: z.array(z.array(z.number())),
            }),
          )
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "tags": { "type": "array", "items": { "type": "string" } },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "number" },
                    "label": { "type": "string" },
                    "active": { "type": "boolean" },
                  },
                  "required": ["id", "label", "active"],
                  "additionalProperties": false,
                },
              },
              "matrix": {
                "type": "array",
                "items": { "type": "array", "items": { "type": "number" } },
              },
            },
            "required": ["tags", "items", "matrix"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "tags": { "type": "array", "items": { "type": "string" } },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "number" },
                    "label": { "type": "string" },
                    "active": { "type": "boolean" },
                  },
                  "required": ["id", "label", "active"],
                  "additionalProperties": false,
                },
              },
              "matrix": {
                "type": "array",
                "items": { "type": "array", "items": { "type": "number" } },
              },
            },
            "required": ["tags", "items", "matrix"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          tags: Array<string>;
          items: Array<{
            id: number;
            label: string;
            active: boolean;
          }>;
          matrix: Array<Array<number>>;
        };
        output: {
          tags: Array<string>;
          items: Array<{
            id: number;
            label: string;
            active: boolean;
          }>;
          matrix: Array<Array<number>>;
        };
      };
    }>();
  });

  it('infers an array of objects output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => [
          { id: 1, name: 'Alice', active: true },
          { id: 2, name: 'Bob', active: false },
        ]),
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
              "properties": {
                "id": { "type": "number" },
                "name": { "type": "string" },
                "active": { "type": "boolean" },
              },
              "required": ["id", "name", "active"],
              "additionalProperties": false,
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<{
          id: number;
          name: string;
          active: boolean;
        }>;
      };
    }>();
  });

  it('infers an array of objects output from a procedure in a nested router', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        user: t.router({
          list: baseProcedure.query(() => [{ id: 1, name: 'Alice' }]),
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /user.list": {
          "output": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": { "id": { "type": "number" }, "name": { "type": "string" } },
              "required": ["id", "name"],
              "additionalProperties": false,
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      'user.list': {
        input: void;
        output: Array<{
          id: number;
          name: string;
        }>;
      };
    }>();
  });

  it('infers a nested number[][] output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => [
          [1, 2, 3],
          [4, 5, 6],
        ]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "items": { "type": "array", "items": { "type": "number" } },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<Array<number>>;
      };
    }>();
  });

  it('keeps array elements that cannot be undefined non-nullable', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): string[] => ['a']),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "type": "array", "items": { "type": "string" } } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<string>;
      };
    }>();
  });

  it('uses anyOf for two array branches', async () => {
    type ArrayUnion = { x: string }[] | { y: number }[];
    const doc = await generateOpenApiDoc(
      t.router({
        arrayOutput: baseProcedure.query((): ArrayUnion => []),
        arrayInput: baseProcedure
          .input(z.custom<ArrayUnion>())
          .mutation(({ input }) => input.length),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /arrayOutput": {
          "output": {
            "anyOf": [
              {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "x": { "type": "string" } },
                  "required": ["x"],
                  "additionalProperties": false,
                },
              },
              {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "y": { "type": "number" } },
                  "required": ["y"],
                  "additionalProperties": false,
                },
              },
            ],
          },
        },
        "POST /arrayInput": {
          "input": {
            "anyOf": [
              {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "x": { "type": "string" } },
                  "required": ["x"],
                  "additionalProperties": false,
                },
              },
              {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "y": { "type": "number" } },
                  "required": ["y"],
                  "additionalProperties": false,
                },
              },
            ],
          },
          "output": { "type": "number" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      arrayOutput: {
        input: void;
        output: Array<{ x: string }> | Array<{ y: number }>;
      };
      arrayInput: {
        input: Array<{ x: string }> | Array<{ y: number }>;
        output: number;
      };
    }>();
  });
});
