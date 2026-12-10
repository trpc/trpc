import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

enum Direction {
  Up = 'UP',
  Down = 'DOWN',
  Left = 'LEFT',
  Right = 'RIGHT',
}

enum NumericStatus {
  Active = 1,
  Inactive = 2,
  Pending = 3,
}

enum MixedEnum {
  Foo = 'FOO',
  Bar = 1,
  Baz = 'BAZ',
}

describe('enums', () => {
  it('documents a zod enum input and output as a string enum', async () => {
    const procedure = baseProcedure
      .input(z.object({ status: z.enum(['active', 'inactive', 'pending']) }))
      .output(z.object({ status: z.enum(['active', 'inactive', 'pending']) }))
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['active', 'inactive', 'pending'],
          },
        },
        required: ['status'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['active', 'inactive', 'pending'],
          },
        },
        required: ['status'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        status: 'active' | 'inactive' | 'pending';
      };
      output: {
        status: 'active' | 'inactive' | 'pending';
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod nativeEnum as a string enum', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          direction: z.nativeEnum({
            Up: 'UP',
            Down: 'DOWN',
            Left: 'LEFT',
            Right: 'RIGHT',
          } as const),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          direction: {
            type: 'string',
            enum: ['DOWN', 'LEFT', 'RIGHT', 'UP'],
          },
        },
        required: ['direction'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          direction: {
            type: 'string',
            enum: ['DOWN', 'LEFT', 'RIGHT', 'UP'],
          },
        },
        required: ['direction'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        direction: 'DOWN' | 'LEFT' | 'RIGHT' | 'UP';
      };
      output: {
        direction: 'DOWN' | 'LEFT' | 'RIGHT' | 'UP';
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a TypeScript string enum output as a string enum', async () => {
    const procedure = baseProcedure.query(() => {
      const dir = Direction.Up as Direction;
      return { direction: dir };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          direction: {
            type: 'string',
            enum: ['UP', 'DOWN', 'LEFT', 'RIGHT'],
          },
        },
        required: ['direction'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a TypeScript numeric enum output as a number enum', async () => {
    const procedure = baseProcedure.query(() => {
      const status = NumericStatus.Active as NumericStatus;
      return { status };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          status: {
            type: 'number',
            enum: [1, 2, 3],
          },
        },
        required: ['status'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        status: 1 | 2 | 3;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a TypeScript mixed string/number enum output', async () => {
    const procedure = baseProcedure.query(() => {
      const val = MixedEnum.Foo as MixedEnum;
      return { value: val };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          value: {
            oneOf: [
              {
                type: 'string',
                const: 'FOO',
              },
              {
                type: 'number',
                const: 1,
              },
              {
                type: 'string',
                const: 'BAZ',
              },
            ],
          },
        },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        value: 'FOO' | 1 | 'BAZ';
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
