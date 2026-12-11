import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type WithBigInt = {
  id: bigint;
};

type NeverField = {
  valid: string;
  impossible?: never;
};

describe('primitives', () => {
  it('infers a number output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => 123),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "number" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: number;
      };
    }>();
  });

  it('infers a boolean output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): boolean => false),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "boolean" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: boolean;
      };
    }>();
  });

  it('documents an inferred bigint as an integer with format bigint', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          amount: BigInt(9007199254740991),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "amount": { "type": "integer", "format": "bigint" } },
            "required": ["amount"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          amount: bigint;
        };
      };
    }>();
  });

  it('documents a bigint property of a named type component as an integer with format bigint', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): WithBigInt => ({
          id: BigInt(123),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/WithBigInt" } },
        "#/components/schemas": {
          "WithBigInt": {
            "type": "object",
            "properties": { "id": { "type": "integer", "format": "bigint" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          id: bigint;
        };
      };
    }>();
  });

  it('documents a zod bigint input and output as an integer with format bigint', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ id: z.string(), amount: z.bigint() }))
          .output(z.object({ id: z.string(), amount: z.bigint() }))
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
              "id": { "type": "string" },
              "amount": { "type": "integer", "format": "bigint" },
            },
            "required": ["id", "amount"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "amount": { "type": "integer", "format": "bigint" },
            },
            "required": ["id", "amount"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          id: string;
          amount: bigint;
        };
        output: {
          id: string;
          amount: bigint;
        };
      };
    }>();
  });

  it('documents zod any and unknown properties as unconstrained schemas', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              anything: z.any(),
              something: z.unknown(),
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
            "properties": { "anything": {}, "something": {} },
            "required": ["anything", "something"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": { "anything": {}, "something": {} },
            "required": ["anything", "something"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          anything: unknown;
          something: unknown;
        };
        output: {
          anything: unknown;
          something: unknown;
        };
      };
    }>();
  });

  it('documents a null output as type null', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => null),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "null" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: null;
      };
    }>();
  });

  it('keeps an optional never property without breaking the object schema', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): NeverField => ({
          valid: 'hello',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/NeverField" } },
        "#/components/schemas": {
          "NeverField": {
            "type": "object",
            "properties": { "valid": { "type": "string" }, "impossible": {} },
            "required": ["valid"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { valid: string; impossible?: unknown };
      };
    }>();
  });
});
