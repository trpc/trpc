import { initTRPC } from '@trpc/server';
import { z } from 'zod';
import { generateOpenApiDoc } from './generateOpenApiDoc';
import { printOpenApiDocument } from './openApiSerializer';
import { baseProcedure, t } from './trpc';

interface Profile {
  id: number;
  name: string;
}

type Shadowed = boolean;

describe('generateOpenApiDoc', () => {
  it('generates through a real module that is type-checked and imported', async () => {
    type Item = { id: number };
    const tilde = initTRPC.create({ pathSeparator: '~' });
    const itemInput = z.object({ id: z.number().describe('The item id') });
    const router = tilde.router({
      item: tilde.router({
        get: tilde.procedure.input(itemInput).query(({ input }): Item => input),
      }),
    });

    const doc = await generateOpenApiDoc(router);

    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /item~get": {
          "input": {
            "type": "object",
            "properties": { "id": { "type": "number", "description": "The item id" } },
            "required": ["id"],
            "additionalProperties": false,
          },
          "output": { "$ref": "#/components/schemas/Item" },
        },
        "#/components/schemas": {
          "Item": {
            "type": "object",
            "properties": { "id": { "type": "number" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
  });

  it.each([1])(
    'rejects a router that depends on a callback parameter',
    async (value) => {
      await expect(
        generateOpenApiDoc(
          t.router({ procedure: baseProcedure.query(() => value) }),
        ),
      ).rejects.toThrow(/uses value, which an enclosing statement declares/);
    },
  );
});

describe('toBeValidOpenApiDoc', () => {
  it('names the offending line of an invalid document', async () => {
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => 1) }),
    );

    await expect(
      expect({
        ...doc,
        info: { version: '1.0.0' },
      }).toBeValidOpenApiDoc(),
    ).rejects.toThrow(/expected a valid OpenAPI document:\n.*title/);
  });
});

describe('toGenerateHeyApiTypes', () => {
  it('accepts an exact match', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ a: z.string(), b: z.number().optional() }))
          .mutation(() => 1),
      }),
    );

    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: { a: string; b?: number }; output: number };
    }>();
  });

  it('rejects a type that drops an optional property, with a diff', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ a: z.string(), b: z.number().optional() }))
          .mutation(() => 1),
      }),
    );

    await expect(
      expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: { a: string }; output: number };
      }>(),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/not identical/),
      actual: expect.stringContaining('b?: number'),
      expected: expect.not.stringContaining('b?: number'),
    });
  });

  it('rejects an any type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => 1) }),
    );

    await expect(
      expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: void; output: any };
      }>(),
    ).rejects.toThrow(/not identical/);
  });

  it('rejects a required input for an optional input', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.input(z.string().optional()).mutation(() => 1),
      }),
    );

    await expect(
      expect(doc).toGenerateHeyApiTypes<{
        procedure: { input: string; output: number };
      }>(),
    ).rejects.toThrow(/'undefined' is not assignable to type 'string'/);
  });

  it('rejects a list that leaves out a procedure', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        listed: baseProcedure.query(() => 1),
        forgotten: baseProcedure.query(() => 'a'),
      }),
    );

    await expect(
      expect(doc).toGenerateHeyApiTypes<{
        listed: { input: void; output: number };
      }>(),
    ).rejects.toThrow(/forgotten/);
  });

  it('reads local types from the current test only', async () => {
    type Scoped = string;
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query((): Scoped => 'a') }),
    );

    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: Scoped };
    }>();
  });

  it('reads a same-named local type from its own test', async () => {
    type Scoped = number;
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query((): Scoped => 1) }),
    );

    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: Scoped };
    }>();
  });

  it('prefers a local type over a module type of the same name', async () => {
    type Shadowed = string;
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query((): Shadowed => 'a') }),
    );

    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: Shadowed };
    }>();
  });

  it('checks each call against its own type argument', async () => {
    const numberDoc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => 1) }),
    );
    const stringDoc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => 'a') }),
    );

    await expect(numberDoc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: number };
    }>();
    await expect(stringDoc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: string };
    }>();
  });
});

describe('toGenerateHeyApiNamedTypes', () => {
  it('compares only the top-level names it lists', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        user: t.router({
          get: baseProcedure
            .input(z.object({ id: z.number() }))
            .query((): Profile => ({ id: 1, name: 'a' })),
        }),
      }),
    );

    await expect(doc).toGenerateHeyApiTypes<{
      'user.get': { input: { id: number }; output: Profile };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      Profile: { id: number; name: string };
    }>();
  });
});

describe('expected type declarations', () => {
  it('ignores a declaration that only shares its name with a key of the expected type', async () => {
    class Opaque {
      secret = 1;
    }
    type Item = { value: Opaque };
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => ({ Item: 1 })) }),
    );

    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { Item: number } };
    }>();
    expectTypeOf<Item['value']>().toEqualTypeOf<Opaque>();
  });
});

describe('openApiSerializer', () => {
  it('prints everything that differs from the defaults', async () => {
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => 1) }),
    );

    expect({
      ...doc,
      info: { title: 'Custom', version: '2.0.0' },
    }).toMatchInlineSnapshot(`
      {
        "info": { "title": "Custom", "version": "2.0.0" },
        "GET /procedure": { "output": { "type": "number" } },
      }
    `);
  });

  it('folds only the standard event stream response into events', async () => {
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => 1) }),
    );
    const description =
      'A stream of server-sent events. Each value the subscription yields is an event without an `event` name, with the value as JSON in `data`. A value sent with `tracked()` also sets the event `id`. tRPC also sends `connected`, `ping`, `restore-id` and `return` events, and a `serialized-error` event whose `data` is the `error` object of the error response.';
    const operation = (
      operationId: string,
      description: string,
      media: object,
    ) => ({
      get: {
        operationId,
        tags: [operationId],
        responses: {
          '200': { description, content: { 'text/event-stream': media } },
        },
      },
    });

    expect({
      ...doc,
      paths: {
        '/typed': operation('typed', description, {
          schema: { type: 'number' },
        }),
        '/untyped': operation('untyped', description, {}),
        '/changed': operation('changed', 'Changed', {}),
      },
    }).toMatchInlineSnapshot(`
      {
        "GET /typed": { "events": { "type": "number" } },
        "GET /untyped": { "events": {} },
        "GET /changed": {
          "responses": {
            "200": {
              "description": "Changed",
              "content": { "text/event-stream": {} },
            },
          },
        },
      }
    `);
  });

  it('folds only the standard JSONL stream into lines', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.input(z.string()).query(async function* ({
          input,
        }) {
          yield input;
        }),
      }),
    );
    const changed = structuredClone(doc);
    const batch = changed.paths?.['/procedure']?.get?.parameters?.[0];
    if (batch && 'schema' in batch) {
      batch.schema = { type: 'integer', const: 2 };
    }

    const empty = await generateOpenApiDoc(t.router({}));

    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": { "type": "string" },
          "lines": [{ "const": 0 }, { "type": "string" }],
        },
      }
    `);
    expect(printOpenApiDocument(changed, empty)).toContain('"parameters"');
    expect(printOpenApiDocument(changed, empty)).not.toContain('"lines"');
  });
});
