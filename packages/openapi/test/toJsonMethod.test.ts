import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  ToJsonMethodCycleDirectResponses,
  ToJsonMethodCycleResponses,
  ToJsonMethodCycleUnionResponses,
  ToJsonMethodHolderOutputResponses,
  ToJsonMethodMoneyResponses,
  ToJsonMethodPlainResponses,
  ToJsonMethodUrlResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const edgeCaseRouterPath = path.resolve(
  __dirname,
  'routers',
  'edgeCaseRouter.router.ts',
);

describe('generateOpenAPIDocument types with toJSON()', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(edgeCaseRouterPath, {
      exportName: 'EdgeCaseRouter',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('describes a URL as the string its toJSON() returns', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.url' }),
    ).toEqual({ type: 'string' });
  });

  it('describes a class property as what its toJSON() returns', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.money' }),
    ).toEqual({
      type: 'object',
      properties: { price: { type: 'string' } },
      required: ['price'],
      additionalProperties: false,
    });
  });

  it('accepts any object from a toJSON() that returns another toJSON() type', async () => {
    const doc = await getDoc();
    // `JSON.stringify` sends the fields of the `Pong` that `Ping.toJSON()`
    // returns, without calling `Pong.toJSON()`
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.cycle' }),
    ).toEqual({
      type: 'object',
      properties: { ping: { type: 'object' } },
      required: ['ping'],
      additionalProperties: false,
    });
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.cycleDirect' }),
    ).toEqual({ type: 'object' });
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.cycleUnion' }),
    ).toEqual({ type: ['number', 'object'] });
  });

  it('allows null array items that toJSON() adds only in the output', async () => {
    const doc = await getDoc();
    const value = (nullable: boolean) => ({
      type: 'object',
      properties: {
        value: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: { type: nullable ? ['string', 'null'] : 'string' },
            },
          },
          required: ['items'],
          additionalProperties: false,
        },
      },
      required: ['value'],
      additionalProperties: false,
    });
    expect(
      requireSchemaObject(
        requireInputSchema(doc, 'toJsonMethod.holderInput', 'post'),
        doc,
        'holder input',
      ),
    ).toEqual(value(false));
    expect(
      requireSchemaObject(
        requireEnvelopeDataSchema({
          doc,
          procPath: 'toJsonMethod.holderOutput',
        }),
        doc,
        'holder output',
      ),
    ).toEqual(value(true));
  });

  it('keeps an object without toJSON() unchanged', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.plain' }),
    ).toEqual({
      type: 'object',
      properties: { cents: { type: 'number' } },
      required: ['cents'],
      additionalProperties: false,
    });
  });
});

describe('hey-api client for types with toJSON()', () => {
  it('types the output as what toJSON() returns', () => {
    expectTypeOf<
      ToJsonMethodUrlResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      ToJsonMethodMoneyResponses[200]['result']['data']
    >().toEqualTypeOf<{ price: string }>();
    expectTypeOf<
      ToJsonMethodPlainResponses[200]['result']['data']
    >().toEqualTypeOf<{ cents: number }>();
    expectTypeOf<
      ToJsonMethodCycleResponses[200]['result']['data']
    >().toEqualTypeOf<{ ping: { [key: string]: unknown } }>();
    expectTypeOf<
      ToJsonMethodCycleDirectResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: unknown }>();
    expectTypeOf<
      ToJsonMethodCycleUnionResponses[200]['result']['data']
    >().toEqualTypeOf<number | { [key: string]: unknown }>();
    expectTypeOf<
      ToJsonMethodHolderOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ value: { items: Array<string | null> } }>();
  });

  it('round-trips the serialised values through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.toJsonMethod.url()).data?.result.data).toBe(
      'https://trpc.io/docs',
    );
    expect((await sdk.toJsonMethod.money()).data?.result.data).toEqual({
      price: '19.99',
    });
    expect((await sdk.toJsonMethod.plain()).data?.result.data).toEqual({
      cents: 1999,
    });
    expect((await sdk.toJsonMethod.cycle()).data?.result.data).toEqual({
      ping: {},
    });
    expect((await sdk.toJsonMethod.cycleDirect()).data?.result.data).toEqual(
      {},
    );
    expect((await sdk.toJsonMethod.cycleUnion()).data?.result.data).toEqual({});
    expect((await sdk.toJsonMethod.holderOutput()).data?.result.data).toEqual({
      value: { items: ['a', null] },
    });
  });
});
