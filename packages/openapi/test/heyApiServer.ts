import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AnyTRPCRouter } from '@trpc/server';
import { createHTTPHandler } from '@trpc/server/adapters/standalone';
import { makeAsyncResource } from '@trpc/server/unstable-core-do-not-import/stream/utils/disposable';
import { configureTRPCHeyApiClient } from '../src/heyapi';

export async function heyApiServerResource(opts: {
  router: AnyTRPCRouter;
  client: Parameters<typeof configureTRPCHeyApiClient>[0];
}) {
  const server = http.createServer(createHTTPHandler({ router: opts.router }));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;

  configureTRPCHeyApiClient(opts.client, {
    baseUrl: `http://localhost:${port}`,
  });

  return makeAsyncResource(
    {},
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );
}
