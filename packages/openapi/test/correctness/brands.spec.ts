import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

describe('brands', () => {
  it('strips a zod brand to its base type', async () => {
    const procedure = baseProcedure
      .input(z.object({ userId: z.string().brand<'UserId'>() }))
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { userId: { type: 'string' } },
        required: ['userId'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { userId: { type: 'string' } },
        required: ['userId'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { userId: string };
      output: { userId: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('strips intersection brands from inferred string, number and boolean outputs', async () => {
    const procedure = baseProcedure.query(() => {
      type UserId = string & { __brand: 'UserId' };
      type Score = number & { __brand: 'Score' };
      type Active = boolean & { __brand: 'Active' };
      return {
        userId: 'abc' as UserId,
        score: 99 as Score,
        active: true as Active,
      };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          userId: { type: 'string' },
          score: { type: 'number' },
          active: { type: 'boolean' },
        },
        required: ['userId', 'score', 'active'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { userId: string; score: number; active: boolean };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
