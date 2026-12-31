import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type StrictTriple = [string, number, boolean];
type PairWithOptionalMeta = [string, number?];
type PairWithExplicitUndefined = [string | undefined, number];
type TrailingRest = [string, ...number[]];
type OptionalThenRest = [string, number?, ...boolean[]];
type LeadingRest = [...string[], number];

describe('tuples', () => {
  it('documents zod tuples as fixed-length prefixItems arrays', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              pair: z.tuple([z.string(), z.number()]),
              triple: z.tuple([z.string(), z.number(), z.boolean()]),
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
              "pair": {
                "type": "array",
                "prefixItems": [{ "type": "string" }, { "type": "number" }],
                "items": false,
                "minItems": 2,
                "maxItems": 2,
              },
              "triple": {
                "type": "array",
                "prefixItems": [
                  { "type": "string" },
                  { "type": "number" },
                  { "type": "boolean" },
                ],
                "items": false,
                "minItems": 3,
                "maxItems": 3,
              },
            },
            "required": ["pair", "triple"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "pair": {
                "type": "array",
                "prefixItems": [{ "type": "string" }, { "type": "number" }],
                "items": false,
                "minItems": 2,
                "maxItems": 2,
              },
              "triple": {
                "type": "array",
                "prefixItems": [
                  { "type": "string" },
                  { "type": "number" },
                  { "type": "boolean" },
                ],
                "items": false,
                "minItems": 3,
                "maxItems": 3,
              },
            },
            "required": ["pair", "triple"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { pair: [string, number]; triple: [string, number, boolean] };
        output: { pair: [string, number]; triple: [string, number, boolean] };
      };
    }>();
  });

  it('omits prefixItems for an empty tuple', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.input(z.tuple([])).query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "array",
            "const": [],
            "items": false,
            "minItems": 0,
            "maxItems": 0,
          },
          "output": {
            "type": "array",
            "const": [],
            "items": false,
            "minItems": 0,
            "maxItems": 0,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: []; output: [] };
    }>();
  });

  it('keeps overlapping branches with identical empty tuples in anyOf', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { args: []; a?: string } | { args: []; b?: number } => ({
            args: [],
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "anyOf": [
              {
                "type": "object",
                "properties": {
                  "args": {
                    "type": "array",
                    "const": [],
                    "items": false,
                    "minItems": 0,
                    "maxItems": 0,
                  },
                  "a": { "type": "string" },
                },
                "required": ["args"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "args": {
                    "type": "array",
                    "const": [],
                    "items": false,
                    "minItems": 0,
                    "maxItems": 0,
                  },
                  "b": { "type": "number" },
                },
                "required": ["args"],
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
        output: { args: []; a?: string } | { args: []; b?: number };
      };
    }>();
  });

  it('skips empty tuples when selecting a union discriminator', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { args: []; kind: 'a' } | { args: []; kind: 'b'; n: number } => ({
            args: [],
            kind: 'a',
          }),
        ),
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
                  "args": {
                    "type": "array",
                    "const": [],
                    "items": false,
                    "minItems": 0,
                    "maxItems": 0,
                  },
                  "kind": { "type": "string", "const": "a" },
                },
                "required": ["args", "kind"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "args": {
                    "type": "array",
                    "const": [],
                    "items": false,
                    "minItems": 0,
                    "maxItems": 0,
                  },
                  "kind": { "type": "string", "const": "b" },
                  "n": { "type": "number" },
                },
                "required": ["args", "kind", "n"],
                "additionalProperties": false,
              },
            ],
            "discriminator": { "propertyName": "kind" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { args: []; kind: 'a' } | { args: []; kind: 'b'; n: number };
      };
    }>();
  });

  it('infers a fixed [string, number] tuple output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ['hello', 42] as [string, number]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [{ "type": "string" }, { "type": "number" }],
            "items": false,
            "minItems": 2,
            "maxItems": 2,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string, number];
      };
    }>();
  });

  it('keeps a tuple without optional elements fully required', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): StrictTriple => ['hello', 42, true]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [
              { "type": "string" },
              { "type": "number" },
              { "type": "boolean" },
            ],
            "items": false,
            "minItems": 3,
            "maxItems": 3,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string, number, boolean];
      };
    }>();
  });

  it('only requires the tuple elements before the first optional one', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): PairWithOptionalMeta => ['hello']),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [{ "type": "string" }, { "type": ["number", "null"] }],
            "items": false,
            "minItems": 1,
            "maxItems": 2,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string, number | null];
      };
    }>();
  });

  it('requires an element typed T | undefined and allows null for it', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): PairWithExplicitUndefined => [
          'hello',
          42,
        ]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [{ "type": ["string", "null"] }, { "type": "number" }],
            "items": false,
            "minItems": 2,
            "maxItems": 2,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string | null, number];
      };
    }>();
  });

  it('turns a trailing rest element into repeated items without a length cap', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): TrailingRest => ['hello', 1, 2, 3]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [{ "type": "string" }],
            "items": { "type": "number" },
            "minItems": 1,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string, number];
      };
    }>();
  });

  it('keeps optional elements before a rest element optional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): OptionalThenRest => [
          'hello',
          1,
          true,
        ]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [{ "type": "string" }, { "type": ["number", "null"] }],
            "items": { "type": "boolean" },
            "minItems": 1,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string, number | null, boolean];
      };
    }>();
  });

  it('falls back to a permissive array for a leading rest element', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): LeadingRest => ['a', 'b', 1]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "items": { "anyOf": [{ "type": "string" }, { "type": "number" }] },
            "minItems": 1,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<string | number>;
      };
    }>();
  });

  it('allows null for a rest element that may be undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): [string, ...(number | undefined)[]] => ['hello', 1, undefined],
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [{ "type": "string" }],
            "items": { "type": ["number", "null"] },
            "minItems": 1,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: [string, number | null];
      };
    }>();
  });

  it('infers a readonly tuple of string literals', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ['red', 'green', 'blue'] as const),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "prefixItems": [
              { "type": "string", "const": "red" },
              { "type": "string", "const": "green" },
              { "type": "string", "const": "blue" },
            ],
            "items": false,
            "minItems": 3,
            "maxItems": 3,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: ['red', 'green', 'blue'];
      };
    }>();
  });
});
