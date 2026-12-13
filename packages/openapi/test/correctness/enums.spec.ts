import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

enum Direction {
  Up = 'UP',
  Down = 'DOWN',
  Left = 'LEFT',
  Right = 'RIGHT',
}

enum NumericStatus {
  Active = 1,
  Inactive = 2,
  Pending = 3,
}

enum MixedEnum {
  Foo = 'FOO',
  Bar = 1,
  Baz = 'BAZ',
}

describe('enums', () => {
  it('documents a zod enum input and output as a string enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({ status: z.enum(['active', 'inactive', 'pending']) }),
          )
          .output(
            z.object({ status: z.enum(['active', 'inactive', 'pending']) }),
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
              "status": { "type": "string", "enum": ["active", "inactive", "pending"] },
            },
            "required": ["status"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "status": { "type": "string", "enum": ["active", "inactive", "pending"] },
            },
            "required": ["status"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          status: 'active' | 'inactive' | 'pending';
        };
        output: {
          status: 'active' | 'inactive' | 'pending';
        };
      };
    }>();
  });

  it('documents a zod nativeEnum as a string enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              direction: z.nativeEnum({
                Up: 'UP',
                Down: 'DOWN',
                Left: 'LEFT',
                Right: 'RIGHT',
              } as const),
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
              "direction": { "type": "string", "enum": ["DOWN", "LEFT", "RIGHT", "UP"] },
            },
            "required": ["direction"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "direction": { "type": "string", "enum": ["DOWN", "LEFT", "RIGHT", "UP"] },
            },
            "required": ["direction"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          direction: 'DOWN' | 'LEFT' | 'RIGHT' | 'UP';
        };
        output: {
          direction: 'DOWN' | 'LEFT' | 'RIGHT' | 'UP';
        };
      };
    }>();
  });

  it('infers a TypeScript string enum output as a string enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const dir = Direction.Up as Direction;
          return { direction: dir };
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "direction": { "type": "string", "enum": ["UP", "DOWN", "LEFT", "RIGHT"] },
            },
            "required": ["direction"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
        };
      };
    }>();
  });

  it('infers a TypeScript numeric enum output as a number enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const status = NumericStatus.Active as NumericStatus;
          return { status };
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "status": { "type": "number", "enum": [1, 2, 3] } },
            "required": ["status"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          status: 1 | 2 | 3;
        };
      };
    }>();
  });

  it('infers a TypeScript mixed string/number enum output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = MixedEnum.Foo as MixedEnum;
          return { value: val };
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "value": {
                "oneOf": [
                  { "type": "string", "const": "FOO" },
                  { "type": "number", "const": 1 },
                  { "type": "string", "const": "BAZ" },
                ],
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          value: 'FOO' | 1 | 'BAZ';
        };
      };
    }>();
  });
});
