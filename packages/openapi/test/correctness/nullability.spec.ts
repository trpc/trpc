import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('nullability', () => {
  it('documents nullable and optional zod unions', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              value: z.union([z.string(), z.number()]).nullable(),
              optionalValue: z.union([z.string(), z.number()]).optional(),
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
              "value": { "type": ["string", "number", "null"] },
              "optionalValue": { "type": ["string", "number"] },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "value": { "type": ["string", "number", "null"] },
              "optionalValue": { "type": ["string", "number"] },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          value: string | number | null;
          optionalValue?: string | number;
        };
        output: {
          value: string | number | null;
          optionalValue?: string | number;
        };
      };
    }>();
  });

  it('infers a string | null property', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = null as string | null;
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
            "properties": { "value": { "type": ["string", "null"] } },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { value: string | null };
      };
    }>();
  });

  it('infers nested nullable and optional properties', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const result: {
            outer: {
              inner: string | null;
              maybeNum?: number;
            } | null;
          } = { outer: { inner: null } };
          return result;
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
              "outer": {
                "oneOf": [
                  {
                    "type": "object",
                    "properties": {
                      "inner": { "type": ["string", "null"] },
                      "maybeNum": { "type": "number" },
                    },
                    "required": ["inner"],
                    "additionalProperties": false,
                  },
                  { "type": "null" },
                ],
              },
            },
            "required": ["outer"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          outer: {
            inner: string | null;
            maybeNum?: number;
          } | null;
        };
      };
    }>();
  });

  it('leaves optional properties out of required', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const result: { name: string; age?: number; email?: string } = {
            name: 'Alice',
          };
          return result;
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
              "name": { "type": "string" },
              "age": { "type": "number" },
              "email": { "type": "string" },
            },
            "required": ["name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { name: string; age?: number; email?: string };
      };
    }>();
  });

  it('documents boolean | null as a type array', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = true as boolean | null;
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
            "properties": { "flag": { "type": ["boolean", "null"] } },
            "required": ["flag"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { flag: boolean | null };
      };
    }>();
  });

  it('documents a nullable object output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = null as { id: number; name: string } | null;
          return val;
        }),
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
                "properties": { "id": { "type": "number" }, "name": { "type": "string" } },
                "required": ["id", "name"],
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
        output: { id: number; name: string } | null;
      };
    }>();
  });

  it('documents string | number | null', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const val = null as string | number | null;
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
            "properties": { "value": { "type": ["string", "number", "null"] } },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { value: string | number | null };
      };
    }>();
  });

  it('lists null in the enum of a nullable string literal union', async () => {
    type Status = 'active' | 'archived';

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Status | null => null),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "type": ["string", "null"], "enum": ["active", "archived", null] },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: 'active' | 'archived' | null;
      };
    }>();
  });

  it('lists null in the enum of a nullable number literal union', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): 1 | 2 | 3 | null => null),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "type": ["number", "null"], "enum": [1, 2, 3, null] } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: 1 | 2 | 3 | null;
      };
    }>();
  });

  it('lists null in the enum of a nullable zod enum input', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({ status: z.enum(['active', 'archived']).nullable() }),
          )
          .query(({ input }) => input.status),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "status": {
                "type": ["string", "null"],
                "enum": ["active", "archived", null],
              },
            },
            "required": ["status"],
            "additionalProperties": false,
          },
          "output": { "type": ["string", "null"], "enum": ["active", "archived", null] },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { status: 'active' | 'archived' | null };
        output: 'active' | 'archived' | null;
      };
    }>();
  });

  it('does not require the query input of a procedure whose input is optional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string().optional() }).optional())
          .output(z.object({ name: z.string().optional() }).optional())
          .query((opts) => opts.input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input?": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "additionalProperties": false,
          },
          "output?": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { name?: string } | undefined;
        output: { name?: string } | undefined;
      };
    }>();
  });

  it('does not require the query input of a procedure whose input is nullish', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string().nullish() }).nullish())
          .output(z.object({ name: z.string().nullish() }).nullish())
          .query((opts) => opts.input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input?": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "name": { "type": ["string", "null"] } },
                "additionalProperties": false,
              },
              { "type": "null" },
            ],
          },
          "output?": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "name": { "type": ["string", "null"] } },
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
        input: { name?: string | null } | null | undefined;
        output: { name?: string | null } | null | undefined;
      };
    }>();
  });

  it('requires the query input of a procedure whose input is only nullable', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string().nullable() }).nullable())
          .output(z.object({ name: z.string().nullable() }).nullable())
          .query((opts) => opts.input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "name": { "type": ["string", "null"] } },
                "required": ["name"],
                "additionalProperties": false,
              },
              { "type": "null" },
            ],
          },
          "output": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "name": { "type": ["string", "null"] } },
                "required": ["name"],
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
        input: { name: string | null } | null;
        output: { name: string | null } | null;
      };
    }>();
  });

  it('does not require the body of a mutation whose input is optional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string() }).optional())
          .mutation(({ input }) => input?.name ?? 'anonymous'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input?": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
          "output": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { name: string } | undefined;
        output: string;
      };
    }>();
  });

  it('does not require the body of a mutation whose input is nullish', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string() }).nullish())
          .mutation(({ input }) => input?.name ?? 'anonymous'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input?": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "name": { "type": "string" } },
                "required": ["name"],
                "additionalProperties": false,
              },
              { "type": "null" },
            ],
          },
          "output": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { name: string } | null | undefined;
        output: string;
      };
    }>();
  });

  it('does not require the body of a mutation whose input is any', async () => {
    type ProcedureInput = unknown;

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.any())
          .mutation(({ input }) => String(input)),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input?": { "$ref": "#/components/schemas/ProcedureInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": { "ProcedureInput": {} },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: ProcedureInput;
        output: string;
      };
    }>();
  });

  it('does not require the body of a mutation whose input is unknown', async () => {
    type ProcedureInput = unknown;

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.unknown())
          .mutation(({ input }) => String(input)),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input?": { "$ref": "#/components/schemas/ProcedureInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": { "ProcedureInput": {} },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: ProcedureInput;
        output: string;
      };
    }>();
  });

  it('still requires the body of a mutation whose input is not optional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string() }))
          .mutation(({ input }) => input.name),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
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

  it('does not require the body of a mutation whose input is a union with void', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.string().or(z.void()))
          .mutation(({ input }) => input ?? 'anonymous'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": { "input?": { "type": "string" }, "output": { "type": "string" } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: string | undefined;
        output: string;
      };
    }>();
  });

  it('still requires the body of a mutation whose input only accepts null', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string() }).nullable())
          .mutation(({ input }) => input?.name ?? 'anonymous'),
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
                "properties": { "name": { "type": "string" } },
                "required": ["name"],
                "additionalProperties": false,
              },
              { "type": "null" },
            ],
          },
          "output": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { name: string } | null;
        output: string;
      };
    }>();
  });

  it('does not require result.data when the output is optional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .output(z.string().optional())
          .query(() => undefined),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output?": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string | undefined;
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      ProcedureResponses: { 200: { result: { data?: string } } };
    }>();
  });

  it('does not require result.data when the output is nullish', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .output(z.string().nullish())
          .query(() => undefined),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output?": { "type": ["string", "null"] } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string | null | undefined;
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      ProcedureResponses: { 200: { result: { data?: string | null } } };
    }>();
  });

  it('requires result.data when the output is not optional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.output(z.string()).query(() => 'name'),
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
    await expect(doc).toGenerateHeyApiNamedTypes<{
      ProcedureResponses: { 200: { result: { data: string } } };
    }>();
  });

  it('requires result.data when the output is only nullable', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .output(z.string().nullable())
          .query(() => 'name'),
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

  it('does not require a property whose type includes undefined', async () => {
    type UserWithUndefinedNickname = {
      id: string;
      nickname: string | undefined;
    };
    type ExpectedUser = { id: string; nickname?: string };

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): UserWithUndefinedNickname => ({
          id: '1',
          nickname: undefined,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "$ref": "#/components/schemas/UserWithUndefinedNickname" },
        },
        "#/components/schemas": {
          "UserWithUndefinedNickname": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "nickname": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: ExpectedUser;
      };
    }>();
  });

  it('does not require an optional property', async () => {
    type UserWithOptionalNickname = {
      id: string;
      nickname?: string;
    };

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): UserWithOptionalNickname => ({
          id: '1',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "$ref": "#/components/schemas/UserWithOptionalNickname" },
        },
        "#/components/schemas": {
          "UserWithOptionalNickname": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "nickname": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: UserWithOptionalNickname;
      };
    }>();
  });

  it('allows null for an array element that may be undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Array<string | undefined> => [
          'a',
          undefined,
        ]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "type": "array", "items": { "type": ["string", "null"] } },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<string | null>;
      };
    }>();
  });

  it('adds null to the enum of a literal union array element', async () => {
    type Status = 'active' | 'archived';

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Array<Status | undefined> => [
          'active',
          undefined,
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
              "type": ["string", "null"],
              "enum": ["active", "archived", null],
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<'active' | 'archived' | null>;
      };
    }>();
  });

  it('allows null beside a referenced object array element', async () => {
    type Item = { id: string };

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Array<Item | undefined> => [
          { id: '1' },
          undefined,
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
              "anyOf": [{ "$ref": "#/components/schemas/Item" }, { "type": "null" }],
            },
          },
        },
        "#/components/schemas": {
          "Item": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Array<Item | null>;
      };
    }>();
  });

  it('uses anyOf for null beside a referenced element that already accepts null', async () => {
    type Value = string | null | Value[] | undefined;
    type ExpectedValue = string | Array<ExpectedValue | null> | null;

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Value[] => ['a', null, ['b']]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "array",
            "items": {
              "anyOf": [{ "$ref": "#/components/schemas/Value" }, { "type": "null" }],
            },
          },
        },
        "#/components/schemas": {
          "Value": {
            "oneOf": [
              { "type": "string" },
              {
                "type": "array",
                "items": {
                  "anyOf": [
                    { "$ref": "#/components/schemas/Value" },
                    { "type": "null" },
                  ],
                },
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
        output: Array<ExpectedValue | null>;
      };
    }>();
  });

  it('does not allow null for an input array element that may be undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.array(z.string().optional()))
          .mutation(({ input }) => input.length),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": { "type": "array", "items": { "type": "string" } },
          "output": { "type": "number" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: Array<string>;
        output: number;
      };
    }>();
  });

  it('does not require an output property typed any or unknown', async () => {
    type AnyAndUnknown = { id: string; anything: any; something: unknown };
    const doc = await generateOpenApiDoc(
      t.router({
        output: baseProcedure.query((): AnyAndUnknown => ({
          id: '1',
          anything: undefined,
          something: undefined,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /output": { "output": { "$ref": "#/components/schemas/AnyAndUnknown" } },
        "#/components/schemas": {
          "AnyAndUnknown": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {}, "something": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      output: {
        input: void;
        output: { id: string; anything?: unknown; something?: unknown };
      };
    }>();
  });

  it('keeps any or unknown input properties required', async () => {
    type AnyAndUnknown = { id: string; anything: any; something: unknown };
    const doc = await generateOpenApiDoc(
      t.router({
        output: baseProcedure.query((): AnyAndUnknown => ({
          id: '1',
          anything: undefined,
          something: undefined,
        })),
        input: baseProcedure
          .input(z.custom<AnyAndUnknown>())
          .mutation(({ input }) => input.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /output": { "output": { "$ref": "#/components/schemas/AnyAndUnknown" } },
        "POST /input": {
          "input": { "$ref": "#/components/schemas/AnyAndUnknownInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": {
          "AnyAndUnknown": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {}, "something": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
          "AnyAndUnknownInput": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {}, "something": {} },
            "required": ["id", "anything", "something"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      output: {
        input: void;
        output: { id: string; anything?: unknown; something?: unknown };
      };
      input: {
        input: { id: string; anything: unknown; something: unknown };
        output: string;
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      AnyAndUnknown: { id: string; anything?: unknown; something?: unknown };
      AnyAndUnknownInput: { id: string; anything: unknown; something: unknown };
    }>();
  });
});
