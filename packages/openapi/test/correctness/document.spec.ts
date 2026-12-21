import * as path from 'node:path';
import { initTRPC } from '@trpc/server';
import { z } from 'zod';
import { generateOpenAPIDocument } from '../../src/generate';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { createHeyApiClient } from '../harness/heyApiClient';
import { t } from '../harness/trpc';

const fixturePath = path.resolve(
  import.meta.dirname,
  '..',
  'fixtures',
  'appRouter.ts',
);

class RateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super('Too many requests');
  }
}

interface TreeNode {
  value: number;
  children: TreeNode[];
}

interface Profile {
  id: number;
  name: string;
}

declare const slugBrand: unique symbol;
type Slug = `${string}-${string}` & { readonly [slugBrand]: 'Slug' };

const tag = Symbol('tag');

describe('document', () => {
  it('produces documents that pass OpenAPI 3.1 validation', async () => {
    const tMixed = initTRPC.create({
      errorFormatter(opts) {
        return {
          ...opts.shape,
          data: { ...opts.shape.data, requestId: 'req_1' },
        };
      },
    });
    const router = tMixed.router({
      primitive: tMixed.procedure.query(() => 1),
      object: tMixed.procedure
        .input(z.object({ name: z.string(), age: z.number().optional() }))
        .mutation(({ input }) => input),
      optionalInput: tMixed.procedure
        .input(z.string().optional())
        .query(({ input }) => input ?? null),
      user: tMixed.router({
        profile: tMixed.procedure.query((): Profile => ({ id: 1, name: 'a' })),
      }),
      tree: tMixed.procedure.query((): TreeNode => ({
        value: 1,
        children: [],
      })),
      collections: tMixed.procedure.query(() => ({
        list: [1, 2],
        pair: ['a', 1] as [string, number],
        record: {} as Record<string, boolean>,
        status: null as 'on' | 'off' | null,
        slug: 'a-b' as `${string}-${string}`,
      })),
      dates: tMixed.procedure
        .input(z.object({ at: z.date() }))
        .query(({ input }) => input.at),
      branded: tMixed.procedure
        .input(z.object({ userId: z.string().brand<'UserId'>() }))
        .query(({ input }) => input.userId),
      limited: tMixed.procedure
        .errors((opts) => {
          if (opts.error.cause instanceof RateLimitError) {
            return {
              ...opts.shape,
              data: {
                ...opts.shape.data,
                retryAfterMs: opts.error.cause.retryAfterMs,
              },
            };
          }
          return undefined;
        })
        .mutation(() => ({ ok: true })),
    });

    const doc = await generateOpenApiDoc(router, {
      title: 'Mixed API',
      version: '1.0.0',
      servers: [{ url: 'https://api.example.com/trpc' }],
    });
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      primitive: { input: void; output: number };
      object: {
        input: { name: string; age?: number | undefined };
        output: { name: string; age?: number | undefined };
      };
      optionalInput: { input: string | undefined; output: string | null };
      'user.profile': { input: void; output: Profile };
      tree: { input: void; output: TreeNode };
      collections: {
        input: void;
        output: {
          list: number[];
          pair: [string, number];
          record: { [key: string]: boolean };
          status: 'off' | 'on' | null;
          slug: string;
        };
      };
      dates: { input: { at: Date }; output: Date };
      branded: { input: { userId: string }; output: string };
      limited: { input: void; output: { ok: boolean } };
    }>();

    expect(Object.keys(doc.paths ?? {})).toEqual([
      '/primitive',
      '/object',
      '/optionalInput',
      '/user.profile',
      '/tree',
      '/collections',
      '/dates',
      '/branded',
      '/limited',
    ]);
  });

  it('emits OpenAPI 3.1.1 with the base dialect, the given title and version, and dot-joined path keys', async () => {
    const router = t.router({
      greeting: t.procedure.query(() => 'hello'),
      user: t.router({
        create: t.procedure
          .input(z.object({ name: z.string() }))
          .mutation(({ input }) => input),
      }),
    });

    const doc = await generateOpenApiDoc(router, {
      title: 'Test API',
      version: '1.0.0',
    });
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      greeting: { input: void; output: string };
      'user.create': { input: { name: string }; output: { name: string } };
    }>();

    expect(doc.openapi).toEqual('3.1.1');
    expect(doc.jsonSchemaDialect).toEqual(
      'https://spec.openapis.org/oas/3.1/dialect/base',
    );
    expect(doc.info).toEqual({ title: 'Test API', version: '1.0.0' });
    expect(Object.keys(doc.paths ?? {})).toEqual(['/greeting', '/user.create']);
  });

  it('defaults the title, version and export name', async () => {
    const doc = await generateOpenAPIDocument(fixturePath);

    expect(doc.info).toEqual({ title: 'tRPC API', version: '0.0.0' });
    expect(Object.keys(doc.paths ?? {})).toEqual(['/greeting']);
  });

  it('passes servers through and omits them when none are given', async () => {
    const router = t.router({
      greeting: t.procedure.query(() => 'hello'),
    });

    const doc = await generateOpenApiDoc(router, {
      servers: [
        { url: 'https://api.example.com/trpc', description: 'production' },
        { url: 'http://localhost:3000/trpc' },
      ],
    });
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      greeting: { input: void; output: string };
    }>();
    const withoutServers = await generateOpenAPIDocument(fixturePath);

    expect(doc.servers).toEqual([
      { url: 'https://api.example.com/trpc', description: 'production' },
      { url: 'http://localhost:3000/trpc' },
    ]);
    expect(withoutServers.servers).toBeUndefined();
  });

  it('joins nested path segments with the pathSeparator option', async () => {
    const router = t.router({
      greeting: t.procedure.query(() => 'hello'),
      complexTypes: t.router({
        passthrough: t.procedure
          .input(z.object({ id: z.number() }))
          .query(({ input }) => input),
      }),
    });

    const doc = await generateOpenApiDoc(router, { pathSeparator: '~' });
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      greeting: { input: void; output: string };
      'complexTypes.passthrough': {
        input: { id: number };
        output: { id: number };
      };
    }>();

    expect(Object.keys(doc.paths ?? {})).toEqual([
      '/greeting',
      '/complexTypes~passthrough',
    ]);
  });

  it("joins nested path segments with the router's own pathSeparator and keeps dotted operationIds", async () => {
    const tTilde = initTRPC.create({ pathSeparator: '~' });
    const router = tTilde.router({
      post: tTilde.router({
        byId: tTilde.procedure
          .input(z.object({ id: z.number() }))
          .query(({ input }) => input),
      }),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /post~byId": {
          "input": {
            "type": "object",
            "properties": { "id": { "type": "number" } },
            "required": ["id"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": { "id": { "type": "number" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      'post.byId': { input: { id: number }; output: { id: number } };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      PostByIdData: {
        body?: never;
        path?: never;
        query: { input: { id: number } };
        url: '/post~byId';
      };
    }>();
    const byId = doc.paths?.['/post~byId']?.get;

    expect({ operationId: byId?.operationId, tags: byId?.tags }).toEqual({
      operationId: 'post.byId',
      tags: ['post'],
    });
  });

  it("uses the router's own pathSeparator and generates a client that calls that path", async () => {
    const tTilde = initTRPC.create({ pathSeparator: '~' });
    const router = tTilde.router({
      post: tTilde.router({
        byId: tTilde.procedure
          .input(z.object({ id: z.number() }))
          .query(({ input }) => input),
      }),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.post.byId({ query: { input: { id: 1 } } });

    expect(new URL(result.response.url).pathname).toEqual('/post~byId');
    expect(result.data?.result.data).toEqual({ id: 1 });
  });

  it('joins deeply nested router paths and tags each operation with its top-level segment', async () => {
    const router = t.router({
      simpleQuery: t.procedure.query(() => 42),
      level1: t.router({
        level2: t.router({
          level3: t.router({
            deep: t.procedure.query(() => 'deep'),
          }),
        }),
      }),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      simpleQuery: { input: void; output: number };
      'level1.level2.level3.deep': { input: void; output: string };
    }>();
    const deep = doc.paths?.['/level1.level2.level3.deep']?.get;
    const simpleQuery = doc.paths?.['/simpleQuery']?.get;

    expect({ operationId: deep?.operationId, tags: deep?.tags }).toEqual({
      operationId: 'level1.level2.level3.deep',
      tags: ['level1'],
    });
    expect({
      operationId: simpleQuery?.operationId,
      tags: simpleQuery?.tags,
    }).toEqual({ operationId: 'simpleQuery', tags: ['simpleQuery'] });
  });

  it('includes the procedures of a mergeRouters() router nested under a key', async () => {
    const a = t.router({ fromA: t.procedure.query(() => 1) });
    const b = t.router({ fromB: t.procedure.query(() => 'b') });
    const router = t.router({
      plain: a,
      merged: t.mergeRouters(a, b),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /plain.fromA": { "output": { "type": "number" } },
        "GET /merged.fromB": { "output": { "type": "string" } },
        "GET /merged.fromA": { "output": { "type": "number" } },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      'plain.fromA': { input: void; output: number };
      'merged.fromA': { input: void; output: number };
      'merged.fromB': { input: void; output: string };
    }>();
  });

  it('throws naming the missing export and listing the available ones', async () => {
    await expect(
      generateOpenAPIDocument(fixturePath, { exportName: 'NonExistent' }),
    ).rejects.toThrow(
      `No export named 'NonExistent' found in: ${fixturePath}\nAvailable exports: AppRouter`,
    );
  });

  it('throws when the router file does not exist', async () => {
    const missingPath = '/nonexistent/router.ts';

    await expect(generateOpenAPIDocument(missingPath)).rejects.toThrow(
      `Could not load TypeScript file: ${missingPath}`,
    );
  });

  it('never leaks compiler-internal symbol keys into schemas', async () => {
    const router = t.router({
      zodBrand: t.procedure
        .input(z.object({ userId: z.string().brand<'UserId'>() }))
        .query(({ input }) => input),
      uniqueSymbolBrand: t.procedure.query(() => ({ slug: 'a-b' as Slug })),
      symbolKey: t.procedure.query(() => ({ name: 'a', [tag]: 1 })),
      bytes: t.procedure.query(() => ({ bytes: new Uint8Array() })),
      promise: t.procedure.query(() => ({ later: Promise.resolve(1) })),
      fn: t.procedure.query(() => ({ name: 'a', run: () => 1 })),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      zodBrand: { input: { userId: string }; output: { userId: string } };
      uniqueSymbolBrand: { input: void; output: { slug: string } };
      symbolKey: { input: void; output: { name: string } };
      bytes: { input: void; output: { bytes: Blob | File } };
      promise: { input: void; output: { later: number } };
      fn: { input: void; output: { name: string } };
    }>();

    expect(JSON.stringify(doc)).not.toMatch(/__@/);
    expect(doc.paths?.['/symbolKey']?.get?.responses?.['200']).toEqual({
      description: 'Successful response',
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              result: {
                type: 'object',
                properties: {
                  data: {
                    type: 'object',
                    properties: { name: { type: 'string' } },
                    required: ['name'],
                    additionalProperties: false,
                  },
                },
                required: ['data'],
              },
            },
            required: ['result'],
          },
        },
      },
    });
  });
});
