import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type { RestTupleStrictPairResponses } from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { requireEnvelopeDataSchema } from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const restTupleRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);

describe('generateOpenAPIDocument tuple rest elements', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(restTupleRouterPath, {
      exportName: 'EdgeCaseRouter',
      title: 'Rest Tuple API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('turns a trailing rest element into repeated items without a length cap', async () => {
    const doc = await getDoc();
    // `[string, ...number[]]` accepts `['hello']` and `['hello', 1, 2]`;
    // a two-position schema with maxItems 2 rejects both.
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'restTuple.trailingRest' }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string' }],
      items: { type: 'number' },
      minItems: 1,
    });
  });

  it('keeps the optional elements before a rest element optional', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'restTuple.optionalThenRest',
      }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string' }, { type: ['number', 'null'] }],
      items: { type: 'boolean' },
      minItems: 1,
    });
  });

  it('falls back to a permissive schema for a leading rest element', async () => {
    const doc = await getDoc();
    // JSON Schema cannot require the last item to be a number, so accept
    // either element type instead of claiming an exact two-item tuple.
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'restTuple.leadingRest' }),
    ).toEqual({
      type: 'array',
      items: { anyOf: [{ type: 'string' }, { type: 'number' }] },
      minItems: 1,
    });
  });

  it('leaves tuples without rest elements unchanged', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'restTuple.strictPair' }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string' }, { type: 'number' }],
      items: false,
      minItems: 2,
      maxItems: 2,
    });
  });
});

describe('hey-api client for tuple rest elements', () => {
  it('types a tuple without rest elements as a fixed tuple', () => {
    expectTypeOf<
      RestTupleStrictPairResponses[200]['result']['data']
    >().toEqualTypeOf<[string, number]>();
  });

  it('round-trips tuples of any length through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.restTuple.trailingRest()).data?.result.data).toEqual([
      'hello',
      1,
      2,
      3,
    ]);
    expect((await sdk.restTuple.optionalThenRest()).data?.result.data).toEqual([
      'hello',
      1,
      true,
    ]);
    expect((await sdk.restTuple.leadingRest()).data?.result.data).toEqual([
      'a',
      'b',
      1,
    ]);
    expect((await sdk.restTuple.strictPair()).data?.result.data).toEqual([
      'hello',
      1,
    ]);
  });
});
