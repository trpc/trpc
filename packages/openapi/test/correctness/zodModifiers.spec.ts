import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

describe('zod modifiers', () => {
  it('makes defaulted zod properties optional in the input and required in the output', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          page: z.number().default(1),
          limit: z.number().default(20),
          sort: z.enum(['asc', 'desc']).default('asc'),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          page: { type: 'number' },
          limit: { type: 'number' },
          sort: { type: 'string', enum: ['asc', 'desc'] },
        },
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          page: { type: 'number' },
          limit: { type: 'number' },
          sort: { type: 'string', enum: ['asc', 'desc'] },
        },
        required: ['page', 'limit', 'sort'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { page?: number; limit?: number; sort?: 'asc' | 'desc' };
      output: { page: number; limit: number; sort: 'asc' | 'desc' };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps the base type of refined zod strings and numbers', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          email: z.string().email(),
          age: z.number().min(0).max(150),
          url: z.string().url(),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          email: { type: 'string' },
          age: { type: 'number' },
          url: { type: 'string' },
        },
        required: ['email', 'age', 'url'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          email: { type: 'string' },
          age: { type: 'number' },
          url: { type: 'string' },
        },
        required: ['email', 'age', 'url'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { email: string; age: number; url: string };
      output: { email: string; age: number; url: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod enum with catch', async () => {
    const procedure = baseProcedure
      .input(z.object({ status: z.enum(['on', 'off']).catch('off') }))
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { status: { type: 'string', enum: ['off', 'on'] } },
        required: ['status'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { status: { type: 'string', enum: ['off', 'on'] } },
        required: ['status'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { status: 'off' | 'on' };
      output: { status: 'off' | 'on' };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod pipe as its input type for input and its output type for output', async () => {
    const procedure = baseProcedure
      .input(z.object({ value: z.string().pipe(z.coerce.number()) }))
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { value: { type: 'string' } },
        required: ['value'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { value: { type: 'number' } },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { value: string };
      output: { value: number };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
