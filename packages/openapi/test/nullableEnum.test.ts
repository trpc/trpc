import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/nullableEnumRouter-heyapi/client.gen';
import { Sdk } from './routers/nullableEnumRouter-heyapi/sdk.gen';
import type {
  FilterData,
  PriorityResponses,
  RequiredStatusResponses,
  StatusResponses,
} from './routers/nullableEnumRouter-heyapi/types.gen';
import { NullableEnumRouter } from './routers/nullableEnumRouter.router';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireProperty,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const nullableEnumRouterPath = path.resolve(
  routersDir,
  'nullableEnumRouter.router.ts',
);

describe('generateOpenAPIDocument nullable literal unions', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(nullableEnumRouterPath, {
      exportName: 'NullableEnumRouter',
      title: 'Nullable Enum API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const spec = JSON.stringify(doc, null, 2);
    const problems = await validateOpenApi(spec);

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('lists null in the enum of a nullable string literal union', async () => {
    const doc = await getDoc();
    // `enum` alone decides which values are valid, so without `null` in it
    // validators reject a null result and generated clients drop `| null`.
    expect(requireEnvelopeDataSchema({ doc, procPath: 'status' })).toEqual({
      type: ['string', 'null'],
      enum: ['active', 'archived', null],
    });
  });

  it('lists null in the enum of a nullable number literal union', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'priority' })).toEqual({
      type: ['number', 'null'],
      enum: [1, 2, 3, null],
    });
  });

  it('lists null in the enum of a nullable enum input', async () => {
    const doc = await getDoc();
    const input = requireSchemaObject(
      requireInputSchema(doc, 'filter'),
      doc,
      'filter input',
    );
    expect(requireProperty(input, 'status')).toEqual({
      type: ['string', 'null'],
      enum: ['active', 'archived', null],
    });
  });

  it('keeps a non-nullable literal union unchanged', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'requiredStatus' }),
    ).toEqual({
      type: 'string',
      enum: ['active', 'archived'],
    });
  });
});

describe('hey-api client for nullable literal unions', () => {
  it('types a nullable literal union output as the literals or null', () => {
    expectTypeOf<StatusResponses[200]['result']['data']>().toEqualTypeOf<
      'active' | 'archived' | null
    >();
    expectTypeOf<PriorityResponses[200]['result']['data']>().toEqualTypeOf<
      1 | 2 | 3 | null
    >();
    expectTypeOf<
      RequiredStatusResponses[200]['result']['data']
    >().toEqualTypeOf<'active' | 'archived'>();
  });

  it('types a nullable enum input as the literals or null', () => {
    expectTypeOf<FilterData['query']['input']['status']>().toEqualTypeOf<
      'active' | 'archived' | null
    >();
  });

  it('round-trips null and literal values through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: NullableEnumRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.status()).data?.result.data).toBeNull();
    expect((await sdk.priority()).data?.result.data).toBeNull();
    expect((await sdk.requiredStatus()).data?.result.data).toBe('active');
    expect(
      (await sdk.filter({ query: { input: { status: null } } })).data?.result
        .data,
    ).toBeNull();
    expect(
      (await sdk.filter({ query: { input: { status: 'archived' } } })).data
        ?.result.data,
    ).toBe('archived');
  });
});
