import { initTRPC } from '@trpc/server';
import superjson from 'superjson';
import { z } from 'zod';
import {
  configureTRPCHeyApiClient,
  createTRPCHeyApiClientConfig,
} from '../../src/heyapi';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { createHeyApiClient } from '../harness/heyApiClient';

interface ErrorBody {
  error: {
    code: number;
    message: string;
    data: { code: string; httpStatus: number };
  };
}

const t = initTRPC.create({ transformer: superjson });

describe('superjson', () => {
  it('returns the raw superjson envelope from an unconfigured client', async () => {
    const router = t.router({
      getEvent: t.procedure
        .input(z.object({ id: z.string(), at: z.date() }))
        .output(z.object({ id: z.string(), at: z.date() }))
        .query(({ input }) => input),
    });
    await using client = await createHeyApiClient({
      router,
      configure: false,
    });
    const input = { id: 'evt_1', at: new Date('2025-06-15T10:00:00Z') };

    const unserialized = await client.sdk.getEvent({ query: { input } });
    const result = await client.sdk.getEvent({
      query: { input },
      querySerializer: createTRPCHeyApiClientConfig({ transformer: superjson })
        .querySerializer,
    } as Parameters<typeof client.sdk.getEvent>[0]);

    expect(unserialized.data).toBeUndefined();
    expect(unserialized.error).toMatchInlineSnapshot(
      `[Error: Deeply-nested arrays/objects aren’t supported. Provide your own \`querySerializer()\` to handle these.]`,
    );
    expect(result.error).toBeUndefined();
    const innerData = result.data?.result.data as {
      json: { at: unknown };
      meta: unknown;
    };
    expect(innerData).toHaveProperty('json');
    expect(innerData).toHaveProperty('meta');
    expect(typeof innerData.json.at).toBe('string');
  });

  describe('round-trips Dates and bigints with the superjson client config', () => {
    it('documents a query with a Date input and output', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: t.procedure
            .input(z.object({ id: z.string(), at: z.date() }))
            .output(z.object({ id: z.string(), at: z.date() }))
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
                "id": { "type": "string" },
                "at": { "type": "string", "format": "date-time" },
              },
              "required": ["id", "at"],
              "additionalProperties": false,
            },
            "output": {
              "type": "object",
              "properties": {
                "id": { "type": "string" },
                "at": { "type": "string", "format": "date-time" },
              },
              "required": ["id", "at"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { id: string; at: Date };
          output: { id: string; at: Date };
        };
      }>();
    });

    it('documents a mutation with a Date input and output', async () => {
      const doc = await generateOpenApiDoc(
        t.router({
          procedure: t.procedure
            .input(z.object({ name: z.string(), at: z.date() }))
            .output(z.object({ name: z.string(), at: z.date() }))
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
                "at": { "type": "string", "format": "date-time" },
              },
              "required": ["name", "at"],
              "additionalProperties": false,
            },
            "output": {
              "type": "object",
              "properties": {
                "name": { "type": "string" },
                "at": { "type": "string", "format": "date-time" },
              },
              "required": ["name", "at"],
              "additionalProperties": false,
            },
          },
        }
      `);
      await expect(doc).toGenerateHeyApiTypes<{
        procedure: {
          input: { name: string; at: Date };
          output: { name: string; at: Date };
        };
      }>();
    });

    it('echoes Dates and bigints through queries and mutations', async () => {
      const router = t.router({
        getEvent: t.procedure
          .input(z.object({ id: z.string(), at: z.date() }))
          .output(z.object({ id: z.string(), at: z.date() }))
          .query(({ input }) => input),
        createEvent: t.procedure
          .input(z.object({ name: z.string(), at: z.date() }))
          .output(z.object({ name: z.string(), at: z.date() }))
          .mutation(({ input }) => input),
        getBigInt: t.procedure
          .input(z.object({ id: z.string(), amount: z.bigint() }))
          .output(z.object({ id: z.string(), amount: z.bigint() }))
          .query(({ input }) => input),
      });
      await using client = await createHeyApiClient({
        router,
        transformer: superjson,
      });

      const getEvent = await client.sdk.getEvent({
        query: {
          input: { id: 'evt_1', at: new Date('2025-06-15T10:00:00Z') },
        },
      });
      const createEvent = await client.sdk.createEvent({
        body: { name: 'Conference', at: new Date('2025-09-01T09:00:00Z') },
      });
      const getBigInt = await client.sdk.getBigInt({
        query: {
          input: { id: 'bi_1', amount: BigInt(9007199254740991) },
        },
      });

      expect(getEvent.data?.result.data).toEqual({
        id: 'evt_1',
        at: new Date('2025-06-15T10:00:00.000Z'),
      });
      expect(createEvent.data?.result.data).toEqual({
        name: 'Conference',
        at: new Date('2025-09-01T09:00:00.000Z'),
      });
      expect(getBigInt.data?.result.data).toEqual({
        id: 'bi_1',
        amount: BigInt(9007199254740991),
      });
    });
  });

  it('decodes errors once after configuring the same client twice', async () => {
    const router = t.router({
      getEvent: t.procedure.input(z.string()).query(({ input }) => input),
    });
    await using ctx = await createHeyApiClient({
      router,
      transformer: superjson,
    });
    const errors: unknown[] = [];
    ctx.client.interceptors.error.use((error) => {
      errors.push(structuredClone(error));
      return error;
    });
    const deserialize = vi.fn(superjson.deserialize);
    configureTRPCHeyApiClient(ctx.client, {
      transformer: { serialize: superjson.serialize, deserialize },
    });

    const result = await ctx.sdk.getEvent({ query: { input: 123 } });

    expect(result.response.status).toBe(400);
    expect(result.error).toMatchObject({
      error: { data: { code: 'BAD_REQUEST' } },
    });
    expect(deserialize).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([result.error]);
  });

  it('decodes errors after clearing interceptors and configuring again', async () => {
    const router = t.router({
      getEvent: t.procedure.input(z.string()).query(({ input }) => input),
    });
    await using ctx = await createHeyApiClient({
      router,
      transformer: superjson,
    });
    ctx.client.interceptors.error.clear();
    configureTRPCHeyApiClient(ctx.client, { transformer: superjson });

    const result = await ctx.sdk.getEvent({ query: { input: 123 } });

    expect(result.error).toMatchObject({
      error: { data: { code: 'BAD_REQUEST' } },
    });
  });

  it('stops decoding errors after configuring again without a transformer', async () => {
    const json = initTRPC.create();
    const router = json.router({
      getEvent: json.procedure.input(z.string()).query(({ input }) => input),
    });
    await using ctx = await createHeyApiClient({
      router,
      transformer: superjson,
    });
    configureTRPCHeyApiClient(ctx.client, {});

    const result = await ctx.sdk.getEvent({ query: { input: 123 } });

    expect(result.error).toMatchObject({
      error: { data: { code: 'BAD_REQUEST' } },
    });
  });

  it('deserializes the error object through the error interceptor', async () => {
    const router = t.router({
      getEvent: t.procedure
        .input(z.object({ id: z.string(), at: z.date() }))
        .output(z.object({ id: z.string(), at: z.date() }))
        .query(({ input }) => input),
    });
    await using client = await createHeyApiClient({
      router,
      transformer: superjson,
    });

    const result = await client.sdk.getEvent({
      query: { input: { id: 123, at: 'not-a-date' } },
    });

    const error = result.error as ErrorBody;
    expect(error.error.code).toBe(-32600);
    expect(error.error.data.code).toBe('BAD_REQUEST');
    expect(error.error.data.httpStatus).toBe(400);
    expect(error.error.message).toBeTypeOf('string');
  });
});
