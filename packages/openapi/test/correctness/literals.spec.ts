import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type Status = 'active' | 'archived';

describe('literals', () => {
  it('documents zod string, number and boolean literals as const schemas', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              strLit: z.literal('hello'),
              numLit: z.literal(42),
              boolLit: z.literal(true),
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
              "strLit": { "type": "string", "const": "hello" },
              "numLit": { "type": "number", "const": 42 },
              "boolLit": { "type": "boolean", "const": true },
            },
            "required": ["strLit", "numLit", "boolLit"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "strLit": { "type": "string", "const": "hello" },
              "numLit": { "type": "number", "const": 42 },
              "boolLit": { "type": "boolean", "const": true },
            },
            "required": ["strLit", "numLit", "boolLit"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          strLit: 'hello';
          numLit: 42;
          boolLit: true;
        };
        output: {
          strLit: 'hello';
          numLit: 42;
          boolLit: true;
        };
      };
    }>();
  });

  it('infers a string literal output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => 'hello' as const),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "type": "string", "const": "hello" } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: 'hello';
      };
    }>();
  });

  it('infers a number literal output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => 42 as const),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "number", "const": 42 } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: 42;
      };
    }>();
  });

  it('infers a true literal output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => true as const),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "boolean", "const": true } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: true;
      };
    }>();
  });

  it('infers a false literal output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => false as const),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "type": "boolean", "const": false } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: false;
      };
    }>();
  });

  it('collapses a true | false union to boolean', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = true as true | false;
          return { flag: val };
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "flag": { "type": "boolean" } },
            "required": ["flag"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          flag: boolean;
        };
      };
    }>();
  });

  it('documents a zod union of string literals as an enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              color: z.union([
                z.literal('red'),
                z.literal('green'),
                z.literal('blue'),
              ]),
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
              "color": { "type": "string", "enum": ["blue", "green", "red"] },
            },
            "required": ["color"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "color": { "type": "string", "enum": ["blue", "green", "red"] },
            },
            "required": ["color"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          color: 'blue' | 'green' | 'red';
        };
        output: {
          color: 'blue' | 'green' | 'red';
        };
      };
    }>();
  });

  it('infers a string literal union property as an enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const status = 'active' as 'active' | 'inactive' | 'pending';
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
        input: void;
        output: {
          status: 'active' | 'inactive' | 'pending';
        };
      };
    }>();
  });

  it('infers a string literal union output as an enum', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Status => 'active'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "type": "string", "enum": ["active", "archived"] } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: 'active' | 'archived';
      };
    }>();
  });
});
