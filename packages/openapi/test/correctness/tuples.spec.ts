import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type StrictTriple = [string, number, boolean];
type PairWithOptionalMeta = [string, number?];
type PairWithExplicitUndefined = [string | undefined, number];
type TrailingRest = [string, ...number[]];
type OptionalThenRest = [string, number?, ...boolean[]];
type LeadingRest = [...string[], number];

describe('tuples', () => {
  it('documents zod tuples as fixed-length prefixItems arrays', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          pair: z.tuple([z.string(), z.number()]),
          triple: z.tuple([z.string(), z.number(), z.boolean()]),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          pair: {
            type: 'array',
            prefixItems: [{ type: 'string' }, { type: 'number' }],
            items: false,
            minItems: 2,
            maxItems: 2,
          },
          triple: {
            type: 'array',
            prefixItems: [
              { type: 'string' },
              { type: 'number' },
              { type: 'boolean' },
            ],
            items: false,
            minItems: 3,
            maxItems: 3,
          },
        },
        required: ['pair', 'triple'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          pair: {
            type: 'array',
            prefixItems: [{ type: 'string' }, { type: 'number' }],
            items: false,
            minItems: 2,
            maxItems: 2,
          },
          triple: {
            type: 'array',
            prefixItems: [
              { type: 'string' },
              { type: 'number' },
              { type: 'boolean' },
            ],
            items: false,
            minItems: 3,
            maxItems: 3,
          },
        },
        required: ['pair', 'triple'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { pair: [string, number]; triple: [string, number, boolean] };
      output: { pair: [string, number]; triple: [string, number, boolean] };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a fixed [string, number] tuple output', async () => {
    const procedure = baseProcedure.query(
      () => ['hello', 42] as [string, number],
    );
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [{ type: 'string' }, { type: 'number' }],
        items: false,
        minItems: 2,
        maxItems: 2,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string, number];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps a tuple without optional elements fully required', async () => {
    const procedure = baseProcedure.query((): StrictTriple => [
      'hello',
      42,
      true,
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [
          { type: 'string' },
          { type: 'number' },
          { type: 'boolean' },
        ],
        items: false,
        minItems: 3,
        maxItems: 3,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string, number, boolean];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('only requires the tuple elements before the first optional one', async () => {
    const procedure = baseProcedure.query((): PairWithOptionalMeta => [
      'hello',
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [{ type: 'string' }, { type: ['number', 'null'] }],
        items: false,
        minItems: 1,
        maxItems: 2,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string, number | null];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('requires an element typed T | undefined and allows null for it', async () => {
    const procedure = baseProcedure.query((): PairWithExplicitUndefined => [
      'hello',
      42,
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [{ type: ['string', 'null'] }, { type: 'number' }],
        items: false,
        minItems: 2,
        maxItems: 2,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string | null, number];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('turns a trailing rest element into repeated items without a length cap', async () => {
    const procedure = baseProcedure.query((): TrailingRest => [
      'hello',
      1,
      2,
      3,
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [{ type: 'string' }],
        items: { type: 'number' },
        minItems: 1,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string, number];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps optional elements before a rest element optional', async () => {
    const procedure = baseProcedure.query((): OptionalThenRest => [
      'hello',
      1,
      true,
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [{ type: 'string' }, { type: ['number', 'null'] }],
        items: { type: 'boolean' },
        minItems: 1,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string, number | null, boolean];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('falls back to a permissive array for a leading rest element', async () => {
    const procedure = baseProcedure.query((): LeadingRest => ['a', 'b', 1]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: { anyOf: [{ type: 'string' }, { type: 'number' }] },
        minItems: 1,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<string | number>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('allows null for a rest element that may be undefined', async () => {
    const procedure = baseProcedure.query(
      (): [string, ...(number | undefined)[]] => ['hello', 1, undefined],
    );
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [{ type: 'string' }],
        items: { type: ['number', 'null'] },
        minItems: 1,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: [string, number | null];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a readonly tuple of string literals', async () => {
    const procedure = baseProcedure.query(
      () => ['red', 'green', 'blue'] as const,
    );
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        prefixItems: [
          { type: 'string', const: 'red' },
          { type: 'string', const: 'green' },
          { type: 'string', const: 'blue' },
        ],
        items: false,
        minItems: 3,
        maxItems: 3,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: ['red', 'green', 'blue'];
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
