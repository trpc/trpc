import * as path from 'node:path';
import { initTRPC } from '@trpc/server';
import { z } from 'zod';
import { generateOpenAPIDocument } from '../../src/generate';
import {
  assertRouterWithHeyApi,
  makeRouterCodegenType,
} from '../harness/assertWithHeyApi';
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

    const doc = await assertRouterWithHeyApi({
      router,
      options: {
        title: 'Mixed API',
        version: '1.0.0',
        servers: [{ url: 'https://api.example.com/trpc' }],
      },
    });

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

    const doc = await assertRouterWithHeyApi({
      router,
      options: { title: 'Test API', version: '1.0.0' },
    });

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

    const doc = await assertRouterWithHeyApi({
      router,
      options: {
        servers: [
          { url: 'https://api.example.com/trpc', description: 'production' },
          { url: 'http://localhost:3000/trpc' },
        ],
      },
    });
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
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        greeting: { input: void; output: string };
        'complexTypes.passthrough': {
          input: { id: number };
          output: { id: number };
        };
      };
    }>();

    const doc = await assertRouterWithHeyApi({
      router,
      options: { pathSeparator: '~' },
      expectedCodegenType,
    });

    expect(Object.keys(doc.paths ?? {})).toEqual([
      '/greeting',
      '/complexTypes~passthrough',
    ]);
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
    const expectedCodegenType = makeRouterCodegenType<{
      procedures: {
        simpleQuery: { input: void; output: number };
        'level1.level2.level3.deep': { input: void; output: string };
      };
    }>();

    const doc = await assertRouterWithHeyApi({ router, expectedCodegenType });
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

  it('throws naming the missing export and listing the available ones', async () => {
    await expect(
      generateOpenAPIDocument(fixturePath, { exportName: 'NonExistent' }),
    ).rejects.toThrow(
      `No export named 'NonExistent' found in: ${fixturePath}\nAvailable exports: AppRouter`,
    );
  });

  it('throws when the router file does not exist', async () => {
    const missingPath = path.resolve(
      import.meta.dirname,
      '..',
      'fixtures',
      'missing.ts',
    );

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

    const doc = await assertRouterWithHeyApi({ router });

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
