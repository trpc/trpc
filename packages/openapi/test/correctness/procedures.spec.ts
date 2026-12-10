import { z } from 'zod';
import {
  assertRouterWithHeyApi,
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
  makeRouterCodegenType,
} from '../harness/assertWithHeyApi';
import { baseProcedure, t } from '../harness/trpc';

describe('procedures', () => {
  it('omits the input parameter and infers a string output for a query without input', async () => {
    const procedure = baseProcedure.query(() => 'hello');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('omits the input parameter for a z.undefined() input', async () => {
    const procedure = baseProcedure
      .input(z.undefined())
      .query(() => 'undefined input');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('omits the input parameter for a z.void() input', async () => {
    const procedure = baseProcedure.input(z.void()).query(() => 'void input');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it("sends a query's input as a required deepObject `input` parameter and wraps the output in result.data", async () => {
    const router = t.router({
      procedure: baseProcedure
        .input(z.object({ name: z.string() }))
        .output(z.object({ message: z.string() }))
        .query(({ input }) => ({ message: `Hello ${input.name}` })),
    });
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        procedure: { input: { name: string }; output: { message: string } };
      };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

    const operation = doc.paths?.['/procedure'];
    expect(Object.keys(operation ?? {})).toEqual(['get']);
    expect(operation?.get?.requestBody).toBeUndefined();
    expect(operation?.get?.parameters).toEqual([
      {
        name: 'input',
        in: 'query',
        required: true,
        style: 'deepObject',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
              additionalProperties: false,
            },
          },
        },
      },
    ]);
    expect(
      operation?.get?.responses?.['200'] &&
        'content' in operation.get.responses['200']
        ? operation.get.responses['200'].content?.['application/json']?.schema
        : undefined,
    ).toEqual({
      type: 'object',
      properties: {
        result: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: { message: { type: 'string' } },
              required: ['message'],
              additionalProperties: false,
            },
          },
          required: ['data'],
        },
      },
      required: ['result'],
    });
  });

  it("sends a mutation's input as a required JSON request body", async () => {
    const router = t.router({
      procedure: baseProcedure
        .input(z.object({ name: z.string(), age: z.number().optional() }))
        .mutation(({ input }) => ({ id: 2, ...input })),
    });
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        procedure: {
          input: { name: string; age?: number };
          output: { name: string; age?: number; id: number };
        };
      };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

    const operation = doc.paths?.['/procedure'];
    expect(Object.keys(operation ?? {})).toEqual(['post']);
    expect(operation?.post?.parameters).toBeUndefined();
    expect(operation?.post?.requestBody).toEqual({
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: { name: { type: 'string' }, age: { type: 'number' } },
            required: ['name'],
            additionalProperties: false,
          },
        },
      },
    });
  });

  it("sends a mutation's primitive input as a JSON body", async () => {
    const router = t.router({
      procedure: baseProcedure.input(z.string()).mutation(({ input }) => input),
    });
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: { procedure: { input: string; output: string } };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

    const operation = doc.paths?.['/procedure'];
    expect(Object.keys(operation ?? {})).toEqual(['post']);
    expect(operation?.post?.parameters).toBeUndefined();
    expect(operation?.post?.requestBody).toEqual({
      required: true,
      content: { 'application/json': { schema: { type: 'string' } } },
    });
  });

  it('omits the request body for a mutation without input', async () => {
    const router = t.router({
      procedure: baseProcedure.mutation(() => ({ success: true })),
    });
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: { procedure: { input: void; output: { success: boolean } } };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });

    const operation = doc.paths?.['/procedure'];
    expect(Object.keys(operation ?? {})).toEqual(['post']);
    expect(operation?.post?.requestBody).toBeUndefined();
    expect(operation?.post?.parameters).toBeUndefined();
  });

  it('omits result.data for a procedure that returns undefined', async () => {
    const procedure = baseProcedure.mutation(() => undefined);
    const openapi = makeOpenApi({});
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: void;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('omits result.data for a procedure that returns void', async () => {
    const procedure = baseProcedure.mutation((): void => undefined);
    const openapi = makeOpenApi({});
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: void;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('excludes subscriptions and their types from the document', async () => {
    const router = t.router({
      procedure: baseProcedure.subscription(async function* () {
        yield 'data';
      }),
    });

    const doc = await assertRouterWithHeyApi({ router });

    expect(Object.keys(doc.paths ?? {})).toEqual([]);
    expect(
      Object.keys(doc.components?.schemas ?? {}).filter((name) =>
        name.includes('AsyncIterable'),
      ),
    ).toEqual([]);
  });
});
