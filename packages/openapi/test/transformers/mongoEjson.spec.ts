import { initTRPC } from '@trpc/server';
import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { createHeyApiClient } from '../harness/heyApiClient';
import { mongoEjsonTransformer } from './mongoEjsonTransformer';

const richSchema = z.object({
  name: z.string(),
  count: z.number(),
  active: z.boolean(),
  tags: z.array(z.string()),
  at: z.date(),
  meta: z.object({ createdBy: z.string(), updatedAt: z.date() }),
  items: z.array(z.object({ id: z.number(), label: z.string() })),
});

type Rich = {
  name: string;
  count: number;
  active: boolean;
  tags: Array<string>;
  at: Date;
  meta: { createdBy: string; updatedAt: Date };
  items: Array<{ id: number; label: string }>;
};

const richInput = {
  name: 'Alice',
  count: 42,
  active: true,
  tags: ['a', 'b'],
  at: new Date('2025-06-15T10:00:00Z'),
  meta: { createdBy: 'admin', updatedAt: new Date('2025-06-16T12:00:00Z') },
  items: [
    { id: 1, label: 'first' },
    { id: 2, label: 'second' },
  ],
};

const t = initTRPC.create({ transformer: mongoEjsonTransformer });

describe('MongoDB Extended JSON v2 transformer', () => {
  it('round-trips strings, numbers, booleans, arrays and Dates through the transformer', () => {
    const serialized = mongoEjsonTransformer.serialize(richInput);
    const deserialized = mongoEjsonTransformer.deserialize(serialized);

    expect(deserialized).toStrictEqual(richInput);
  });

  it('documents a query with rich input and output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: t.procedure
          .input(richSchema)
          .output(richSchema)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "count": { "type": "number" },
              "active": { "type": "boolean" },
              "tags": { "type": "array", "items": { "type": "string" } },
              "at": { "type": "string", "format": "date-time" },
              "meta": {
                "type": "object",
                "properties": {
                  "createdBy": { "type": "string" },
                  "updatedAt": { "type": "string", "format": "date-time" },
                },
                "required": ["createdBy", "updatedAt"],
                "additionalProperties": false,
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "number" },
                    "label": { "type": "string" },
                  },
                  "required": ["id", "label"],
                  "additionalProperties": false,
                },
              },
            },
            "required": ["name", "count", "active", "tags", "at", "meta", "items"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "count": { "type": "number" },
              "active": { "type": "boolean" },
              "tags": { "type": "array", "items": { "type": "string" } },
              "at": { "type": "string", "format": "date-time" },
              "meta": {
                "type": "object",
                "properties": {
                  "createdBy": { "type": "string" },
                  "updatedAt": { "type": "string", "format": "date-time" },
                },
                "required": ["createdBy", "updatedAt"],
                "additionalProperties": false,
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "number" },
                    "label": { "type": "string" },
                  },
                  "required": ["id", "label"],
                  "additionalProperties": false,
                },
              },
            },
            "required": ["name", "count", "active", "tags", "at", "meta", "items"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: Rich;
        output: Rich;
      };
    }>();
  });

  it('documents a mutation with rich input and output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: t.procedure
          .input(richSchema)
          .output(richSchema)
          .mutation(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "count": { "type": "number" },
              "active": { "type": "boolean" },
              "tags": { "type": "array", "items": { "type": "string" } },
              "at": { "type": "string", "format": "date-time" },
              "meta": {
                "type": "object",
                "properties": {
                  "createdBy": { "type": "string" },
                  "updatedAt": { "type": "string", "format": "date-time" },
                },
                "required": ["createdBy", "updatedAt"],
                "additionalProperties": false,
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "number" },
                    "label": { "type": "string" },
                  },
                  "required": ["id", "label"],
                  "additionalProperties": false,
                },
              },
            },
            "required": ["name", "count", "active", "tags", "at", "meta", "items"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "count": { "type": "number" },
              "active": { "type": "boolean" },
              "tags": { "type": "array", "items": { "type": "string" } },
              "at": { "type": "string", "format": "date-time" },
              "meta": {
                "type": "object",
                "properties": {
                  "createdBy": { "type": "string" },
                  "updatedAt": { "type": "string", "format": "date-time" },
                },
                "required": ["createdBy", "updatedAt"],
                "additionalProperties": false,
              },
              "items": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "number" },
                    "label": { "type": "string" },
                  },
                  "required": ["id", "label"],
                  "additionalProperties": false,
                },
              },
            },
            "required": ["name", "count", "active", "tags", "at", "meta", "items"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: Rich;
        output: Rich;
      };
    }>();
  });

  it('round-trips rich types through a query', async () => {
    const router = t.router({
      query: t.procedure
        .input(richSchema)
        .output(richSchema)
        .query(({ input }) => input),
    });
    await using client = await createHeyApiClient({
      router,
      transformer: mongoEjsonTransformer,
    });

    const result = await client.sdk.query({ query: { input: richInput } });

    expect(result.data?.result.data).toStrictEqual(richInput);
  });

  it('round-trips rich types through a mutation', async () => {
    const router = t.router({
      mutate: t.procedure
        .input(richSchema)
        .output(richSchema)
        .mutation(({ input }) => input),
    });
    await using client = await createHeyApiClient({
      router,
      transformer: mongoEjsonTransformer,
    });

    const result = await client.sdk.mutate({ body: richInput });

    expect(result.data?.result.data).toStrictEqual(richInput);
  });
});
