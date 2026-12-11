import { z } from 'zod';
import type { Document, SchemaObject } from '../../src/types';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

function namedSchemas(doc: Document) {
  return Object.fromEntries(
    Object.entries(doc.components?.schemas ?? {}).filter(
      ([name]) => !name.startsWith('DefaultError'),
    ),
  );
}

interface UserProfile {
  id: number;
  name: string;
  email: string;
}

interface Address {
  street: string;
  city: string;
  zipCode: string;
}

interface OrderItem {
  productId: number;
  quantity: number;
  price: number;
}

const userProfileSchema: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'number' },
    name: { type: 'string' },
    email: { type: 'string' },
  },
  required: ['id', 'name', 'email'],
  additionalProperties: false,
};

const addressSchema: SchemaObject = {
  type: 'object',
  properties: {
    street: { type: 'string' },
    city: { type: 'string' },
    zipCode: { type: 'string' },
  },
  required: ['street', 'city', 'zipCode'],
  additionalProperties: false,
};

type Layer0 = { value: unknown };
type Layer1 = { left: Layer0; right: Layer0 };
type Layer2 = { left: Layer1; right: Layer1 };
type Layer3 = { left: Layer2; right: Layer2 };
type Layer4 = { left: Layer3; right: Layer3 };
type Layer5 = { left: Layer4; right: Layer4 };
type Layer6 = { left: Layer5; right: Layer5 };
type Layer7 = { left: Layer6; right: Layer6 };
type Layer8 = { left: Layer7; right: Layer7 };
type Layer9 = { left: Layer8; right: Layer8 };
type Layer10 = { left: Layer9; right: Layer9 };
type Layer11 = { left: Layer10; right: Layer10 };
type Layer12 = { left: Layer11; right: Layer11 };
type Layer13 = { left: Layer12; right: Layer12 };
type Layer14 = { left: Layer13; right: Layer13 };
type Layer15 = { left: Layer14; right: Layer14 };
type Layer16 = { left: Layer15; right: Layer15 };
type Layer17 = { left: Layer16; right: Layer16 };
type Layer18 = { left: Layer17; right: Layer17 };
type Layer19 = { left: Layer18; right: Layer18 };
type Layer20 = { left: Layer19; right: Layer19 };
type Layer21 = { left: Layer20; right: Layer20 };
type Layer22 = { left: Layer21; right: Layer21 };
type Layer23 = { left: Layer22; right: Layer22 };
type Layer24 = { left: Layer23; right: Layer23 };
type Layer25 = { left: Layer24; right: Layer24 };
type Layer26 = { left: Layer25; right: Layer25 };
type Layer27 = { left: Layer26; right: Layer26 };
type Layer28 = { left: Layer27; right: Layer27 };
type Layer29 = { left: Layer28; right: Layer28 };
type Layer30 = { left: Layer29; right: Layer29 };

type RelaxedLayer<T> = T extends Layer0
  ? { value?: unknown }
  : T extends { left: infer TChild }
    ? { left: RelaxedLayer<TChild>; right: RelaxedLayer<TChild> }
    : never;

