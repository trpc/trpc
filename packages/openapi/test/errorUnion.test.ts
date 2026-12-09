import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import type { Document, SchemaObject } from '../src/types';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client as dataFirstClient } from './routers/errorUnionDataFirstRouter-heyapi/client.gen';
import { Sdk as DataFirstSdk } from './routers/errorUnionDataFirstRouter-heyapi/sdk.gen';
import { ErrorUnionDataFirstRouter } from './routers/errorUnionDataFirstRouter.router';
import { client as firstClient } from './routers/errorUnionFirstRouter-heyapi/client.gen';
import { Sdk as FirstSdk } from './routers/errorUnionFirstRouter-heyapi/sdk.gen';
import type {
  QuerySharedResponses,
  ThrowsSharedError,
} from './routers/errorUnionFirstRouter-heyapi/types.gen';
import { ErrorUnionFirstRouter } from './routers/errorUnionFirstRouter.router';
import {
  getResponseComponent,
  getSchemas,
  isRef,
  requireOperation,
  requireOutputData,
  requireResponseComponentSchema,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const firstRouterPath = path.resolve(
  __dirname,
  'routers',
  'errorUnionFirstRouter.router.ts',
);
const dataFirstRouterPath = path.resolve(
  __dirname,
  'routers',
  'errorUnionDataFirstRouter.router.ts',
);

const getFirstDoc = memoize(() =>
  generateOpenAPIDocument(firstRouterPath, {
    exportName: 'ErrorUnionFirstRouter',
    title: 'Error union first',
    version: '1.0.0',
  }),
);
const getDataFirstDoc = memoize(() =>
  generateOpenAPIDocument(dataFirstRouterPath, {
    exportName: 'ErrorUnionDataFirstRouter',
    title: 'Error union data first',
    version: '1.0.0',
  }),
);

const payloadBranch = {
  type: 'object',
  properties: { id: { type: 'string' }, payload: {} },
  required: ['id'],
  additionalProperties: false,
};
const constBranch = {
  type: 'object',
  properties: { id: { type: 'string', const: 'ok' } },
  required: ['id'],
  additionalProperties: false,
};

function getErrorShape(
  doc: Document,
  procPath: string,
  method: 'get' | 'post',
): SchemaObject {
  const response = requireOperation(doc, procPath, method).responses?.[
    'default'
  ];
  if (!response || !isRef(response)) {
    throw new Error(
      `Expected a $ref default response on ${method} ${procPath}`,
    );
  }
  const name = response.$ref.replace('#/components/responses/', '');
  const envelope = requireSchemaObject(
    requireResponseComponentSchema(doc, name),
    doc,
    'error envelope',
  );
  const responseComponent = getResponseComponent(doc, name);
  if (!responseComponent) {
    throw new Error(`No response component "${name}"`);
  }
  return requireSchemaObject(
    envelope.properties?.['error'],
    doc,
    'error shape',
  );
}

function getErrorShared(doc: Document): SchemaObject {
  const error = getErrorShape(doc, 'withError', 'post');
  const variants = (error.oneOf ?? error.anyOf ?? [error]).map((variant) =>
    requireSchemaObject(variant, doc),
  );
  const withShared = variants.find((variant) => {
    const dataSchema = variant.properties?.['data'];
    return (
      dataSchema !== undefined &&
      requireSchemaObject(dataSchema, doc).properties?.['shared'] !== undefined
    );
  });
  if (!withShared) {
    throw new Error('No error variant with a shared property');
  }
  const errorData = requireSchemaObject(
    withShared.properties?.['data'],
    doc,
    'error data',
  );
  return requireSchemaObject(
    errorData.properties?.['shared'],
    doc,
    'shared error schema',
  );
}

function expectSchemas(doc: Document, label: string) {
  expect(
    requireSchemaObject(
      requireOutputData({ doc, procPath: 'queryShared' }),
      doc,
      'query data',
    ),
    `${label}: data response`,
  ).toEqual({
    type: 'object',
    properties: { value: { anyOf: [payloadBranch, constBranch] } },
    required: ['value'],
    additionalProperties: false,
  });

  expect(getErrorShared(doc), `${label}: error shape`).toEqual({
    type: 'object',
    properties: { value: { anyOf: [payloadBranch, constBranch] } },
    required: ['value'],
    additionalProperties: false,
  });
  expect(getSchemas(doc), `${label}: shared component`).not.toHaveProperty(
    'Shared2',
  );
}

function expectQueryType() {
  expectTypeOf<QuerySharedResponses[200]['result']['data']>().toEqualTypeOf<{
    value: { id: string; payload?: unknown } | { id: 'ok' };
  }>();
  expectTypeOf<
    Extract<
      ThrowsSharedError['error'],
      { data: { shared: unknown } }
    >['data']['shared']
  >().toEqualTypeOf<QuerySharedResponses[200]['result']['data']>();
}

describe('error and data unions share one overlap policy', () => {
  it('validates, types and round-trips the error-first router', async () => {
    const doc = await getFirstDoc();
    expect(await validateOpenApi(JSON.stringify(doc, null, 2))).toEqual([]);
    expectSchemas(doc, 'error-first');
    expectQueryType();

    await using _server = await heyApiServerResource({
      router: ErrorUnionFirstRouter,
      client: firstClient,
    });
    const sdk = new FirstSdk({ client: firstClient });
    expect((await sdk.queryShared()).data?.result.data).toEqual({
      value: { id: 'ok' },
    });
    expect((await sdk.withError({ body: {} })).data?.result.data).toEqual({
      ok: true,
    });
    // `{ id: 'ok' }` matches both branches, so the error union must use anyOf.
    const thrown = await sdk.throwsShared({ body: {} });
    expect(thrown.error).toMatchObject({
      error: { data: { shared: { value: { id: 'ok' } } } },
    });
  });

  it('validates, types and round-trips the data-first router', async () => {
    const doc = await getDataFirstDoc();
    expect(await validateOpenApi(JSON.stringify(doc, null, 2))).toEqual([]);
    expectSchemas(doc, 'data-first');
    expectQueryType();

    await using _server = await heyApiServerResource({
      router: ErrorUnionDataFirstRouter,
      client: dataFirstClient,
    });
    const sdk = new DataFirstSdk({ client: dataFirstClient });
    expect((await sdk.queryShared()).data?.result.data).toEqual({
      value: { id: 'ok' },
    });
    expect((await sdk.withError({ body: {} })).data?.result.data).toEqual({
      ok: true,
    });
    // `{ id: 'ok' }` matches both branches, so the error union must use anyOf.
    const thrown = await sdk.throwsShared({ body: {} });
    expect(thrown.error).toMatchObject({
      error: { data: { shared: { value: { id: 'ok' } } } },
    });
  });
});
