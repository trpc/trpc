import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  OptionalTuplePairWithExplicitUndefinedResponses,
  OptionalTupleStrictTripleResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { requireEnvelopeDataSchema } from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const optionalTupleRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);

describe('generateOpenAPIDocument optional tuple elements', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(optionalTupleRouterPath, {
      exportName: 'EdgeCaseRouter',
      title: 'Optional Tuple API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('only requires the elements before the first optional one', async () => {
    const doc = await getDoc();
    // `[string, number?]` may serialise as a 1-element array; a minItems
    // equal to the full length makes consumers reject that payload.
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'optionalTuple.pairWithOptionalMeta',
      }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string' }, { type: ['number', 'null'] }],
      items: false,
      minItems: 1,
      maxItems: 2,
    });
  });

  it('does not mistake an explicit undefined member for an optional one', async () => {
    const doc = await getDoc();
    // Every element of `[string | undefined, number]` is required; only the
    // `?` marker makes an element optional, not a `T | undefined` type.
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'optionalTuple.pairWithExplicitUndefined',
      }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: ['string', 'null'] }, { type: 'number' }],
      items: false,
      minItems: 2,
      maxItems: 2,
    });
  });

  it('keeps tuples without optional elements fully required', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'optionalTuple.strictTriple',
      }),
    ).toEqual({
      type: 'array',
      prefixItems: [
        { type: 'string' },
        { type: 'number' },
        { type: 'boolean' },
      ],
      items: false,
      minItems: 3,
      maxItems: 3,
    });
  });
});

describe('hey-api client for optional tuple elements', () => {
  it('types a tuple without optional elements as a fixed tuple', () => {
    expectTypeOf<
      OptionalTupleStrictTripleResponses[200]['result']['data']
    >().toEqualTypeOf<[string, number, boolean]>();
    expectTypeOf<
      OptionalTuplePairWithExplicitUndefinedResponses[200]['result']['data']
    >().toEqualTypeOf<[string | null, number]>();
  });

  it('round-trips short and full tuples through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.optionalTuple.pairWithOptionalMeta()).data?.result.data,
    ).toEqual(['hello']);
    expect(
      (await sdk.optionalTuple.pairWithExplicitUndefined()).data?.result.data,
    ).toEqual(['hello', 42]);
    expect((await sdk.optionalTuple.strictTriple()).data?.result.data).toEqual([
      'hello',
      42,
      true,
    ]);
  });
});