type NoAny0 = { id: string };
type NoAny1 = { left: NoAny0; right: NoAny0 };
type NoAny2 = { left: NoAny1; right: NoAny1 };
type NoAny3 = { left: NoAny2; right: NoAny2 };
type NoAny4 = { left: NoAny3; right: NoAny3 };
type NoAny5 = { left: NoAny4; right: NoAny4 };
type NoAny6 = { left: NoAny5; right: NoAny5 };
type NoAny7 = { left: NoAny6; right: NoAny6 };
type NoAny8 = { left: NoAny7; right: NoAny7 };
type NoAny9 = { left: NoAny8; right: NoAny8 };
type NoAny10 = { left: NoAny9; right: NoAny9 };
type NoAny11 = { left: NoAny10; right: NoAny10 };
type NoAny12 = { left: NoAny11; right: NoAny11 };
type NoAny13 = { left: NoAny12; right: NoAny12 };
type NoAny14 = { left: NoAny13; right: NoAny13 };
type NoAny15 = { left: NoAny14; right: NoAny14 };
type NoAny16 = { left: NoAny15; right: NoAny15 };
type NoAny17 = { left: NoAny16; right: NoAny16 };
type NoAny18 = { left: NoAny17; right: NoAny17 };
type NoAny19 = { left: NoAny18; right: NoAny18 };
type NoAny20 = { left: NoAny19; right: NoAny19 };
type NoAny21 = { left: NoAny20; right: NoAny20 };
type NoAny22 = { left: NoAny21; right: NoAny21 };
type NoAny23 = { left: NoAny22; right: NoAny22 };
type NoAny24 = { left: NoAny23; right: NoAny23 };
type NoAny25 = { left: NoAny24; right: NoAny24 };
type NoAny26 = { left: NoAny25; right: NoAny25 };
type NoAny27 = { left: NoAny26; right: NoAny26 };
type NoAny28 = { left: NoAny27; right: NoAny27 };
type NoAny29 = { left: NoAny28; right: NoAny28 };
type NoAny30 = { left: NoAny29; right: NoAny29 };

