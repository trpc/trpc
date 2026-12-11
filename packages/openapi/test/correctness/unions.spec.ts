import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type Size = 'small' | 'large' | (string & {});
type TextBlock = { type: 'text'; content: string };
type ImageBlock = { type: 'image'; url: string; width: number; height: number };
type VideoBlock = { type: 'video'; url: string; duration: number };

type PerfLeft0 = { x?: string };
type PerfRight0 = { x?: number };
type PerfLeft1 = { a: PerfLeft0; b: PerfLeft0; c: PerfLeft0; d: PerfLeft0 };
type PerfRight1 = {
  a: PerfRight0;
  b: PerfRight0;
  c: PerfRight0;
  d: PerfRight0;
};
type PerfLeft2 = { a: PerfLeft1; b: PerfLeft1; c: PerfLeft1; d: PerfLeft1 };
type PerfRight2 = {
  a: PerfRight1;
  b: PerfRight1;
  c: PerfRight1;
  d: PerfRight1;
};
type PerfLeft3 = { a: PerfLeft2; b: PerfLeft2; c: PerfLeft2; d: PerfLeft2 };
type PerfRight3 = {
  a: PerfRight2;
  b: PerfRight2;
  c: PerfRight2;
  d: PerfRight2;
};
type PerfLeft4 = { a: PerfLeft3; b: PerfLeft3; c: PerfLeft3; d: PerfLeft3 };
type PerfRight4 = {
  a: PerfRight3;
  b: PerfRight3;
  c: PerfRight3;
  d: PerfRight3;
};
type PerfLeft5 = { a: PerfLeft4; b: PerfLeft4; c: PerfLeft4; d: PerfLeft4 };
type PerfRight5 = {
  a: PerfRight4;
  b: PerfRight4;
  c: PerfRight4;
  d: PerfRight4;
};
type PerfLeft6 = { a: PerfLeft5; b: PerfLeft5; c: PerfLeft5; d: PerfLeft5 };
type PerfRight6 = {
  a: PerfRight5;
  b: PerfRight5;
  c: PerfRight5;
  d: PerfRight5;
};
type PerfLeft7 = { a: PerfLeft6; b: PerfLeft6; c: PerfLeft6; d: PerfLeft6 };
type PerfRight7 = {
  a: PerfRight6;
  b: PerfRight6;
  c: PerfRight6;
  d: PerfRight6;
};
type PerfLeft8 = { a: PerfLeft7; b: PerfLeft7; c: PerfLeft7; d: PerfLeft7 };
type PerfRight8 = {
  a: PerfRight7;
  b: PerfRight7;
  c: PerfRight7;
  d: PerfRight7;
};
type PerfLeft9 = { a: PerfLeft8; b: PerfLeft8; c: PerfLeft8; d: PerfLeft8 };
type PerfRight9 = {
  a: PerfRight8;
  b: PerfRight8;
  c: PerfRight8;
  d: PerfRight8;
};
type PerfLeft10 = { a: PerfLeft9; b: PerfLeft9; c: PerfLeft9; d: PerfLeft9 };
type PerfRight10 = {
  a: PerfRight9;
  b: PerfRight9;
  c: PerfRight9;
  d: PerfRight9;
};
type PerfLeft11 = {
  a: PerfLeft10;
  b: PerfLeft10;
  c: PerfLeft10;
  d: PerfLeft10;
};
type PerfRight11 = {
  a: PerfRight10;
  b: PerfRight10;
  c: PerfRight10;
  d: PerfRight10;
};
type PerfLeft12 = {
  a: PerfLeft11;
  b: PerfLeft11;
  c: PerfLeft11;
  d: PerfLeft11;
};
type PerfRight12 = {
  a: PerfRight11;
  b: PerfRight11;
  c: PerfRight11;
  d: PerfRight11;
};
type PerfLeft13 = {
  a: PerfLeft12;
  b: PerfLeft12;
  c: PerfLeft12;
  d: PerfLeft12;
};
type PerfRight13 = {
  a: PerfRight12;
  b: PerfRight12;
  c: PerfRight12;
  d: PerfRight12;
};
type PerfLeft14 = {
  a: PerfLeft13;
  b: PerfLeft13;
  c: PerfLeft13;
  d: PerfLeft13;
};
type PerfRight14 = {
  a: PerfRight13;
  b: PerfRight13;
  c: PerfRight13;
  d: PerfRight13;
};
type PerfLeft15 = {
  a: PerfLeft14;
  b: PerfLeft14;
  c: PerfLeft14;
  d: PerfLeft14;
};
type PerfRight15 = {
  a: PerfRight14;
  b: PerfRight14;
  c: PerfRight14;
  d: PerfRight14;
};

