import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type Status = 'active' | 'archived';

describe('literals', () => {
  it('documents zod string, number and boolean literals as const schemas', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          strLit: z.literal('hello'),
          numLit: z.literal(42),
          boolLit: z.literal(true),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          strLit: {
            type: 'string',
            const: 'hello',
          },
          numLit: {
            type: 'number',
            const: 42,
          },
          boolLit: {
            type: 'boolean',
            const: true,
          },
        },
        required: ['strLit', 'numLit', 'boolLit'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          strLit: {
            type: 'string',
            const: 'hello',
          },
          numLit: {
            type: 'number',
            const: 42,
          },
          boolLit: {
            type: 'boolean',
            const: true,
          },
        },
        required: ['strLit', 'numLit', 'boolLit'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        strLit: 'hello';
        numLit: 42;
        boolLit: true;
      };
      output: {
        strLit: 'hello';
        numLit: 42;
        boolLit: true;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a string literal output', async () => {
    const procedure = baseProcedure.query(() => 'hello' as const);
    const openapi = makeOpenApi({
      output: {
        type: 'string',
        const: 'hello',
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: 'hello';
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a number literal output', async () => {
    const procedure = baseProcedure.query(() => 42 as const);
    const openapi = makeOpenApi({
      output: {
        type: 'number',
        const: 42,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: 42;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a true literal output', async () => {
    const procedure = baseProcedure.query(() => true as const);
    const openapi = makeOpenApi({
      output: {
        type: 'boolean',
        const: true,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: true;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a false literal output', async () => {
    const procedure = baseProcedure.query(() => false as const);
    const openapi = makeOpenApi({
      output: {
        type: 'boolean',
        const: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: false;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('collapses a true | false union to boolean', async () => {
    const procedure = baseProcedure.query(() => {
      const val = true as true | false;
      return { flag: val };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          flag: {
            type: 'boolean',
          },
        },
        required: ['flag'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        flag: boolean;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod union of string literals as an enum', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          color: z.union([
            z.literal('red'),
            z.literal('green'),
            z.literal('blue'),
          ]),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          color: {
            type: 'string',
            enum: ['blue', 'green', 'red'],
          },
        },
        required: ['color'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          color: {
            type: 'string',
            enum: ['blue', 'green', 'red'],
          },
        },
        required: ['color'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        color: 'blue' | 'green' | 'red';
      };
      output: {
        color: 'blue' | 'green' | 'red';
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a string literal union property as an enum', async () => {
    const procedure = baseProcedure.query(() => {
      const status = 'active' as 'active' | 'inactive' | 'pending';
      return { status };
    });
    const openapi = makeOpenApi({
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
      input: void;
      output: {
        status: 'active' | 'inactive' | 'pending';
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a string literal union output as an enum', async () => {
    const procedure = baseProcedure.query((): Status => 'active');
    const openapi = makeOpenApi({
      output: {
        type: 'string',
        enum: ['active', 'archived'],
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: 'active' | 'archived';
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
