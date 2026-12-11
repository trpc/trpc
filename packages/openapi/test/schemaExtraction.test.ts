import { initTRPC } from '@trpc/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  applyDescriptions,
  collectRuntimeDescriptions,
  extractZodDescriptions,
  type RuntimeDescriptions,
} from '../src/schemaExtraction';
import type { SchemaObject } from '../src/types';

describe('extractZodDescriptions', () => {
  it('returns null when no descriptions exist', () => {
    const schema = z.object({ name: z.string(), age: z.number() });
    expect(extractZodDescriptions(schema)).toBeNull();
  });

  it('returns null for non-Zod values', () => {
    expect(extractZodDescriptions({ parse: () => undefined })).toBeNull();
  });
});

describe('collectRuntimeDescriptions', () => {
  it('records nothing for procedures without Zod schemas', () => {
    const t = initTRPC.create();
    const fakeParser = { parse: (value: unknown) => value };
    const router = t.router({
      test: t.procedure.input(fakeParser).query(() => 'ok'),
    });

    const result = new Map<string, RuntimeDescriptions>();
    collectRuntimeDescriptions(router, '', result);

    expect(result.size).toBe(0);
  });
});

describe('applyDescriptions', () => {
  it('overwrites an existing description with the Zod one', () => {
    const schema: SchemaObject = {
      type: 'object',
      description: 'Existing',
      properties: {},
    };
    applyDescriptions(schema, { self: 'New', properties: new Map() });
    expect(schema.description).toBe('New');
  });
});
