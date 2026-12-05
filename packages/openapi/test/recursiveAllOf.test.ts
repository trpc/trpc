import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { requireProperty, requireSchema } from './types';

const routerPath = path.resolve(
  __dirname,
  '__fixtures__',
  'recursiveAllOfRouter.router.ts',
);

describe('recursive allOf', () => {
  it('normalizes a self-referential allOf without recursing forever', async () => {
    const doc = await generateOpenAPIDocument(routerPath, {
      exportName: 'RecursiveAllOfRouter',
      title: 'Recursive allOf API',
      version: '1.0.0',
    });
    expect(requireSchema(doc, 'Recursive')).toEqual({
      allOf: [
        { $ref: '#/components/schemas/Recursive' },
        { $ref: '#/components/schemas/Fields' },
      ],
    });
    expect(
      requireProperty(requireSchema(doc, 'RecursiveOut'), 'value'),
    ).toEqual({
      oneOf: [{ type: 'string' }, { $ref: '#/components/schemas/Recursive' }],
    });
  });
});
