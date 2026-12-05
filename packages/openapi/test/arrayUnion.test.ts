import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { requireInputSchema, requireOutputData } from './types';

const routerPath = path.resolve(
  __dirname,
  '__fixtures__',
  'arrayUnionRouter.router.ts',
);

describe('array union overlap', () => {
  it('uses anyOf for two array branches', async () => {
    const doc = await generateOpenAPIDocument(routerPath, {
      exportName: 'ArrayUnionRouter',
      title: 'Array union API',
      version: '1.0.0',
    });
    const anyOf = [
      {
        type: 'array',
        items: {
          type: 'object',
          properties: { x: { type: 'string' } },
          required: ['x'],
          additionalProperties: false,
        },
      },
      {
        type: 'array',
        items: {
          type: 'object',
          properties: { y: { type: 'number' } },
          required: ['y'],
          additionalProperties: false,
        },
      },
    ];
    expect(requireOutputData({ doc, procPath: 'arrayOutput' })).toEqual({
      anyOf,
    });
    expect(requireInputSchema(doc, 'arrayInput', 'post')).toEqual({ anyOf });
  });
});
