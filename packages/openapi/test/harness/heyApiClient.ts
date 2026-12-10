import * as fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@hey-api/openapi-ts';
import type {
  AnyTRPCProcedure,
  AnyTRPCRouter,
  TRPCRouterRecord,
} from '@trpc/server';
import { createHTTPHandler } from '@trpc/server/adapters/standalone';
import { makeAsyncResource } from '@trpc/server/unstable-core-do-not-import/stream/utils/disposable';
import { expect } from 'vitest';
import { generateOpenAPIDocumentFromType } from '../../src/generate';
import {
  configureTRPCHeyApiClient,
  createTRPCHeyApiTypeResolvers,
  type TRPCHeyApiClientOptions,
} from '../../src/heyapi';
import {
  getErrorShapeType,
  locateCurrentTest,
  resolveArgumentSymbol,
} from './specSource';
import { validateOpenApi } from './validateOpenApi';

const cacheRoot = path.resolve(import.meta.dirname, '..', '.cache', 'clients');

export interface HeyApiResult {
  data?: { result: { data?: unknown } };
  error?: unknown;
  response: Response;
}

export type HeyApiSdkMethod = (options?: {
  query?: { input?: unknown };
  body?: unknown;
}) => Promise<HeyApiResult>;

type HeyApiSdk<TRecord> = {
  [TKey in keyof TRecord]: TRecord[TKey] extends AnyTRPCProcedure
    ? HeyApiSdkMethod
    : TRecord[TKey] extends TRPCRouterRecord
      ? HeyApiSdk<TRecord[TKey]>
      : never;
};

export interface HeyApiClient<
  TRouter extends AnyTRPCRouter,
> extends AsyncDisposable {
  sdk: HeyApiSdk<TRouter['_def']['record']>;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function createHeyApiClient<TRouter extends AnyTRPCRouter>(opts: {
  router: TRouter;
  transformer?: TRPCHeyApiClientOptions['transformer'];
  configure?: boolean;
}): Promise<HeyApiClient<TRouter> & AsyncDisposable> {
  const test = locateCurrentTest();
  const { checker } = test.program;
  const symbol = resolveArgumentSymbol(test, 'createHeyApiClient', 'router');
  const type = checker.getTypeOfSymbol(symbol);

  const doc = generateOpenAPIDocumentFromType({
    checker,
    type,
    errorShapeType: getErrorShapeType(checker, type, [
      '_def',
      '_config',
      '$types',
      'errorShape',
    ]),
    router: opts.router,
  });

  const problems = await validateOpenApi(JSON.stringify(doc, null, 2));
  expect(problems).toEqual([]);

  const outputDir = path.join(
    cacheRoot,
    path.basename(test.specPath, '.spec.ts'),
    slugify(expect.getState().currentTestName ?? 'client'),
  );
  fs.rmSync(outputDir, { recursive: true, force: true });
  await createClient({
    input: doc as unknown as Record<string, unknown>,
    output: outputDir,
    plugins: [
      {
        name: '@hey-api/typescript',
        '~resolvers': createTRPCHeyApiTypeResolvers(),
      },
      { name: '@hey-api/sdk', operations: { strategy: 'single' } },
    ],
    logs: { level: 'silent' },
  });

  const version = `?t=${Date.now()}`;
  const { client } = (await import(
    pathToFileURL(path.join(outputDir, 'client.gen.ts')).href + version
  )) as { client: Parameters<typeof configureTRPCHeyApiClient>[0] };
  const { Sdk } = (await import(
    pathToFileURL(path.join(outputDir, 'sdk.gen.ts')).href + version
  )) as {
    Sdk: new (opts: {
      client: unknown;
    }) => HeyApiSdk<TRouter['_def']['record']>;
  };

  const router: AnyTRPCRouter = opts.router;
  const server = http.createServer(createHTTPHandler({ router }));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://localhost:${port}`;
  if (opts.configure === false) {
    client.setConfig({ baseUrl });
  } else {
    configureTRPCHeyApiClient(client, {
      baseUrl,
      transformer: opts.transformer,
    });
  }

  return makeAsyncResource(
    { sdk: new Sdk({ client }) },
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );
}
