import { initTRPC } from '@trpc/server';
import { awsLambdaRequestHandler } from '@trpc/server/adapters/aws-lambda';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';
import { octetInputParser } from '@trpc/server/http';
import {
  mockAPIGatewayContext,
  mockAPIGatewayProxyEventV2,
} from '../adapters/awsLambda.test.utils';

const t = initTRPC.create();
const router = t.router({
  upload: t.procedure.input(octetInputParser).mutation(async (opts) => {
    const bytes = await new Response(opts.input).arrayBuffer();
    return { size: bytes.byteLength };
  }),
});

// A runtime gives a request without a body a `null` body, so an empty file
// reached `octetInputParser` as `null`
test('fetch adapter: an empty octet-stream body is an empty stream', async () => {
  const res = await fetchRequestHandler({
    router,
    endpoint: '/trpc',
    req: new Request('http://localhost/trpc/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
    }),
  });

  expect(await res.json()).toEqual({ result: { data: { size: 0 } } });
  expect(res.status).toBe(200);
});

test('aws-lambda adapter: an empty octet-stream body is an empty stream', async () => {
  const handler = awsLambdaRequestHandler({ router });

  const result = await handler(
    mockAPIGatewayProxyEventV2({
      body: '',
      headers: { 'content-type': 'application/octet-stream' },
      method: 'POST',
      path: 'upload',
      queryStringParameters: {},
      routeKey: '$default',
    }),
    mockAPIGatewayContext(),
  );

  expect(JSON.parse(result.body ?? '')).toEqual({
    result: { data: { size: 0 } },
  });
  expect(result.statusCode).toBe(200);
});
