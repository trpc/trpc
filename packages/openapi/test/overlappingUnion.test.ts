import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  OverlappingUnionBareBigintOrNumberResponses,
  OverlappingUnionBigintOrNumberResponses,
  OverlappingUnionDeletedAtResponses,
  OverlappingUnionLiteralOrNumberResponses,
  OverlappingUnionSizeResponses,
  OverlappingUnionUpdatedAtResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { requireEnvelopeDataSchema } from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const overlappingUnionRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);

describe('generateOpenAPIDocument overlapping union members', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(overlappingUnionRouterPath, {
      exportName: 'EdgeCaseRouter',
      title: 'Overlapping Union API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('documents Date | string as a string', async () => {
    const doc = await getDoc();
    // Every string matches both `string` and `date-time`, and `oneOf` rejects
    // a value that matches more than one member.
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'overlappingUnion.updatedAt',
      }),
    ).toEqual({
      type: 'string',
    });
  });

  it('documents Date | string | null as a nullable string', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'overlappingUnion.deletedAt',
      }),
    ).toEqual({
      type: ['string', 'null'],
    });
  });

  it('documents string literals widened with string & {} as a string', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'overlappingUnion.size' }),
    ).toEqual({
      type: 'string',
    });
  });

  it('keeps members of different types in oneOf', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'overlappingUnion.literalOrNumber',
      }),
    ).toEqual({
      oneOf: [{ type: 'number' }, { type: 'string', const: 'auto' }],
    });
  });

  it('treats integer and number as overlapping', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'overlappingUnion.bigintOrNumber',
      }),
    ).toEqual({
      anyOf: [
        {
          type: 'object',
          properties: { value: { type: 'integer', format: 'bigint' } },
          required: ['value'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { value: { type: 'number' } },
          required: ['value'],
          additionalProperties: false,
        },
      ],
    });
  });

  it('treats bare integer and number unions as overlapping', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'overlappingUnion.bareBigintOrNumber',
      }),
    ).toEqual({
      anyOf: [{ type: 'number' }, { type: 'integer', format: 'bigint' }],
    });
  });
});

describe('hey-api client for overlapping union members', () => {
  it('types overlapping string members as a plain string', () => {
    expectTypeOf<
      OverlappingUnionUpdatedAtResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      OverlappingUnionDeletedAtResponses[200]['result']['data']
    >().toEqualTypeOf<string | null>();
    expectTypeOf<
      OverlappingUnionSizeResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      OverlappingUnionLiteralOrNumberResponses[200]['result']['data']
    >().toEqualTypeOf<number | 'auto'>();
    expectTypeOf<
      OverlappingUnionBigintOrNumberResponses[200]['result']['data']
    >().toEqualTypeOf<{ value: bigint } | { value: number }>();
    expectTypeOf<
      OverlappingUnionBareBigintOrNumberResponses[200]['result']['data']
    >().toEqualTypeOf<bigint | number>();
  });

  it('round-trips each union through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    const updatedAt = (await sdk.overlappingUnion.updatedAt()).data?.result
      .data;
    expect(updatedAt).toBeTypeOf('string');
    expect(Number.isNaN(Date.parse(updatedAt!))).toBe(false);
    expect(
      (await sdk.overlappingUnion.deletedAt()).data?.result.data,
    ).toBeNull();
    expect((await sdk.overlappingUnion.size()).data?.result.data).toBe('small');
    expect(
      (await sdk.overlappingUnion.literalOrNumber()).data?.result.data,
    ).toBe('auto');
    expect(
      (await sdk.overlappingUnion.bigintOrNumber()).data?.result.data,
    ).toEqual({ value: 1 });
    expect(
      (await sdk.overlappingUnion.bareBigintOrNumber()).data?.result.data,
    ).toBe(1);
  });
});
