import { z } from 'zod';
import {
  assertRouterWithHeyApi,
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
  makeRouterCodegenType,
} from './assertWithHeyApi';
import { baseProcedure, t } from './trpc';

interface Profile {
  id: number;
  name: string;
}

const optionalBObject = makeOpenApi({
  input: {
    type: 'object',
    properties: { a: { type: 'string' }, b: { type: 'number' } },
    required: ['a'],
    additionalProperties: false,
  },
  output: { type: 'number' },
});

describe('assertWithHeyApi', () => {
  it('rejects an OpenAPI fragment that differs from the generated one', async () => {
    const procedure = baseProcedure.query(() => 1);
    const openapi = makeOpenApi({ output: { type: 'string' } });

    await expect(assertWithHeyApi({ procedure, openapi })).rejects.toThrow(
      /deeply equal/,
    );
  });

  it('rejects a codegen type that drops an optional property', async () => {
    const procedure = baseProcedure
      .input(z.object({ a: z.string(), b: z.number().optional() }))
      .mutation(() => 1);
    const expectedCodegenType = makeCodegenType<{
      input: { a: string };
      output: number;
    }>();

    await expect(
      assertWithHeyApi({
        procedure,
        openapi: optionalBObject,
        expectedCodegenType,
      }),
    ).rejects.toThrow(/not identical/);
  });

  it('rejects an any codegen type', async () => {
    const procedure = baseProcedure.query(() => 1);
    const openapi = makeOpenApi({ output: { type: 'number' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: any;
    }>();

    await expect(
      assertWithHeyApi({ procedure, openapi, expectedCodegenType }),
    ).rejects.toThrow(/not identical/);
  });

  it('rejects a required codegen input for an optional input', async () => {
    const procedure = baseProcedure
      .input(z.string().optional())
      .mutation(() => 1);
    const openapi = makeOpenApi({
      input: { type: 'string' },
      inputOptional: true,
      output: { type: 'number' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: string;
      output: number;
    }>();

    await expect(
      assertWithHeyApi({ procedure, openapi, expectedCodegenType }),
    ).rejects.toThrow(/'undefined' is not assignable to type 'string'/);
  });

  it('reads local types from the current test only', async () => {
    type Scoped = string;
    const procedure = baseProcedure.query((): Scoped => 'a');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Scoped;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('reads a same-named local type from its own test', async () => {
    type Scoped = number;
    const procedure = baseProcedure.query((): Scoped => 1);
    const openapi = makeOpenApi({ output: { type: 'number' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Scoped;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('accepts an exact match', async () => {
    const procedure = baseProcedure
      .input(z.object({ a: z.string(), b: z.number().optional() }))
      .mutation(() => 1);
    const expectedCodegenType = makeCodegenType<{
      input: { a: string; b?: number };
      output: number;
    }>();

    await assertWithHeyApi({
      procedure,
      openapi: optionalBObject,
      expectedCodegenType,
    });
  });
});

describe('assertRouterWithHeyApi', () => {
  it('checks procedures and named types of a whole router', async () => {
    const router = t.router({
      user: t.router({
        get: baseProcedure
          .input(z.object({ id: z.number() }))
          .query((): Profile => ({ id: 1, name: 'a' })),
      }),
    });
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: { 'user.get': { input: { id: number }; output: Profile } };
      types: { Profile: Profile };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

    expect(Object.keys(doc.paths ?? {})).toEqual(['/user.get']);
  });
});
