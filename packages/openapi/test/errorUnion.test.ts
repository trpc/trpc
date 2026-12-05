import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import type { Document, SchemaObject } from '../src/types';
import { DataFirst, ErrorFirst } from './errorUnionFixtures';
import { memoize } from './memoize';
import {
  getResponseComponent,
  isRef,
  requireOperation,
  requireOutputData,
  requireResponseComponentSchema,
  requireSchemaObject,
} from './types';

const routerPath = path.resolve(__dirname, 'errorUnionFixtures.ts');

const getErrorFirstDoc = memoize(() =>
  generateOpenAPIDocument(routerPath, { exportName: 'ErrorFirst' }),
);
const getDataFirstDoc = memoize(() =>
  generateOpenAPIDocument(routerPath, { exportName: 'DataFirst' }),
);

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

function expectPolicies(doc: Document, label: string) {
  const data = requireSchemaObject(
    requireOutputData({ doc, procPath: 'queryShared' }),
    doc,
    'data response',
  );
  expect(
    requireSchemaObject(data.properties?.['value'], doc).anyOf,
    `${label}: data response union`,
  ).toBeDefined();

  const error = getErrorShape(doc, 'withError', 'post');
  const variants = (error.oneOf ?? [error]).map((variant) =>
    requireSchemaObject(variant, doc),
  );
  const withShared = variants.find((variant) => {
    const dataSchema = variant.properties?.['data'];
    if (!dataSchema) {
      return false;
    }
    return (
      requireSchemaObject(dataSchema, doc).properties?.['shared'] !== undefined
    );
  });
  expect(withShared, `${label}: error variant with shared`).toBeDefined();
  const errorData = requireSchemaObject(
    withShared?.properties?.['data'],
    doc,
    'error data',
  );
  const shared = requireSchemaObject(
    errorData.properties?.['shared'],
    doc,
    'shared error schema',
  );
  const errorValue = requireSchemaObject(
    shared.properties?.['value'],
    doc,
    'shared error union',
  );
  expect(errorValue.oneOf, `${label}: error union`).toBeDefined();
  expect(errorValue.anyOf, `${label}: error union`).toBeUndefined();
}

describe('error and data unions keep their own overlap policy', () => {
  it('loads both fixture routers', () => {
    expect([ErrorFirst, DataFirst]).toHaveLength(2);
  });

  it('keeps data anyOf when the error shape converts first', async () => {
    expectPolicies(await getErrorFirstDoc(), 'error-first');
  });

  it('keeps data anyOf when the query converts first', async () => {
    expectPolicies(await getDataFirstDoc(), 'data-first');
  });
});
