import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/overlappingUnionRouter-heyapi/client.gen';
import { Sdk } from './routers/overlappingUnionRouter-heyapi/sdk.gen';
import type {
  DeletedAtResponses,
  LiteralOrNumberResponses,
  SizeResponses,
  UpdatedAtResponses,
} from './routers/overlappingUnionRouter-heyapi/types.gen';
import { OverlappingUnionRouter } from './routers/overlappingUnionRouter.router';
import { requireEnvelopeDataSchema } from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const overlappingUnionRouterPath = path.resolve(
  routersDir,
  'overlappingUnionRouter.router.ts',
);

describe('generateOpenAPIDocument overlapping union members', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(overlappingUnionRouterPath, {
      exportName: 'OverlappingUnionRouter',
      title: 'Overlapping Union API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const spec = JSON.stringify(doc, null, 2);
    const problems = await validateOpenApi(spec);

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('documents Date | string as a string', async () => {
    const doc = await getDoc();
    // Every string matches both `string` and `date-time`, and `oneOf` rejects
    // a value that matches more than one member.
    expect(requireEnvelopeDataSchema({ doc, procPath: 'updatedAt' })).toEqual({
      type: 'string',
    });
  });

  it('documents Date | string | null as a nullable string', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'deletedAt' })).toEqual({
      type: ['string', 'null'],
    });
  });

  it('documents string literals widened with string & {} as a string', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'size' })).toEqual({
      type: 'string',
    });
  });

  it('keeps members of different types in oneOf', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'literalOrNumber' }),
    ).toEqual({
      oneOf: [{ type: 'number' }, { type: 'string', const: 'auto' }],
    });
  });
});

describe('hey-api client for overlapping union members', () => {
  it('types overlapping string members as a plain string', () => {
    expectTypeOf<
      UpdatedAtResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<DeletedAtResponses[200]['result']['data']>().toEqualTypeOf<
      string | null
    >();
    expectTypeOf<
      SizeResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      LiteralOrNumberResponses[200]['result']['data']
    >().toEqualTypeOf<number | 'auto'>();
  });

  it('round-trips each union through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: OverlappingUnionRouter,
      client,
    });
    const sdk = new Sdk({ client });

    const updatedAt = (await sdk.updatedAt()).data?.result.data;
    expect(updatedAt).toBeTypeOf('string');
    expect(Number.isNaN(Date.parse(updatedAt!))).toBe(false);
    expect((await sdk.deletedAt()).data?.result.data).toBeNull();
    expect((await sdk.size()).data?.result.data).toBe('small');
    expect((await sdk.literalOrNumber()).data?.result.data).toBe('auto');
  });
});