describe('unions', () => {
  it('adds a discriminator to a zod discriminated union input', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.discriminatedUnion('type', [
              z.object({ type: z.literal('text'), content: z.string() }),
              z.object({
                type: z.literal('image'),
                url: z.string(),
                width: z.number(),
                height: z.number(),
              }),
              z.object({
                type: z.literal('video'),
                url: z.string(),
                duration: z.number(),
              }),
            ]),
          )
          .mutation(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "oneOf": [
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "text" },
                  "content": { "type": "string" },
                },
                "required": ["type", "content"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "image" },
                  "url": { "type": "string" },
                  "width": { "type": "number" },
                  "height": { "type": "number" },
                },
                "required": ["type", "url", "width", "height"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "video" },
                  "url": { "type": "string" },
                  "duration": { "type": "number" },
                },
                "required": ["type", "url", "duration"],
                "additionalProperties": false,
              },
            ],
            "discriminator": { "propertyName": "type" },
          },
          "output": {
            "oneOf": [
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "text" },
                  "content": { "type": "string" },
                },
                "required": ["type", "content"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "image" },
                  "url": { "type": "string" },
                  "width": { "type": "number" },
                  "height": { "type": "number" },
                },
                "required": ["type", "url", "width", "height"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "video" },
                  "url": { "type": "string" },
                  "duration": { "type": "number" },
                },
                "required": ["type", "url", "duration"],
                "additionalProperties": false,
              },
            ],
            "discriminator": { "propertyName": "type" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: TextBlock | ImageBlock | VideoBlock;
        output: TextBlock | ImageBlock | VideoBlock;
      };
    }>();
  });

  it('adds a discriminator to a zod discriminated union output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              title: z.string(),
              body: z.string(),
              tags: z.array(z.string()).optional(),
              metadata: z.record(z.string(), z.unknown()).optional(),
            }),
          )
          .output(
            z.discriminatedUnion('status', [
              z.object({
                status: z.literal('success'),
                id: z.number(),
                createdAt: z.string(),
              }),
              z.object({
                status: z.literal('error'),
                message: z.string(),
                code: z.number(),
              }),
            ]),
          )
          .mutation(({ input: _input }) => ({
            status: 'success' as const,
            id: 1,
            createdAt: new Date().toISOString(),
          })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "title": { "type": "string" },
              "body": { "type": "string" },
              "tags": { "type": "array", "items": { "type": "string" } },
              "metadata": { "type": "object", "additionalProperties": {} },
            },
            "required": ["title", "body"],
            "additionalProperties": false,
          },
          "output": {
            "oneOf": [
              {
                "type": "object",
                "properties": {
                  "status": { "type": "string", "const": "success" },
                  "id": { "type": "number" },
                  "createdAt": { "type": "string" },
                },
                "required": ["status", "id", "createdAt"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "status": { "type": "string", "const": "error" },
                  "message": { "type": "string" },
                  "code": { "type": "number" },
                },
                "required": ["status", "message", "code"],
                "additionalProperties": false,
              },
            ],
            "discriminator": { "propertyName": "status" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          title: string;
          body: string;
          tags?: Array<string>;
          metadata?: { [key: string]: unknown };
        };
        output:
          | { status: 'success'; id: number; createdAt: string }
          | { status: 'error'; message: string; code: number };
      };
    }>();
  });

  it('adds a discriminator to an inferred discriminated union output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.mutation(() => {
          const result =
            Math.random() > 0.5
              ? { type: 'success' as const, id: 1, createdAt: '2024-01-01' }
              : { type: 'error' as const, message: 'fail', code: 500 };
          return result;
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "output": {
            "oneOf": [
              {
                "type": "object",
                "properties": {
                  "type": { "type": "string", "const": "success" },
                  "id": { "type": "number" },
                  "createdAt": { "type": "string" },
                  "message": {},
                  "code": {},
                },
                "required": ["type", "id", "createdAt"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": {
                  "id": {},
                  "createdAt": {},
                  "type": { "type": "string", "const": "error" },
                  "message": { "type": "string" },
                  "code": { "type": "number" },
                },
                "required": ["type", "message", "code"],
                "additionalProperties": false,
              },
            ],
            "discriminator": { "propertyName": "type" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output:
          | {
              type: 'success';
              id: number;
              createdAt: string;
              message?: unknown;
              code?: unknown;
            }
          | {
              id?: unknown;
              createdAt?: unknown;
              type: 'error';
              message: string;
              code: number;
            };
      };
    }>();
  });

  it('documents a zod union of primitives without a discriminator', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              value: z.union([z.string(), z.number(), z.boolean()]),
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
            "properties": { "value": { "type": ["string", "number", "boolean"] } },
            "required": ["value"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": { "value": { "type": ["string", "number", "boolean"] } },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { value: string | number | boolean };
        output: { value: string | number | boolean };
      };
    }>();
  });

  it('infers a string | number | boolean property', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = 'hello' as string | number | boolean;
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
            "properties": { "value": { "type": ["string", "number", "boolean"] } },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { value: string | number | boolean };
      };
    }>();
  });

  it('documents Date | string as a plain string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Date | string => new Date()),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it('documents Date | string | null as a nullable string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Date | string | null => null),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": ["string", "null"] } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string | null;
      };
    }>();
  });

  it('documents string literals widened with string & {} as a string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Size => 'small'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it('keeps union members of different types in oneOf', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): 'auto' | number => 'auto'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "oneOf": [{ "type": "number" }, { "type": "string", "const": "auto" }],
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: number | 'auto';
      };
    }>();
  });

  it('treats integer and number as overlapping', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { value: bigint } | { value: number } => ({ value: 1 }),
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
                "properties": { "value": { "type": "integer", "format": "bigint" } },
                "required": ["value"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "value": { "type": "number" } },
                "required": ["value"],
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
        output: { value: bigint } | { value: number };
      };
    }>();
  });

  it('treats bare integer and number unions as overlapping', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): bigint | number => 1),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "anyOf": [{ "type": "number" }, { "type": "integer", "format": "bigint" }],
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: bigint | number;
      };
    }>();
  });

  it('uses anyOf when relaxed output branches overlap, and oneOf for strict inputs', async () => {
    type RelaxedUnion = { id: string; payload: any } | { id: 'ok' };
    const doc = await generateOpenApiDoc(
      t.router({
        relaxedUnionOutput: baseProcedure.query((): RelaxedUnion => ({
          id: 'ok',
        })),
        relaxedUnionWithPayload: baseProcedure.query((): RelaxedUnion => ({
          id: 'x',
          payload: undefined,
        })),
        relaxedUnionInput: baseProcedure
          .input(z.custom<RelaxedUnion>())
          .mutation(({ input }) => input.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /relaxedUnionOutput": {
          "output": {
            "anyOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string" }, "payload": {} },
                "required": ["id"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "GET /relaxedUnionWithPayload": {
          "output": {
            "anyOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string" }, "payload": {} },
                "required": ["id"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "POST /relaxedUnionInput": {
          "input": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string" }, "payload": {} },
                "required": ["id", "payload"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
            ],
          },
          "output": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      relaxedUnionOutput: {
        input: void;
        output: { id: string; payload?: unknown } | { id: 'ok' };
      };
      relaxedUnionWithPayload: {
        input: void;
        output: { id: string; payload?: unknown } | { id: 'ok' };
      };
      relaxedUnionInput: {
        input: { id: string; payload: unknown } | { id: 'ok' };
        output: string;
      };
    }>();
  });

  it('uses anyOf for a callable projection that overlaps a union branch', async () => {
    type CallableResult = ((() => void) & { id: string }) | { id: 'ok' };
    const doc = await generateOpenApiDoc(
      t.router({
        callableResultOutput: baseProcedure.query((): CallableResult =>
          Object.assign(() => undefined, {
            id: 'ok',
            toJSON: () => ({ id: 'ok' }),
          }),
        ),
        callableResultInput: baseProcedure
          .input(z.custom<CallableResult>())
          .mutation(({ input }) => input.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /callableResultOutput": {
          "output": {
            "anyOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "id": { "type": "string" } },
                "required": ["id"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "POST /callableResultInput": {
          "input": {
            "anyOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "id": { "type": "string" } },
                "required": ["id"],
                "additionalProperties": false,
              },
            ],
          },
          "output": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      callableResultOutput: {
        input: void;
        output: { id: 'ok' } | { id: string };
      };
      callableResultInput: {
        input: { id: 'ok' } | { id: string };
        output: string;
      };
    }>();
  });

  it('treats an allOf branch as object-like for overlap', async () => {
    type Wide = { id: string; payload: any };
    type Tight = { id: string };
    type ComposedResult = (Wide & Tight) | { id: 'ok' };
    const doc = await generateOpenApiDoc(
      t.router({
        composedResultOutput: baseProcedure.query((): ComposedResult => ({
          id: 'ok',
          payload: undefined,
        })),
        composedResultInput: baseProcedure
          .input(z.custom<ComposedResult>())
          .mutation(({ input }) => input.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /composedResultOutput": {
          "output": {
            "anyOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
              {
                "allOf": [
                  { "$ref": "#/components/schemas/Wide" },
                  { "$ref": "#/components/schemas/Tight" },
                ],
              },
            ],
          },
        },
        "POST /composedResultInput": {
          "input": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "id": { "type": "string", "const": "ok" } },
                "required": ["id"],
                "additionalProperties": false,
              },
              {
                "allOf": [
                  { "$ref": "#/components/schemas/WideInput" },
                  { "$ref": "#/components/schemas/Tight" },
                ],
              },
            ],
          },
          "output": { "type": "string" },
        },
        "#/components/schemas": {
          "Wide": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "payload": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
          "Tight": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
          "WideInput": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "payload": {} },
            "required": ["id", "payload"],
            "additionalProperties": false,
          },
        },
      }
    `);
    type WideOutput = { id: string; payload?: unknown };
    type WideInput = { id: string; payload: unknown };
    await expect(doc).toGenerateHeyApiTypes<{
      composedResultOutput: {
        input: void;
        output: { id: 'ok' } | (WideOutput & Tight);
      };
      composedResultInput: {
        input: { id: 'ok' } | (WideInput & Tight);
        output: string;
      };
    }>();
  });

  it('keeps duplicate-discriminator unions on the overlap path', async () => {
    type SameKind = { kind: 'ok'; payload: any } | { kind: 'ok' };
    const doc = await generateOpenApiDoc(
      t.router({
        sameKindOutput: baseProcedure.query((): SameKind => ({
          kind: 'ok',
          payload: undefined,
        })),
        sameKindInput: baseProcedure
          .input(z.custom<SameKind>())
          .mutation(({ input }) => input.kind),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /sameKindOutput": {
          "output": {
            "anyOf": [
              {
                "type": "object",
                "properties": { "kind": { "type": "string", "const": "ok" }, "payload": {} },
                "required": ["kind"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "kind": { "type": "string", "const": "ok" } },
                "required": ["kind"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "POST /sameKindInput": {
          "input": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "kind": { "type": "string", "const": "ok" }, "payload": {} },
                "required": ["kind", "payload"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "kind": { "type": "string", "const": "ok" } },
                "required": ["kind"],
                "additionalProperties": false,
              },
            ],
          },
          "output": { "type": "string", "const": "ok" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      sameKindOutput: {
        input: void;
        output: { kind: 'ok'; payload?: unknown } | { kind: 'ok' };
      };
      sameKindInput: {
        input: { kind: 'ok'; payload: unknown } | { kind: 'ok' };
        output: 'ok';
      };
    }>();
  });

  it('memoizes overlapping schema pairs on a deep shared graph', async () => {
    const started = Date.now();
    const doc = await generateOpenApiDoc(
      t.router({
        perf: baseProcedure.query(
          (): PerfLeft15 | PerfRight15 => ({}) as PerfLeft15,
        ),
      }),
    );
    expect(Date.now() - started).toBeLessThan(10_000);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc.paths?.['/perf']?.get?.responses?.['200']).toMatchObject({
      content: {
        'application/json': {
          schema: {
            properties: {
              result: {
                properties: {
                  data: {
                    anyOf: [
                      { $ref: '#/components/schemas/PerfLeft15' },
                      { $ref: '#/components/schemas/PerfRight15' },
                    ],
                  },
                },
              },
            },
          },
        },
      },
    });
    const schemas = doc.components?.schemas ?? {};
    expect(schemas['PerfLeft15']).toEqual({
      type: 'object',
      properties: {
        a: { $ref: '#/components/schemas/PerfLeft14' },
        b: { $ref: '#/components/schemas/PerfLeft14' },
        c: { $ref: '#/components/schemas/PerfLeft14' },
        d: { $ref: '#/components/schemas/PerfLeft14' },
      },
      required: ['a', 'b', 'c', 'd'],
      additionalProperties: false,
    });
    expect(schemas['PerfLeft0']).toEqual({
      type: 'object',
      properties: { x: { type: 'string' } },
      additionalProperties: false,
    });
    await expect(doc).toGenerateHeyApiTypes<{
      perf: { input: void; output: PerfLeft15 | PerfRight15 };
    }>();
  });
});
