import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

describe('arrays', () => {
  it('documents zod arrays of primitives, objects and arrays', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          tags: z.array(z.string()),
          items: z.array(
            z.object({
              id: z.number(),
              label: z.string(),
              active: z.boolean(),
            }),
          ),
          matrix: z.array(z.array(z.number())),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          tags: {
            type: 'array',
            items: {
              type: 'string',
            },
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'number',
                },
                label: {
                  type: 'string',
                },
                active: {
                  type: 'boolean',
                },
              },
              required: ['id', 'label', 'active'],
              additionalProperties: false,
            },
          },
          matrix: {
            type: 'array',
            items: {
              type: 'array',
              items: {
                type: 'number',
              },
            },
          },
        },
        required: ['tags', 'items', 'matrix'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          tags: {
            type: 'array',
            items: {
              type: 'string',
            },
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'number',
                },
                label: {
                  type: 'string',
                },
                active: {
                  type: 'boolean',
                },
              },
              required: ['id', 'label', 'active'],
              additionalProperties: false,
            },
          },
          matrix: {
            type: 'array',
            items: {
              type: 'array',
              items: {
                type: 'number',
              },
            },
          },
        },
        required: ['tags', 'items', 'matrix'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        tags: Array<string>;
        items: Array<{
          id: number;
          label: string;
          active: boolean;
        }>;
        matrix: Array<Array<number>>;
      };
      output: {
        tags: Array<string>;
        items: Array<{
          id: number;
          label: string;
          active: boolean;
        }>;
        matrix: Array<Array<number>>;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers an array of objects output', async () => {
    const procedure = baseProcedure.query(() => [
      { id: 1, name: 'Alice', active: true },
      { id: 2, name: 'Bob', active: false },
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: {
              type: 'number',
            },
            name: {
              type: 'string',
            },
            active: {
              type: 'boolean',
            },
          },
          required: ['id', 'name', 'active'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<{
        id: number;
        name: string;
        active: boolean;
      }>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a nested number[][] output', async () => {
    const procedure = baseProcedure.query(() => [
      [1, 2, 3],
      [4, 5, 6],
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: {
          type: 'array',
          items: {
            type: 'number',
          },
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<Array<number>>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps array elements that cannot be undefined non-nullable', async () => {
    const procedure = baseProcedure.query((): string[] => ['a']);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: {
          type: 'string',
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<string>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