describe('naming', () => {
  it('extracts a named type used as a property into a component and types it closed', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): { profile: UserProfile } => ({
          profile: { id: 1, name: 'Alice', email: 'a@b.com' },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "profile": { "$ref": "#/components/schemas/UserProfile" } },
            "required": ["profile"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "UserProfile": {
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
        input: void;
        output: { profile: UserProfile };
      };
    }>();
  });

  it('extracts a named type used as array items into a component', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): { items: OrderItem[] } => ({
          items: [{ productId: 1, quantity: 2, price: 9.99 }],
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "items": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/OrderItem" },
              },
            },
            "required": ["items"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "OrderItem": {
            "type": "object",
            "properties": {
              "productId": { "type": "number" },
              "quantity": { "type": "number" },
              "price": { "type": "number" },
            },
            "required": ["productId", "quantity", "price"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { items: OrderItem[] };
      };
    }>();
  });

  it('extracts a named Address type into a component', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): { address: Address } => ({
          address: { street: '123 Main', city: 'NYC', zipCode: '10001' },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "address": { "$ref": "#/components/schemas/Address" } },
            "required": ["address"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "Address": {
            "type": "object",
            "properties": {
              "street": { "type": "string" },
              "city": { "type": "string" },
              "zipCode": { "type": "string" },
            },
            "required": ["street", "city", "zipCode"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { address: Address };
      };
    }>();
  });

  it('extracts two named types used by one output into two components', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { profile: UserProfile; address: Address } => ({
            profile: { id: 1, name: 'Alice', email: 'a@b.com' },
            address: { street: '123 Main', city: 'NYC', zipCode: '10001' },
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
              "profile": { "$ref": "#/components/schemas/UserProfile" },
              "address": { "$ref": "#/components/schemas/Address" },
            },
            "required": ["profile", "address"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "UserProfile": {
            "type": "object",
            "properties": {
              "id": { "type": "number" },
              "name": { "type": "string" },
              "email": { "type": "string" },
            },
            "required": ["id", "name", "email"],
            "additionalProperties": false,
          },
          "Address": {
            "type": "object",
            "properties": {
              "street": { "type": "string" },
              "city": { "type": "string" },
              "zipCode": { "type": "string" },
            },
            "required": ["street", "city", "zipCode"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { profile: UserProfile; address: Address };
      };
    }>();
  });

  it('extracts a named type nested three levels deep into a component', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { data: { nested: { profile: UserProfile } } } => ({
            data: {
              nested: { profile: { id: 1, name: 'Alice', email: 'a@b.com' } },
            },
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
              "data": {
                "type": "object",
                "properties": {
                  "nested": {
                    "type": "object",
                    "properties": {
                      "profile": { "$ref": "#/components/schemas/UserProfile" },
                    },
                    "required": ["profile"],
                    "additionalProperties": false,
                  },
                },
                "required": ["nested"],
                "additionalProperties": false,
              },
            },
            "required": ["data"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "UserProfile": {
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
        input: void;
        output: { data: { nested: { profile: UserProfile } } };
      };
    }>();
  });

  it('reuses one component for a named type returned by several procedures', async () => {
    const router = t.router({
      withProfile: baseProcedure.query((): { profile: UserProfile } => ({
        profile: { id: 1, name: 'Alice', email: 'a@b.com' },
      })),
      profileAndAddress: baseProcedure.query(
        (): { profile: UserProfile; address: Address } => ({
          profile: { id: 1, name: 'Alice', email: 'a@b.com' },
          address: { street: '123 Main', city: 'NYC', zipCode: '10001' },
        }),
      ),
      deepNested: baseProcedure.query(
        (): { data: { nested: { profile: UserProfile } } } => ({
          data: {
            nested: { profile: { id: 1, name: 'Alice', email: 'a@b.com' } },
          },
        }),
      ),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      withProfile: { input: void; output: { profile: UserProfile } };
      profileAndAddress: {
        input: void;
        output: { profile: UserProfile; address: Address };
      };
      deepNested: {
        input: void;
        output: { data: { nested: { profile: UserProfile } } };
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      UserProfile: UserProfile;
      Address: Address;
    }>();

    expect(Object.keys(namedSchemas(doc)).sort()).toEqual([
      'Address',
      'UserProfile',
    ]);
    expect(namedSchemas(doc)['UserProfile']).toEqual(userProfileSchema);
  });

  it('gives a type shared by an output and a later input a component per direction', async () => {
    type OutputFirst = { items: Array<string | undefined> };
    const router = t.router({
      outputFirstOutput: baseProcedure.query((): OutputFirst => ({
        items: ['a', undefined],
      })),
      outputFirstInput: baseProcedure
        .input(z.custom<OutputFirst>())
        .mutation(({ input }) => input.items.length),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /outputFirstOutput": { "output": { "$ref": "#/components/schemas/OutputFirst" } },
        "POST /outputFirstInput": {
          "input": { "$ref": "#/components/schemas/OutputFirst2" },
          "output": { "type": "number" },
        },
        "#/components/schemas": {
          "OutputFirst": {
            "type": "object",
            "properties": {
              "items": { "type": "array", "items": { "type": ["string", "null"] } },
            },
            "required": ["items"],
            "additionalProperties": false,
          },
          "OutputFirst2": {
            "type": "object",
            "properties": { "items": { "type": "array", "items": { "type": "string" } } },
            "required": ["items"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      outputFirstOutput: {
        input: void;
        output: { items: Array<string | null> };
      };
      outputFirstInput: {
        input: { items: Array<string> };
        output: number;
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      OutputFirst: { items: Array<string | null> };
      OutputFirst2: { items: Array<string> };
    }>();

    expect(namedSchemas(doc)).toEqual({
      OutputFirst: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: ['string', 'null'] } },
        },
        required: ['items'],
        additionalProperties: false,
      },
      OutputFirst2: {
        type: 'object',
        properties: { items: { type: 'array', items: { type: 'string' } } },
        required: ['items'],
        additionalProperties: false,
      },
    });
  });

  it('gives a type shared by an input and a later output a component per direction', async () => {
    type InputFirst = { items: Array<string | undefined> };
    const router = t.router({
      inputFirstInput: baseProcedure
        .input(z.custom<InputFirst>())
        .mutation(({ input }) => input.items.length),
      inputFirstOutput: baseProcedure.query((): InputFirst => ({
        items: ['a', undefined],
      })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /inputFirstInput": {
          "input": { "$ref": "#/components/schemas/InputFirst" },
          "output": { "type": "number" },
        },
        "GET /inputFirstOutput": { "output": { "$ref": "#/components/schemas/InputFirst2" } },
        "#/components/schemas": {
          "InputFirst": {
            "type": "object",
            "properties": { "items": { "type": "array", "items": { "type": "string" } } },
            "required": ["items"],
            "additionalProperties": false,
          },
          "InputFirst2": {
            "type": "object",
            "properties": {
              "items": { "type": "array", "items": { "type": ["string", "null"] } },
            },
            "required": ["items"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      inputFirstInput: { input: { items: Array<string> }; output: number };
      inputFirstOutput: {
        input: void;
        output: { items: Array<string | null> };
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      InputFirst: { items: Array<string> };
      InputFirst2: { items: Array<string | null> };
    }>();

    expect(namedSchemas(doc)).toEqual({
      InputFirst: {
        type: 'object',
        properties: { items: { type: 'array', items: { type: 'string' } } },
        required: ['items'],
        additionalProperties: false,
      },
      InputFirst2: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: ['string', 'null'] } },
        },
        required: ['items'],
        additionalProperties: false,
      },
    });
  });

  it('keeps one component when the only undefined element is inside a brand', async () => {
    type BrandedId = string & { __brand: Array<string | undefined> };
    type BrandedShared = { id: BrandedId };
    const router = t.router({
      brandedOutput: baseProcedure.query((): BrandedShared => ({
        id: 'a' as BrandedId,
      })),
      brandedInput: baseProcedure
        .input(z.custom<BrandedShared>())
        .mutation(() => 1),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /brandedOutput": { "output": { "$ref": "#/components/schemas/BrandedShared" } },
        "POST /brandedInput": {
          "input": { "$ref": "#/components/schemas/BrandedShared" },
          "output": { "type": "number" },
        },
        "#/components/schemas": {
          "BrandedShared": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      brandedOutput: { input: void; output: { id: string } };
      brandedInput: { input: { id: string }; output: number };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      BrandedShared: { id: string };
    }>();

    expect(namedSchemas(doc)).toEqual({
      BrandedShared: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
    });
  });

  it('keeps one component for a type used as input and output without undefined elements', async () => {
    type Plain = { id: string };
    const plain: SchemaObject = {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    };

    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.custom<Plain>())
          .mutation(({ input }): Plain => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": { "$ref": "#/components/schemas/Plain" },
          "output": { "$ref": "#/components/schemas/Plain" },
        },
        "#/components/schemas": {
          "Plain": {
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
        input: Plain;
        output: Plain;
      };
    }>();
  });

  it('names input components after every segment of a nested procedure path', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        optionalInput: t.router({
          any: baseProcedure
            .input(z.any())
            .mutation(({ input }) => String(input)),
          unknown: baseProcedure
            .input(z.unknown())
            .mutation(({ input }) => String(input)),
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /optionalInput.any": {
          "input?": { "$ref": "#/components/schemas/OptionalInputAnyInput" },
          "output": { "type": "string" },
        },
        "POST /optionalInput.unknown": {
          "input?": { "$ref": "#/components/schemas/OptionalInputUnknownInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": { "OptionalInputAnyInput": {}, "OptionalInputUnknownInput": {} },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      'optionalInput.any': { input: unknown; output: string };
      'optionalInput.unknown': { input: unknown; output: string };
    }>();
  });

  it('names error components after every segment of a nested procedure path', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        optionalInput: t.router({
          tagged: baseProcedure
            .errors((opts) => ({
              ...opts.shape,
              data: { ...opts.shape.data, kind: 'TAGGED' as const },
            }))
            .query(() => 1),
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      'optionalInput.tagged': { input: void; output: number };
    }>();

    expect(
      doc.paths?.['/optionalInput.tagged']?.get?.responses?.['default'],
    ).toEqual({ $ref: '#/components/responses/OptionalInputTaggedError' });
    expect(Object.keys(doc.components?.responses ?? {})).toEqual([
      'Error',
      'OptionalInputTaggedError',
    ]);
    expect(Object.keys(doc.components?.schemas ?? {})).toEqual([
      'DefaultErrorShape',
      'DefaultErrorData',
      'OptionalInputTaggedErrorShape',
    ]);
  });

  it('gives a type with an any property shared by an output and a later input a component per direction', async () => {
    type AnyOutputFirst = { id: string; anything: any };
    const doc = await generateOpenApiDoc(
      t.router({
        outputFirstOutput: baseProcedure.query((): AnyOutputFirst => ({
          id: '1',
          anything: undefined,
        })),
        outputFirstInput: baseProcedure
          .input(z.custom<AnyOutputFirst>())
          .mutation(({ input }) => input.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /outputFirstOutput": { "output": { "$ref": "#/components/schemas/AnyOutputFirst" } },
        "POST /outputFirstInput": {
          "input": { "$ref": "#/components/schemas/AnyOutputFirstInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": {
          "AnyOutputFirst": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
          "AnyOutputFirstInput": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id", "anything"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      outputFirstOutput: {
        input: void;
        output: { id: string; anything?: unknown };
      };
      outputFirstInput: {
        input: { id: string; anything: unknown };
        output: string;
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      AnyOutputFirst: { id: string; anything?: unknown };
      AnyOutputFirstInput: { id: string; anything: unknown };
    }>();
  });

  it('gives a type with an any property shared by an input and a later output a component per direction', async () => {
    type AnyInputFirst = { id: string; anything: any };
    const doc = await generateOpenApiDoc(
      t.router({
        inputFirstInput: baseProcedure
          .input(z.custom<AnyInputFirst>())
          .mutation(({ input }) => input.id),
        inputFirstOutput: baseProcedure.query((): AnyInputFirst => ({
          id: '1',
          anything: undefined,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /inputFirstInput": {
          "input": { "$ref": "#/components/schemas/AnyInputFirstInput" },
          "output": { "type": "string" },
        },
        "GET /inputFirstOutput": { "output": { "$ref": "#/components/schemas/AnyInputFirst" } },
        "#/components/schemas": {
          "AnyInputFirstInput": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id", "anything"],
            "additionalProperties": false,
          },
          "AnyInputFirst": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      inputFirstInput: {
        input: { id: string; anything: unknown };
        output: string;
      };
      inputFirstOutput: {
        input: void;
        output: { id: string; anything?: unknown };
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      AnyInputFirst: { id: string; anything?: unknown };
      AnyInputFirstInput: { id: string; anything: unknown };
    }>();
  });

  it('gives a wrapper and its nested type with an any property a component per direction', async () => {
    type AnyShared = { id: string; anything: any };
    type AnyWrapper = { shared: AnyShared };
    const doc = await generateOpenApiDoc(
      t.router({
        wrapperOutput: baseProcedure.query((): AnyWrapper => ({
          shared: { id: '1', anything: undefined },
        })),
        wrapperInput: baseProcedure
          .input(z.custom<AnyWrapper>())
          .mutation(({ input }) => input.shared.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /wrapperOutput": { "output": { "$ref": "#/components/schemas/AnyWrapper" } },
        "POST /wrapperInput": {
          "input": { "$ref": "#/components/schemas/AnyWrapperInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": {
          "AnyWrapper": {
            "type": "object",
            "properties": { "shared": { "$ref": "#/components/schemas/AnyShared" } },
            "required": ["shared"],
            "additionalProperties": false,
          },
          "AnyShared": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
          "AnyWrapperInput": {
            "type": "object",
            "properties": { "shared": { "$ref": "#/components/schemas/AnySharedInput" } },
            "required": ["shared"],
            "additionalProperties": false,
          },
          "AnySharedInput": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id", "anything"],
            "additionalProperties": false,
          },
        },
      }
    `);
    type SharedOutput = { id: string; anything?: unknown };
    type SharedInput = { id: string; anything: unknown };
    await expect(doc).toGenerateHeyApiTypes<{
      wrapperOutput: { input: void; output: { shared: SharedOutput } };
      wrapperInput: { input: { shared: SharedInput }; output: string };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      AnyShared: SharedOutput;
      AnySharedInput: SharedInput;
      AnyWrapper: { shared: SharedOutput };
      AnyWrapperInput: { shared: SharedInput };
    }>();
  });

  it('produces the same document whatever the procedure order', async () => {
    type AnyShared = { id: string; anything: any };
    type AnyWrapper = { shared: AnyShared };
    const outputFirst = await generateOpenApiDoc(
      t.router({
        getWrapper: baseProcedure.query((): AnyWrapper => ({
          shared: { id: '1', anything: undefined },
        })),
        setShared: baseProcedure
          .input(z.custom<AnyShared>())
          .mutation(({ input }) => input.id),
      }),
    );
    const inputFirst = await generateOpenApiDoc(
      t.router({
        setShared: baseProcedure
          .input(z.custom<AnyShared>())
          .mutation(({ input }) => input.id),
        getWrapper: baseProcedure.query((): AnyWrapper => ({
          shared: { id: '1', anything: undefined },
        })),
      }),
    );
    expect(inputFirst).toEqual(outputFirst);
    await expect(outputFirst).toBeValidOpenApiDoc();
    expect(outputFirst).toMatchInlineSnapshot(`
      {
        "GET /getWrapper": { "output": { "$ref": "#/components/schemas/AnyWrapper" } },
        "POST /setShared": {
          "input": { "$ref": "#/components/schemas/AnySharedInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": {
          "AnyWrapper": {
            "type": "object",
            "properties": { "shared": { "$ref": "#/components/schemas/AnyShared" } },
            "required": ["shared"],
            "additionalProperties": false,
          },
          "AnyShared": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id"],
            "additionalProperties": false,
          },
          "AnySharedInput": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "anything": {} },
            "required": ["id", "anything"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(outputFirst).toGenerateHeyApiTypes<{
      getWrapper: {
        input: void;
        output: { shared: { id: string; anything?: unknown } };
      };
      setShared: {
        input: { id: string; anything: unknown };
        output: string;
      };
    }>();
  });

  it('scans a 30-layer shared-branch type graph once', async () => {
    const started = Date.now();
    const doc = await generateOpenApiDoc(
      t.router({
        deepIn: baseProcedure.input(z.custom<NoAny30>()).mutation(() => 1),
      }),
    );
    expect(Date.now() - started).toBeLessThan(10_000);
    await expect(doc).toBeValidOpenApiDoc();
    const names = Object.keys(doc.components?.schemas ?? {});
    expect(names).toContain('NoAny30');
    expect(names.filter((name) => /^NoAny\d+Input$/.test(name))).toEqual([]);
    await expect(doc).toGenerateHeyApiTypes<{
      deepIn: { input: NoAny30; output: number };
    }>();
  });

  it('keeps a shared-branch graph with a relaxed leaf directional', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        deep: baseProcedure.query((): Layer30 => ({}) as Layer30),
        deepIn: baseProcedure.input(z.custom<Layer30>()).mutation(() => 1),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    const schemas = doc.components?.schemas ?? {};
    expect(schemas['Layer30']).toBeDefined();
    expect(schemas['Layer0Input']).toBeDefined();
    await expect(doc).toGenerateHeyApiTypes<{
      deep: { input: void; output: RelaxedLayer<Layer30> };
      deepIn: { input: Layer30; output: number };
    }>();
  });

  it.fails('allocates the same Input name whichever procedure registers first (known failure: the second one gets a 2 suffix)', async () => {
    type Foo = { id: string; anything: any };
    const directionalFirst = await generateOpenApiDoc(
      t.router({
        named: baseProcedure
          .input(z.custom<Foo>())
          .mutation(({ input }) => input.id),
        foo: baseProcedure.input(z.any()).mutation(() => 1),
      }),
    );
    const fallbackFirst = await generateOpenApiDoc(
      t.router({
        foo: baseProcedure.input(z.any()).mutation(() => 1),
        named: baseProcedure
          .input(z.custom<Foo>())
          .mutation(({ input }) => input.id),
      }),
    );
    expect(fallbackFirst).toEqual(directionalFirst);
  });
});
