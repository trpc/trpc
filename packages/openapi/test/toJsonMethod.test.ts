import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  ToJsonMethodBoxedDateResponses,
  ToJsonMethodBrandedResponses,
  ToJsonMethodCycleDirectResponses,
  ToJsonMethodCycleResponses,
  ToJsonMethodCycleUnionResponses,
  ToJsonMethodHolderInputData,
  ToJsonMethodHolderOutputResponses,
  ToJsonMethodMaybeArrayResponses,
  ToJsonMethodMaybePropertyResponses,
  ToJsonMethodMoneyResponses,
  ToJsonMethodOmittedPropertyResponses,
  ToJsonMethodPlainResponses,
  ToJsonMethodSelfReturningResponses,
  ToJsonMethodUrlInputData,
  ToJsonMethodUrlResponses,
  ToJsonMethodWithDateResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireOutputData,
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

  it('derives optionality and nullable array items from a toJSON() that can return undefined', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'toJsonMethod.maybeProperty',
      }),
    ).toEqual({
      type: 'object',
      properties: {
        label: { type: 'string' },
        value: { type: 'string' },
      },
      required: ['label'],
      additionalProperties: false,
    });
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.maybeArray' }),
    ).toEqual({
      type: 'array',
      items: { type: ['string', 'null'] },
    });
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'toJsonMethod.omittedProperty',
      }),
    ).toEqual({
      type: 'object',
      properties: {
        label: { type: 'string' },
        hidden: {},
      },
      required: ['label'],
      additionalProperties: false,
    });
  });

  it('applies toJSON() to a branded class intersection instead of emitting allOf', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.branded' }),
    ).toEqual({ type: 'string' });
  });

  it('applies toJSON() to input schemas as well as outputs', async () => {
    const doc = await getDoc();
    expect(
      requireSchemaObject(
        requireInputSchema(doc, 'toJsonMethod.urlInput', 'post'),
        doc,
        'url input',
      ),
    ).toEqual({
      type: 'object',
      properties: { u: { type: 'string' } },
      required: ['u'],
      additionalProperties: false,
    });
  });

  it('describes fields for toJSON(): this, nested Date as date-time, and Box<Date> as object', async () => {
    const doc = await getDoc();
    expect(
      requireOutputData({ doc, procPath: 'toJsonMethod.selfReturning' }),
    ).toEqual({
      type: 'object',
      properties: { count: { type: 'number' } },
      required: ['count'],
      additionalProperties: false,
    });
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.withDate' }),
    ).toEqual({
      type: 'object',
      properties: { at: { type: 'string', format: 'date-time' } },
      required: ['at'],
      additionalProperties: false,
    });
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'toJsonMethod.boxedDate' }),
    ).toEqual({ type: 'object' });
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
    expectTypeOf<ToJsonMethodHolderInputData['body']>().toEqualTypeOf<{
      value: { items: Array<string> };
    }>();
    expectTypeOf<
      ToJsonMethodHolderOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ value: { items: Array<string | null> } }>();
    expectTypeOf<
      ToJsonMethodMaybePropertyResponses[200]['result']['data']
    >().toEqualTypeOf<{ label: string; value?: string }>();
    expectTypeOf<
      ToJsonMethodMaybeArrayResponses[200]['result']['data']
    >().toEqualTypeOf<Array<string | null>>();
    expectTypeOf<
      ToJsonMethodOmittedPropertyResponses[200]['result']['data']
    >().toEqualTypeOf<{ label: string; hidden?: unknown }>();
    expectTypeOf<
      ToJsonMethodBrandedResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<ToJsonMethodUrlInputData['body']>().toEqualTypeOf<{
      u: string;
    }>();
    expectTypeOf<
      ToJsonMethodSelfReturningResponses[200]['result']['data']
    >().toEqualTypeOf<{ count: number }>();
    expectTypeOf<
      ToJsonMethodWithDateResponses[200]['result']['data']
    >().toEqualTypeOf<{ at: Date }>();
    expectTypeOf<
      ToJsonMethodBoxedDateResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: unknown }>();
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
    expect(
      (
        await sdk.toJsonMethod.holderInput({
          body: { value: { items: ['a'] } },
        })
      ).data?.result.data,
    ).toBe('ok');
    expect((await sdk.toJsonMethod.holderOutput()).data?.result.data).toEqual({
      value: { items: ['a', null] },
    });
    expect(
      (await sdk.toJsonMethod.maybeProperty()).data?.result.data,
    ).toStrictEqual({
      label: 'a',
    });
    expect((await sdk.toJsonMethod.maybeArray()).data?.result.data).toEqual([
      'a',
      null,
    ]);
    expect(
      (await sdk.toJsonMethod.omittedProperty()).data?.result.data,
    ).toStrictEqual({
      label: 'a',
    });
    expect((await sdk.toJsonMethod.branded()).data?.result.data).toBe('19.99');
    expect(
      (
        await sdk.toJsonMethod.urlInput({
          body: { u: 'https://trpc.io/docs' },
        })
      ).data?.result.data,
    ).toBe('https://trpc.io/docs');
    expect((await sdk.toJsonMethod.selfReturning()).data?.result.data).toEqual({
      count: 3,
    });
    expect((await sdk.toJsonMethod.withDate()).data?.result.data).toEqual({
      at: '2025-06-15T10:00:00.000Z',
    });
    expect((await sdk.toJsonMethod.boxedDate()).data?.result.data).toEqual({});
  });
});
