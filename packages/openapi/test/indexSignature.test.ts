import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  IndexSignatureByIdResponses,
  IndexSignatureByKeyResponses,
  IndexSignatureByPrefixResponses,
  IndexSignatureNestedRecordInputData,
  IndexSignatureNumberOrPrefixedResponses,
  IndexSignatureTopLevelRecordInputData,
  IndexSignatureWithNameResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { client as treeClient } from './routers/recursiveIndexSignatureRouter-heyapi/client.gen';
import { Sdk as TreeSdk } from './routers/recursiveIndexSignatureRouter-heyapi/sdk.gen';
import type {
  NumericTree,
  StringTree,
} from './routers/recursiveIndexSignatureRouter-heyapi/types.gen';
import { RecursiveIndexSignatureRouter } from './routers/recursiveIndexSignatureRouter.router';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireProperty,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');

describe('generateOpenAPIDocument index signatures', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(
      path.resolve(routersDir, 'edgeCaseRouter.router.ts'),
      {
        exportName: 'EdgeCaseRouter',
        title: 'Index Signature API',
        version: '1.0.0',
      },
    ),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('keeps the value type of a number index signature', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byId' }),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps the value type of a template literal index signature', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byPrefix' }),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'number' },
    });
  });

  it('allows number keys beside named properties', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.withName' }),
    ).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: { type: 'boolean' },
    });
  });

  it('accepts the value type of every non-string index signature', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.numberOrPrefixed',
      }),
    ).toEqual({
      type: 'object',
      additionalProperties: {
        anyOf: [{ type: 'string' }, { type: 'number' }],
      },
    });
  });

  it('keeps a string index signature unchanged', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byKey' }),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps the value type of a nested z.record input', async () => {
    const doc = await getDoc();
    const input = requireSchemaObject(
      requireInputSchema(doc, 'indexSignature.nestedRecordInput', 'post'),
      doc,
      'nestedRecordInput input',
    );
    expect(requireProperty(input, 'scores')).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps the value type of a top-level z.record input', async () => {
    const doc = await getDoc();
    expect(
      requireSchemaObject(
        requireInputSchema(doc, 'indexSignature.topLevelRecordInput', 'post'),
        doc,
        'topLevelRecordInput input',
      ),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });
});

describe('hey-api client for index signatures', () => {
  it('types index signature values', () => {
    expectTypeOf<
      IndexSignatureByIdResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string }>();
    expectTypeOf<
      IndexSignatureByPrefixResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number }>();
    // hey-api widens the index signature to every value type, `name`'s too.
    expectTypeOf<
      IndexSignatureWithNameResponses[200]['result']['data']
    >().toEqualTypeOf<{ name: string; [key: string]: boolean | string }>();
    expectTypeOf<
      IndexSignatureNumberOrPrefixedResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string | number }>();
    expectTypeOf<
      IndexSignatureByKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string }>();
    expectTypeOf<IndexSignatureNestedRecordInputData['body']>().toEqualTypeOf<{
      scores: { [key: string]: string };
    }>();
    expectTypeOf<
      IndexSignatureTopLevelRecordInputData['body']
    >().toEqualTypeOf<{
      [key: string]: string;
    }>();
  });

  it('round-trips index signature values through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.indexSignature.byId()).data?.result.data).toEqual({
      1: 'one',
    });
    expect((await sdk.indexSignature.byPrefix()).data?.result.data).toEqual({
      user_1: 1,
    });
    expect((await sdk.indexSignature.withName()).data?.result.data).toEqual({
      name: 'a',
      1: true,
    });
    expect(
      (await sdk.indexSignature.numberOrPrefixed()).data?.result.data,
    ).toEqual({ 1: 'one', user_a: 1 });
    expect((await sdk.indexSignature.byKey()).data?.result.data).toEqual({
      a: 'b',
    });
    expect(
      (
        await sdk.indexSignature.nestedRecordInput({
          body: { scores: { 1: 'a' } },
        })
      ).data?.result.data,
    ).toEqual({ 1: 'a' });
    expect(
      (await sdk.indexSignature.topLevelRecordInput({ body: { 2: 'b' } })).data
        ?.result.data,
    ).toEqual({ 2: 'b' });
  });
});

// Its own document: on main these overflowed the stack, and a shared document
// would fail every other test with the same RangeError.
describe('generateOpenAPIDocument recursive index signatures', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(
      path.resolve(routersDir, 'recursiveIndexSignatureRouter.router.ts'),
      {
        exportName: 'RecursiveIndexSignatureRouter',
        title: 'Recursive Index Signature API',
        version: '1.0.0',
      },
    ),
  );

  it('refers back to a recursive number index signature value', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'numericTree' })).toEqual(
      { $ref: '#/components/schemas/NumericTree' },
    );
    expect(doc.components?.schemas?.['NumericTree']).toEqual({
      type: 'object',
      additionalProperties: { $ref: '#/components/schemas/NumericTree' },
    });
  });

  it('refers back to a recursive string index signature value', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'stringTree' })).toEqual({
      $ref: '#/components/schemas/StringTree',
    });
    expect(doc.components?.schemas?.['StringTree']).toEqual({
      type: 'object',
      additionalProperties: { $ref: '#/components/schemas/StringTree' },
    });
  });

  it('types and round-trips recursive index signature values', async () => {
    expectTypeOf<NumericTree>().toEqualTypeOf<{
      [key: string]: NumericTree;
    }>();
    expectTypeOf<StringTree>().toEqualTypeOf<{ [key: string]: StringTree }>();

    await using _server = await heyApiServerResource({
      router: RecursiveIndexSignatureRouter,
      client: treeClient,
    });
    const sdk = new TreeSdk({ client: treeClient });

    expect((await sdk.numericTree()).data?.result.data).toEqual({ 1: {} });
    expect((await sdk.stringTree()).data?.result.data).toEqual({ a: {} });
  });
});
