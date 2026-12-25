import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type DisjointIntersection = { name: string } & { age: number };
type ConflictingIntersection = { id: string; label: string } & {
  id: number;
  extra: boolean;
};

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
