import { z } from 'zod';
import type { Document, SchemaObject } from '../../src/types';
import {
  assertRouterWithHeyApi,
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
  makeRouterCodegenType,
} from '../harness/assertWithHeyApi';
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

describe('naming', () => {
  it('extracts a named type used as a property into a component and types it closed', async () => {
    const procedure = baseProcedure.query((): { profile: UserProfile } => ({
      profile: { id: 1, name: 'Alice', email: 'a@b.com' },
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { profile: { $ref: '#/components/schemas/UserProfile' } },
        required: ['profile'],
        additionalProperties: false,
      },
      components: { UserProfile: userProfileSchema },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { profile: UserProfile };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('extracts a named type used as array items into a component', async () => {
    const procedure = baseProcedure.query((): { items: OrderItem[] } => ({
      items: [{ productId: 1, quantity: 2, price: 9.99 }],
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: { $ref: '#/components/schemas/OrderItem' },
          },
        },
        required: ['items'],
        additionalProperties: false,
      },
      components: {
        OrderItem: {
          type: 'object',
          properties: {
            productId: { type: 'number' },
            quantity: { type: 'number' },
            price: { type: 'number' },
          },
          required: ['productId', 'quantity', 'price'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { items: OrderItem[] };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('extracts a named Address type into a component', async () => {
    const procedure = baseProcedure.query((): { address: Address } => ({
      address: { street: '123 Main', city: 'NYC', zipCode: '10001' },
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { address: { $ref: '#/components/schemas/Address' } },
        required: ['address'],
        additionalProperties: false,
      },
      components: { Address: addressSchema },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { address: Address };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('extracts two named types used by one output into two components', async () => {
    const procedure = baseProcedure.query(
      (): { profile: UserProfile; address: Address } => ({
        profile: { id: 1, name: 'Alice', email: 'a@b.com' },
        address: { street: '123 Main', city: 'NYC', zipCode: '10001' },
      }),
    );
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          profile: { $ref: '#/components/schemas/UserProfile' },
          address: { $ref: '#/components/schemas/Address' },
        },
        required: ['profile', 'address'],
        additionalProperties: false,
      },
      components: { Address: addressSchema, UserProfile: userProfileSchema },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { profile: UserProfile; address: Address };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('extracts a named type nested three levels deep into a component', async () => {
    const procedure = baseProcedure.query(
      (): { data: { nested: { profile: UserProfile } } } => ({
        data: {
          nested: { profile: { id: 1, name: 'Alice', email: 'a@b.com' } },
        },
      }),
    );
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          data: {
            type: 'object',
            properties: {
              nested: {
                type: 'object',
                properties: {
                  profile: { $ref: '#/components/schemas/UserProfile' },
                },
                required: ['profile'],
                additionalProperties: false,
              },
            },
            required: ['nested'],
            additionalProperties: false,
          },
        },
        required: ['data'],
        additionalProperties: false,
      },
      components: { UserProfile: userProfileSchema },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { data: { nested: { profile: UserProfile } } };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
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
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        withProfile: { input: void; output: { profile: UserProfile } };
        profileAndAddress: {
          input: void;
          output: { profile: UserProfile; address: Address };
        };
        deepNested: {
          input: void;
          output: { data: { nested: { profile: UserProfile } } };
        };
      };
      types: { UserProfile: UserProfile; Address: Address };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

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
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        outputFirstOutput: {
          input: void;
          output: { items: Array<string | null> };
        };
        outputFirstInput: {
          input: { items: Array<string> };
          output: number;
        };
      };
      types: {
        OutputFirst: { items: Array<string | null> };
        OutputFirst2: { items: Array<string> };
      };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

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
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        inputFirstInput: { input: { items: Array<string> }; output: number };
        inputFirstOutput: {
          input: void;
          output: { items: Array<string | null> };
        };
      };
      types: {
        InputFirst: { items: Array<string> };
        InputFirst2: { items: Array<string | null> };
      };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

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
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        brandedOutput: { input: void; output: { id: string } };
        brandedInput: { input: { id: string }; output: number };
      };
      types: { BrandedShared: { id: string } };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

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
    const procedure = baseProcedure
      .input(z.custom<Plain>())
      .mutation(({ input }): Plain => input);
    const plain: SchemaObject = {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    };
    const openapi = makeOpenApi({
      input: { $ref: '#/components/schemas/Plain' },
      output: { $ref: '#/components/schemas/Plain' },
      components: { Plain: plain },
    });
    const expectedCodegenType = makeCodegenType<{
      input: Plain;
      output: Plain;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
