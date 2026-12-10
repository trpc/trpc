import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type NeverField = {
  valid: string;
  impossible?: never;
};

describe('primitives', () => {
  it('infers a number output', async () => {
    const procedure = baseProcedure.query(() => 123);
    const openapi = makeOpenApi({
      output: {
        type: 'number',
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: number;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a boolean output', async () => {
    const procedure = baseProcedure.query((): boolean => false);
    const openapi = makeOpenApi({
      output: {
        type: 'boolean',
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: boolean;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents an inferred bigint as an integer with format bigint', async () => {
    const procedure = baseProcedure.query(() => ({
      amount: BigInt(9007199254740991),
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          amount: {
            type: 'integer',
            format: 'bigint',
          },
        },
        required: ['amount'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        amount: bigint;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod bigint input and output as an integer with format bigint', async () => {
    const procedure = baseProcedure
      .input(z.object({ id: z.string(), amount: z.bigint() }))
      .output(z.object({ id: z.string(), amount: z.bigint() }))
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
          },
          amount: {
            type: 'integer',
            format: 'bigint',
          },
        },
        required: ['id', 'amount'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
          },
          amount: {
            type: 'integer',
            format: 'bigint',
          },
        },
        required: ['id', 'amount'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        id: string;
        amount: bigint;
      };
      output: {
        id: string;
        amount: bigint;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents zod any and unknown properties as unconstrained schemas', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          anything: z.any(),
          something: z.unknown(),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          anything: {},
          something: {},
        },
        required: ['anything', 'something'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          anything: {},
          something: {},
        },
        required: ['anything', 'something'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        anything: unknown;
        something: unknown;
      };
      output: {
        anything: unknown;
        something: unknown;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a null output as type null', async () => {
    const procedure = baseProcedure.query(() => null);
    const openapi = makeOpenApi({
      output: {
        type: 'null',
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps an optional never property without breaking the object schema', async () => {
    const procedure = baseProcedure.query((): NeverField => ({
      valid: 'hello',
    }));
    const openapi = makeOpenApi({
      output: {
        $ref: '#/components/schemas/NeverField',
      },
      components: {
        NeverField: {
          type: 'object',
          properties: {
            valid: {
              type: 'string',
            },
            impossible: {},
          },
          required: ['valid'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { valid: string; impossible?: unknown };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
