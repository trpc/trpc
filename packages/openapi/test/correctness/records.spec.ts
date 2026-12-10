import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

describe('records', () => {
  it('documents zod records with typed additionalProperties and types them as index signatures', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          metadata: z.record(z.string(), z.string()),
          scores: z.record(z.string(), z.number()),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          metadata: {
            type: 'object',
            additionalProperties: {
              type: 'string',
            },
          },
          scores: {
            type: 'object',
            additionalProperties: {
              type: 'number',
            },
          },
        },
        required: ['metadata', 'scores'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          metadata: {
            type: 'object',
            additionalProperties: {
              type: 'string',
            },
          },
          scores: {
            type: 'object',
            additionalProperties: {
              type: 'number',
            },
          },
        },
        required: ['metadata', 'scores'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        metadata: {
          [key: string]: string;
        };
        scores: {
          [key: string]: number;
        };
      };
      output: {
        metadata: {
          [key: string]: string;
        };
        scores: {
          [key: string]: number;
        };
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a Record<string, number> output as an object with additionalProperties', async () => {
    const procedure = baseProcedure.query(() => {
      const map: Record<string, number> = { a: 1, b: 2 };
      return map;
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        additionalProperties: {
          type: 'number',
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        [key: string]: number;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
