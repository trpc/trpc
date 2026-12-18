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

  it('documents an interface or a class that extends an array as an array', async () => {
    interface Page extends Array<{ id: number }> {
      total: number;
    }
    class Stack extends Array<number> {}
    const doc = await generateOpenApiDoc(
      t.router({
        page: baseProcedure.query(
          () => Object.assign([], { total: 0 }) as Page,
        ),
        stack: baseProcedure.query(() => new Stack()),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /page": {
          "output": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": { "id": { "type": "number" } },
              "required": ["id"],
              "additionalProperties": false,
            },
          },
        },
        "GET /stack": { "output": { "type": "array", "items": { "type": "number" } } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      page: { input: void; output: Array<{ id: number }> };
      stack: { input: void; output: Array<number> };
    }>();
  });

  it('keeps input and output apart for the elements of an array interface', async () => {
    interface Slots extends ReadonlyArray<string | undefined> {}
    interface Day {
      slots: Slots;
    }
    interface Cells extends Array<{ value: unknown }> {}
    interface Row {
      cells: Cells;
    }
    const doc = await generateOpenApiDoc(
      t.router({
        day: baseProcedure
          .input((value) => value as Day)
          .query(({ input }) => input),
        row: baseProcedure
          .input((value) => value as Row)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /day": {
          "input": { "$ref": "#/components/schemas/Day" },
          "output": { "$ref": "#/components/schemas/Day2" },
        },
        "GET /row": {
          "input": { "$ref": "#/components/schemas/RowInput" },
          "output": { "$ref": "#/components/schemas/Row" },
        },
        "#/components/schemas": {
          "Day": {
            "type": "object",
            "properties": { "slots": { "type": "array", "items": { "type": "string" } } },
            "required": ["slots"],
            "additionalProperties": false,
          },
          "Day2": {
            "type": "object",
            "properties": {
              "slots": { "type": "array", "items": { "type": ["string", "null"] } },
            },
            "required": ["slots"],
            "additionalProperties": false,
          },
          "RowInput": {
            "type": "object",
            "properties": {
              "cells": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "value": {} },
                  "required": ["value"],
                  "additionalProperties": false,
                },
              },
            },
            "required": ["cells"],
            "additionalProperties": false,
          },
          "Row": {
            "type": "object",
            "properties": {
              "cells": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "value": {} },
                  "additionalProperties": false,
                },
              },
            },
            "required": ["cells"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      day: {
        input: { slots: Array<string> };
        output: { slots: Array<string | null> };
      };
      row: {
        input: { cells: Array<{ value: unknown }> };
        output: { cells: Array<{ value?: unknown }> };
      };
    }>();
  });

  it.fails('documents an interface that extends a tuple as a tuple (known failure: an array of its element types)', async () => {
    type Pair = [string, number];
    interface NamedPair extends Pair {}
    const doc = await generateOpenApiDoc(
      t.router({
        pair: baseProcedure.query((): NamedPair => ['a', 1]),
      }),
    );
    await expect(doc).toGenerateHeyApiTypes<{
      pair: { input: void; output: [string, number] };
    }>();
  });

  it('uses anyOf for two array branches', async () => {
    type ArrayUnion = { x: string }[] | { y: number }[];
    const doc = await generateOpenApiDoc(
      t.router({
        arrayOutput: baseProcedure.query((): ArrayUnion => []),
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
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      arrayOutput: {
        input: void;
        output: Array<{ x: string }> | Array<{ y: number }>;
      };
    }>();
  });
});
