// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { createHTTPHandler } from '@trpc/server/adapters/standalone';
import { makeAsyncResource } from '@trpc/server/unstable-core-do-not-import/stream/utils/disposable';
import { describe, expect, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { memoize } from './memoize';
import { NonJsonContentTypesRouter } from './nonJsonContentTypesRouter';
import { getRequestBody } from './types';
import { validateOpenApi } from './validateOpenApi';

const getDoc = memoize(() =>
  generateOpenAPIDocument(
    path.resolve(__dirname, 'nonJsonContentTypesRouter.ts'),
    {
      exportName: 'NonJsonContentTypesRouter',
      title: 'Non-JSON Content Types API',
      version: '1.0.0',
    },
  ),
);

async function serverResource() {
  const server = http.createServer(
    createHTTPHandler({ router: NonJsonContentTypesRouter }),
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return makeAsyncResource(
    { baseUrl: `http://localhost:${port}` },
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );
}

describe('generateOpenAPIDocument non-JSON content types', () => {
  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('documents a FormData input as multipart/form-data', async () => {
    const doc = await getDoc();

    expect(getRequestBody(doc, 'formData')).toEqual({
      required: true,
      content: {
        'multipart/form-data': { schema: { type: 'object' } },
      },
    });
  });

  it('documents octetInputParser as application/octet-stream', async () => {
    const doc = await getDoc();

    expect(getRequestBody(doc, 'octet')).toEqual({
      required: true,
      content: {
        'application/octet-stream': {
          schema: { type: 'string', format: 'binary' },
        },
      },
    });
  });

  it('keeps a JSON input as application/json', async () => {
    const doc = await getDoc();

    expect(getRequestBody(doc, 'json')).toEqual({
      required: true,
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
    });
  });

  it('keeps a user type named File as application/json', async () => {
    const doc = await getDoc();

    expect(
      Object.keys(getRequestBody(doc, 'userFile')?.content ?? {}),
    ).toEqual([
      'application/json',
    ]);
  });

  it('accepts the documented content types over HTTP', async () => {
    await using server = await serverResource();

    const form = new FormData();
    form.append('name', 'Bilbo');
    const formResponse = await fetch(`${server.baseUrl}/formData`, {
      method: 'POST',
      body: form,
    });
    expect(formResponse.status).toBe(200);
    expect(await formResponse.json()).toEqual({
      result: { data: { keys: ['name'] } },
    });

    const octetResponse = await fetch(`${server.baseUrl}/octet`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Blob(['hello']),
    });
    expect(octetResponse.status).toBe(200);
    expect(await octetResponse.json()).toEqual({
      result: { data: { size: 5 } },
    });
  });
});
