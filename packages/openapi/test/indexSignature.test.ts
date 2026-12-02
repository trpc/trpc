import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { memoize } from './memoize';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireProperty,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const indexSignatureRouterPath = path.resolve(
  __dirname,
  'routers',
  'indexSignatureRouter.ts',
);

describe('generateOpenAPIDocument index signatures', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(indexSignatureRouterPath, {
      exportName: 'IndexSignatureRouter',
      title: 'Index Signature API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const spec = JSON.stringify(doc, null, 2);
    const problems = await validateOpenApi(spec);

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('keeps the value type of a number index signature', async () => {
    const doc = await getDoc();
    // JSON object keys are strings, so `{ "1": "one" }` is how a
    // `Record<number, string>` goes over the wire.
    expect(requireEnvelopeDataSchema({ doc, procPath: 'byId' })).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps the value type of a template literal index signature', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'byPrefix' })).toEqual({
      type: 'object',
      additionalProperties: { type: 'number' },
    });
  });

  it('allows number keys beside named properties', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'withName' })).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: { type: 'boolean' },
    });
  });

  it('keeps the value type of a z.record with number keys', async () => {
    const doc = await getDoc();
    const input = requireSchemaObject(
      requireInputSchema(doc, 'scores'),
      doc,
      'scores input',
    );
    expect(requireProperty(input, 'scores')).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps the value type of a z.record input with number keys', async () => {
    const doc = await getDoc();
    expect(
      requireSchemaObject(
        requireInputSchema(doc, 'lookup'),
        doc,
        'lookup input',
      ),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps a string index signature unchanged', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'byKey' })).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });
});
