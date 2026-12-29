import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  AnyTRPCProcedure,
  AnyTRPCRouter,
  AnyTRPCSubscriptionProcedure,
  TRPCRouterRecord,
} from '@trpc/server';
import { createHTTPHandler } from '@trpc/server/adapters/standalone';
import { makeAsyncResource } from '@trpc/server/unstable-core-do-not-import/stream/utils/disposable';
import {
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  type Node,
} from 'typescript/ast';
import { expect } from 'vitest';
import { generateOpenAPIDocument } from '../../src/generate';
import {
  configureTRPCHeyApiClient,
  createTRPCHeyApiTypeResolvers,
  type TRPCHeyApiClientOptions,
} from '../../src/heyapi';
import { generateHeyApiOutput } from './heyApiCodegen';
import { ROUTER_EXPORT, writeRouterModule } from './routerModule';
import { locateCallSite } from './typescript';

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

export interface HeyApiSseEvent {
  data: unknown;
  event?: string;
  id?: string;
}

export type HeyApiSseMethod = (options?: {
  query?: { input?: unknown };
  signal?: AbortSignal;
  onSseEvent?: (event: HeyApiSseEvent) => void;
  onSseError?: (error: unknown) => void;
  sseMaxRetryAttempts?: number;
  sseDefaultRetryDelay?: number;
}) => Promise<{ stream: AsyncGenerator<unknown> }>;

type HeyApiSdk<TRecord> = {
  [TKey in keyof TRecord]: TRecord[TKey] extends AnyTRPCSubscriptionProcedure
    ? HeyApiSseMethod
    : TRecord[TKey] extends AnyTRPCProcedure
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

function findRouterArgument(argument: Node | undefined): Node {
  if (argument && isObjectLiteralExpression(argument)) {
    for (const property of argument.properties) {
      if (
        (isPropertyAssignment(property) ||
          isShorthandPropertyAssignment(property)) &&
        isIdentifier(property.name) &&
        property.name.text === 'router'
      ) {
        return isPropertyAssignment(property)
          ? property.initializer
          : property.name;
      }
    }
  }
  throw new Error('createHeyApiClient() needs an object literal with `router`');
}

export async function createHeyApiClient<TRouter extends AnyTRPCRouter>(opts: {
  router: TRouter;
  transformer?: TRPCHeyApiClientOptions['transformer'];
  configure?: boolean;
  fetch?: typeof fetch;
}): Promise<HeyApiClient<TRouter> & AsyncDisposable> {
  const { program, call } = locateCallSite('createHeyApiClient');
  const routerPath = await writeRouterModule(
    program,
    findRouterArgument(call.arguments[0]),
  );
  const doc = await generateOpenAPIDocument(routerPath, {
    exportName: ROUTER_EXPORT,
  });
  await expect(doc).toBeValidOpenApiDoc();

  const outputDir = await generateHeyApiOutput({
    cacheRoot,
    doc,
    plugins: [
      {
        name: '@hey-api/typescript',
        '~resolvers': createTRPCHeyApiTypeResolvers(),
      },
      { name: '@hey-api/sdk', operations: { strategy: 'single' } },
    ],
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
      fetch: opts.fetch,
    });
  }

  return makeAsyncResource(
    { sdk: new Sdk({ client }) },
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );
}
