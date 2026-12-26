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

  it('finishes when many recursive objects link to each other', () => {
    // Taking every path through them separately would never finish
    const nodes: z.ZodObject[] = Array.from({ length: 25 }, (_, id) =>
      z.object({
        id: z.string().describe(`ID ${id}`),
        get links() {
          return z.object(
            Object.fromEntries(nodes.map((node, i) => [`node${i}`, node])),
          );
        },
      }),
    );

    const properties = extractZodDescriptions(nodes[0])?.properties;
    expect(properties?.get('id')).toBe('ID 0');
    expect(properties?.get('links.node1.id')).toBe('ID 1');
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
