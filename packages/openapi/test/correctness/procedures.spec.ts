import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('procedures', () => {
  it('omits the input parameter and infers a string output for a query without input', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => 'hello'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it('omits the input parameter for a z.undefined() input', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.undefined())
          .query(() => 'undefined input'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it('omits the input parameter for a z.void() input', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.input(z.void()).query(() => 'void input'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it("sends a query's input as a required deepObject `input` parameter and wraps the output in result.data", async () => {
    const router = t.router({
      procedure: baseProcedure
        .input(z.object({ name: z.string() }))
        .output(z.object({ message: z.string() }))
        .query(({ input }) => ({ message: `Hello ${input.name}` })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: { name: string }; output: { message: string } };
    }>();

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

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { name: string; age?: number };
        output: { name: string; age?: number; id: number };
      };
    }>();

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

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: string; output: string };
    }>();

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

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { success: boolean } };
    }>();

    const operation = doc.paths?.['/procedure'];
    expect(Object.keys(operation ?? {})).toEqual(['post']);
    expect(operation?.post?.requestBody).toBeUndefined();
    expect(operation?.post?.parameters).toBeUndefined();
  });

  it('omits result.data for a procedure that returns undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.mutation(() => undefined),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`{ "POST /procedure": {} }`);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: void;
      };
    }>();
  });

  it('omits result.data for a procedure that returns void', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.mutation((): void => undefined),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`{ "POST /procedure": {} }`);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: void;
      };
    }>();
  });

  it('excludes subscriptions and their types from the document', async () => {
    const router = t.router({
      procedure: baseProcedure.subscription(async function* () {
        yield 'data';
      }),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{}>();

    expect(Object.keys(doc.paths ?? {})).toEqual([]);
    expect(
      Object.keys(doc.components?.schemas ?? {}).filter((name) =>
        name.includes('AsyncIterable'),
      ),
    ).toEqual([]);
  });

  it('excludes procedures whose output streams, which only httpBatchStreamLink can call', async () => {
    const router = t.router({
      numbers: baseProcedure.query(async function* () {
        yield 1;
      }),
      report: baseProcedure.query(() => ({ total: Promise.resolve(42) })),
      feed: baseProcedure.mutation(() => ({
        items: (async function* () {
          yield 'item';
        })(),
      })),
      total: baseProcedure.query(async () => ({ total: 42 })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /total": {
          "output": {
            "type": "object",
            "properties": { "total": { "type": "number" } },
            "required": ["total"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      total: { input: void; output: { total: number } };
    }>();
  });

  it('excludes procedures whose output is a nullable stream or has a nullable or optional promise property', async () => {
    type Report = { total: number; later?: Promise<number> };
    const router = t.router({
      nullable: baseProcedure.query((): { later: Promise<number> | null } => ({
        later: Promise.resolve(42),
      })),
      optional: baseProcedure.query((): Report => ({
        total: 42,
        later: Promise.resolve(42),
      })),
      optionalFeed: baseProcedure.mutation(
        (): { items?: AsyncIterable<string> | null } => ({ items: null }),
      ),
      feedOrNull: baseProcedure.query((): AsyncIterable<number> | null =>
        (async function* () {
          yield 1;
        })(),
      ),
      reportOrNull: baseProcedure.query(
        (): { later: Promise<number> } | null => ({
          later: Promise.resolve(1),
        }),
      ),
      reportOrUndef: baseProcedure.query(
        (): { later: Promise<number> } | undefined => ({
          later: Promise.resolve(1),
        }),
      ),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{}>();
    expect(Object.keys(doc.paths ?? {})).toEqual([]);
  });

  it('includes procedures whose output properties are only null or undefined, or may be a plain value', async () => {
    const router = t.router({
      nullOnly: baseProcedure.query((): { empty: null } => ({ empty: null })),
      undefinedOnly: baseProcedure.query((): { empty?: undefined } => ({})),
      nullish: baseProcedure.query((): { empty?: null } => ({ empty: null })),
      maybePromise: baseProcedure.query(
        (): { total: Promise<number> | number } => ({ total: 42 }),
      ),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /nullOnly": {
          "output": {
            "type": "object",
            "properties": { "empty": { "type": "null" } },
            "required": ["empty"],
            "additionalProperties": false,
          },
        },
        "GET /undefinedOnly": {
          "output": {
            "type": "object",
            "properties": { "empty": {} },
            "additionalProperties": false,
          },
        },
        "GET /nullish": {
          "output": {
            "type": "object",
            "properties": { "empty": { "type": "null" } },
            "additionalProperties": false,
          },
        },
        "GET /maybePromise": {
          "output": {
            "type": "object",
            "properties": { "total": { "type": "number" } },
            "required": ["total"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      nullOnly: { input: void; output: { empty: null } };
      undefinedOnly: { input: void; output: { empty?: unknown } };
      nullish: { input: void; output: { empty?: null } };
      maybePromise: { input: void; output: { total: number } };
    }>();
  });
});
