import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  IndexSignatureByIdResponses,
  IndexSignatureByKeyResponses,
  IndexSignatureByPrefixResponses,
  IndexSignatureByUpperKeyResponses,
  IndexSignatureByVersionResponses,
  IndexSignatureExponentNameResponses,
  IndexSignatureIdsAndNamedRefResponses,
  IndexSignatureIdsThenNameResponses,
  IndexSignatureNamed,
  IndexSignatureNamedRefAndIdsResponses,
  IndexSignatureNamedRefAndUpperKeyResponses,
  IndexSignatureNestedRecordInputData,
  IndexSignatureNumberOrPrefixedResponses,
  IndexSignatureNumberThenStringIndexResponses,
  IndexSignatureNumberThenUnknownRecordResponses,
  IndexSignatureNumberThenUpperKeyResponses,
  IndexSignatureStringThenNumberIndexResponses,
  IndexSignatureStringThenUpperKeyResponses,
  IndexSignatureTopLevelRecordInputData,
  IndexSignatureTwoNumberRecordsResponses,
  IndexSignatureUnknownRecordThenNumberResponses,
  IndexSignatureUpperKeyAndNamedRefResponses,
  IndexSignatureUpperKeyThenNumberResponses,
  IndexSignatureUpperKeyThenStringResponses,
  IndexSignatureUpperThenLowerKeyResponses,
  IndexSignatureWithNameResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { client as treeClient } from './routers/recursiveIndexSignatureRouter-heyapi/client.gen';
import { Sdk as TreeSdk } from './routers/recursiveIndexSignatureRouter-heyapi/sdk.gen';
import type {
  NumericTree,
  StringTree,
} from './routers/recursiveIndexSignatureRouter-heyapi/types.gen';
import { RecursiveIndexSignatureRouter } from './routers/recursiveIndexSignatureRouter.router';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireProperty,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');

// The keys `String(n)` gives for any number, and `user_${string}` keys.
const NUMBER_KEY =
  '^(?:NaN|0|-?(?:Infinity|0\\.0{0,5}[1-9](?:\\d*[1-9])?|[1-9]\\d{0,20}(?:\\.\\d*[1-9])?|[1-9](?:\\.\\d*[1-9])?e(?:\\+(?:2[1-9]|[3-9]\\d|[1-3]\\d\\d)|-(?:[7-9]|[1-9]\\d\\d?))))$';
const USER_KEY = '^(?:user_(?:[\\s\\S]*))$';

describe('generateOpenAPIDocument index signatures', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(
      path.resolve(routersDir, 'edgeCaseRouter.router.ts'),
      {
        exportName: 'EdgeCaseRouter',
        title: 'Index Signature API',
        version: '1.0.0',
      },
    ),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('keeps the value type of a number index signature', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byId' }),
    ).toEqual({
      type: 'object',
      patternProperties: { [NUMBER_KEY]: { type: 'string' } },
      additionalProperties: false,
    });
  });

  it('keeps the value type of a template literal index signature', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byPrefix' }),
    ).toEqual({
      type: 'object',
      patternProperties: { [USER_KEY]: { type: 'number' } },
      additionalProperties: false,
    });
  });

  it('allows number keys beside named properties', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.withName' }),
    ).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      patternProperties: { [NUMBER_KEY]: { type: 'boolean' } },
      additionalProperties: false,
    });
  });

  it('ties each non-string index signature to its own value type', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.numberOrPrefixed',
      }),
    ).toEqual({
      type: 'object',
      patternProperties: {
        [NUMBER_KEY]: { type: 'string' },
        [USER_KEY]: { type: 'number' },
      },
      additionalProperties: false,
    });
  });

  it('escapes the text of a template literal key', async () => {
    const doc = await getDoc();
    const versionKey =
      '^(?:v1\\.(?:NaN|0|-?(?:Infinity|0\\.0{0,5}[1-9](?:\\d*[1-9])?|[1-9]\\d{0,20}(?:\\.\\d*[1-9])?|[1-9](?:\\.\\d*[1-9])?e(?:\\+(?:2[1-9]|[3-9]\\d|[1-3]\\d\\d)|-(?:[7-9]|[1-9]\\d\\d?)))))$';
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byVersion' }),
    ).toEqual({
      type: 'object',
      patternProperties: { [versionKey]: { type: 'string' } },
      additionalProperties: false,
    });
    const versionPattern = new RegExp(versionKey, 'u');
    expect(versionPattern.test('v1.2')).toBe(true);
    expect(versionPattern.test('v1x2')).toBe(false);
    // Known limit: TS also accepts these `${number}` spans, which `${n}`
    // never produces. The pattern rejects them on purpose.
    for (const key of [
      'v1..5',
      'v1.1e5',
      'v1.1E+5',
      'v1.02',
      'v1.0x10',
      'v1.+2',
      'v1. 2',
    ]) {
      expect(versionPattern.test(key)).toBe(false);
    }
  });

  it('keeps any key for a key type with no regex', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byUpperKey' }),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'number' },
    });
  });

  it('keeps number keys when a closed member comes last in an intersection', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.idsThenName',
      }),
    ).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      patternProperties: { [NUMBER_KEY]: { type: 'boolean' } },
      additionalProperties: false,
    });
  });

  // A closed member must not replace the string index value type, whatever
  // the order of the intersection.
  it.each([
    [
      'stringThenNumberIndex',
      { type: 'boolean' },
      { type: ['string', 'boolean'] },
    ],
    [
      'numberThenStringIndex',
      { type: 'boolean' },
      { type: ['string', 'boolean'] },
    ],
    [
      'unknownRecordThenNumber',
      { type: 'string' },
      { $ref: '#/components/schemas/OptionalInputUnknownInput' },
    ],
    [
      'numberThenUnknownRecord',
      { type: 'string' },
      { $ref: '#/components/schemas/OptionalInputUnknownInput' },
    ],
    ['upperKeyThenNumber', { type: 'string' }, { type: 'number' }],
    ['numberThenUpperKey', { type: 'string' }, { type: 'number' }],
  ])(
    'keeps the other keys open in %s',
    async (procedure, numberValue, otherValue) => {
      const doc = await getDoc();
      expect(
        requireEnvelopeDataSchema({
          doc,
          procPath: `indexSignature.${procedure}`,
        }),
      ).toEqual({
        type: 'object',
        patternProperties: { [NUMBER_KEY]: numberValue },
        additionalProperties: otherValue,
      });
    },
  );

  // `allOf` applies `additionalProperties: false` per member, so it would
  // reject the `name` that the $ref declares.
  it('leaves the number record open beside a $ref member', async () => {
    const doc = await getDoc();
    const ids = {
      type: 'object',
      patternProperties: { [NUMBER_KEY]: { type: 'boolean' } },
    };
    const named = { $ref: '#/components/schemas/IndexSignatureNamed' };
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.idsAndNamedRef',
      }),
    ).toEqual({ allOf: [ids, named] });
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.namedRefAndIds',
      }),
    ).toEqual({ allOf: [named, ids] });
  });

  // In JSON Schema its value type would apply to the $ref's `name` as well.
  it('drops the value type of a key type with no regex beside a $ref member', async () => {
    const doc = await getDoc();
    const named = { $ref: '#/components/schemas/IndexSignatureNamed' };
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.upperKeyAndNamedRef',
      }),
    ).toEqual({ allOf: [{ type: 'object' }, named] });
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.namedRefAndUpperKey',
      }),
    ).toEqual({ allOf: [named, { type: 'object' }] });
  });

  it.each([
    ['stringThenUpperKey', { type: ['string', 'number'] }],
    ['upperKeyThenString', { type: ['string', 'number'] }],
    ['upperThenLowerKey', { anyOf: [{ type: 'number' }, { type: 'string' }] }],
  ])(
    'does not let a key type with no regex narrow the other keys in %s',
    async (procedure, additionalProperties) => {
      const doc = await getDoc();
      expect(
        requireEnvelopeDataSchema({
          doc,
          procPath: `indexSignature.${procedure}`,
        }),
      ).toEqual({ type: 'object', additionalProperties });
    },
  );

  it.each([
    ['zeroPaddedName', '01'],
    ['exponentName', '1e+1'],
  ])(
    'leaves a named property that is not a number name to its own type in %s',
    async (procedure, name) => {
      const doc = await getDoc();
      expect(
        requireEnvelopeDataSchema({
          doc,
          procPath: `indexSignature.${procedure}`,
        }),
      ).toEqual({
        type: 'object',
        properties: { [name]: { type: 'string' } },
        required: [name],
        patternProperties: { [NUMBER_KEY]: { type: 'boolean' } },
        additionalProperties: false,
      });
      expect(new RegExp(NUMBER_KEY, 'u').test(name)).toBe(false);
    },
  );

  it('gives a key both value types when two records share its pattern', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'indexSignature.twoNumberRecords',
      }),
    ).toEqual({
      type: 'object',
      patternProperties: {
        [NUMBER_KEY]: {
          type: 'object',
          properties: { a: { type: 'string' }, b: { type: 'number' } },
          required: ['a', 'b'],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    });
  });

  it('keeps a string index signature unchanged', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'indexSignature.byKey' }),
    ).toEqual({
      type: 'object',
      additionalProperties: { type: 'string' },
    });
  });

  it('keeps the value type of a nested z.record input', async () => {
    const doc = await getDoc();
    const input = requireSchemaObject(
      requireInputSchema(doc, 'indexSignature.nestedRecordInput', 'post'),
      doc,
      'nestedRecordInput input',
    );
    expect(requireProperty(input, 'scores')).toEqual({
      type: 'object',
      patternProperties: { [NUMBER_KEY]: { type: 'string' } },
      additionalProperties: false,
    });
  });

  it('keeps the value type of a top-level z.record input', async () => {
    const doc = await getDoc();
    expect(
      requireSchemaObject(
        requireInputSchema(doc, 'indexSignature.topLevelRecordInput', 'post'),
        doc,
        'topLevelRecordInput input',
      ),
    ).toEqual({
      type: 'object',
      patternProperties: { [NUMBER_KEY]: { type: 'string' } },
      additionalProperties: false,
    });
  });

  it('matches every key String(n) gives, and rejects common other spellings', () => {
    const numberKey = new RegExp(NUMBER_KEY, 'u');
    const small = [0, -0, 1, -1.5, 0.1, 1e-6, 1e-7, -2.5e-8, Number.MIN_VALUE];
    const large = [1e20, 1e21, 1e100, Number.MAX_VALUE, Infinity, -Infinity];
    for (const n of [...small, ...large, NaN]) {
      expect(numberKey.test(String(n))).toBe(true);
    }
    // TS only treats `key` as a number name when `String(+key) === key`.
    for (const key of [
      'foo',
      '',
      '1a',
      '0x10',
      'user_1',
      '01',
      '1.50',
      '-0',
      '1e5',
      '1e+1',
      '1e+20',
      '1e+021',
      '1e-6',
      '0.0000001',
      '1000000000000000000000',
    ]) {
      expect(String(Number(key)) === key).toBe(false);
      expect(numberKey.test(key)).toBe(false);
    }

    const userKey = new RegExp(USER_KEY, 'u');
    expect(userKey.test('user_')).toBe(true);
    expect(userKey.test('user_a\nb')).toBe(true);
    expect(userKey.test('foo')).toBe(false);
    expect(userKey.test('xuser_a')).toBe(false);
  });
});

describe('hey-api client for index signatures', () => {
  it('types index signature values', () => {
    expectTypeOf<
      IndexSignatureByIdResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string }>();
    expectTypeOf<
      IndexSignatureByPrefixResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number }>();
    // hey-api widens the index signature to every value type, `name`'s too.
    expectTypeOf<
      IndexSignatureWithNameResponses[200]['result']['data']
    >().toEqualTypeOf<{ name: string; [key: string]: boolean | string }>();
    expectTypeOf<
      IndexSignatureNumberOrPrefixedResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number | string }>();
    expectTypeOf<
      IndexSignatureByVersionResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string }>();
    expectTypeOf<
      IndexSignatureByUpperKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number }>();
    expectTypeOf<
      IndexSignatureIdsThenNameResponses[200]['result']['data']
    >().toEqualTypeOf<{ name: string; [key: string]: boolean | string }>();
    expectTypeOf<
      IndexSignatureByKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string }>();
    expectTypeOf<
      IndexSignatureIdsAndNamedRefResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: unknown } & IndexSignatureNamed>();
    expectTypeOf<
      IndexSignatureNamedRefAndIdsResponses[200]['result']['data']
    >().toEqualTypeOf<IndexSignatureNamed & { [key: string]: unknown }>();
    expectTypeOf<
      IndexSignatureUpperKeyAndNamedRefResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: unknown } & IndexSignatureNamed>();
    expectTypeOf<
      IndexSignatureNamedRefAndUpperKeyResponses[200]['result']['data']
    >().toEqualTypeOf<IndexSignatureNamed & { [key: string]: unknown }>();
    expectTypeOf<
      IndexSignatureStringThenUpperKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string | number }>();
    expectTypeOf<
      IndexSignatureUpperKeyThenStringResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string | number }>();
    expectTypeOf<
      IndexSignatureUpperThenLowerKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number | string }>();
    // No pin for `zeroPaddedName`: hey-api writes the `"01"` property as `1`.
    expectTypeOf<
      IndexSignatureExponentNameResponses[200]['result']['data']
    >().toEqualTypeOf<{ '1e+1': string; [key: string]: boolean | string }>();
    expectTypeOf<
      IndexSignatureTwoNumberRecordsResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: { a: string; b: number } }>();
    // The same type in either order of the intersection.
    expectTypeOf<
      IndexSignatureStringThenNumberIndexResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string | boolean | boolean }>();
    expectTypeOf<
      IndexSignatureNumberThenStringIndexResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: string | boolean | boolean }>();
    expectTypeOf<
      IndexSignatureUnknownRecordThenNumberResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: unknown }>();
    expectTypeOf<
      IndexSignatureNumberThenUnknownRecordResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: unknown }>();
    expectTypeOf<
      IndexSignatureUpperKeyThenNumberResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number | string }>();
    expectTypeOf<
      IndexSignatureNumberThenUpperKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ [key: string]: number | string }>();
    expectTypeOf<IndexSignatureNestedRecordInputData['body']>().toEqualTypeOf<{
      scores: { [key: string]: string };
    }>();
    expectTypeOf<
      IndexSignatureTopLevelRecordInputData['body']
    >().toEqualTypeOf<{
      [key: string]: string;
    }>();
  });

  it('round-trips index signature values through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.indexSignature.byId()).data?.result.data).toEqual({
      1: 'one',
    });
    expect((await sdk.indexSignature.byPrefix()).data?.result.data).toEqual({
      user_1: 1,
    });
    expect((await sdk.indexSignature.withName()).data?.result.data).toEqual({
      name: 'a',
      1: true,
    });
    expect(
      (await sdk.indexSignature.numberOrPrefixed()).data?.result.data,
    ).toEqual({ 1: 'one', user_a: 1 });
    expect((await sdk.indexSignature.byVersion()).data?.result.data).toEqual({
      'v1.2': 'b',
    });
    expect((await sdk.indexSignature.byUpperKey()).data?.result.data).toEqual({
      A: 1,
    });
    expect((await sdk.indexSignature.idsThenName()).data?.result.data).toEqual({
      name: 'a',
      1: true,
    });
    expect((await sdk.indexSignature.byKey()).data?.result.data).toEqual({
      a: 'b',
    });
    expect(
      (await sdk.indexSignature.zeroPaddedName()).data?.result.data,
    ).toEqual({ '01': 'label', 1: true });
    expect((await sdk.indexSignature.exponentName()).data?.result.data).toEqual(
      { '1e+1': 'label', 1: true },
    );
    expect(
      (await sdk.indexSignature.twoNumberRecords()).data?.result.data,
    ).toEqual({ 1: { a: 'x', b: 1 } });
    for (const procedure of [
      'idsAndNamedRef',
      'namedRefAndIds',
      'upperKeyAndNamedRef',
      'namedRefAndUpperKey',
    ] as const) {
      expect((await sdk.indexSignature[procedure]()).data?.result.data).toEqual(
        { name: 'a' },
      );
    }
    for (const procedure of [
      'stringThenNumberIndex',
      'numberThenStringIndex',
    ] as const) {
      expect((await sdk.indexSignature[procedure]()).data?.result.data).toEqual(
        { a: 's', 1: true },
      );
    }
    for (const procedure of [
      'stringThenUpperKey',
      'upperKeyThenString',
      'upperThenLowerKey',
    ] as const) {
      expect((await sdk.indexSignature[procedure]()).data?.result.data).toEqual(
        { a: 's', A: 1 },
      );
    }
    for (const procedure of [
      'unknownRecordThenNumber',
      'numberThenUnknownRecord',
    ] as const) {
      expect((await sdk.indexSignature[procedure]()).data?.result.data).toEqual(
        { a: 1, 1: 'x' },
      );
    }
    for (const procedure of [
      'upperKeyThenNumber',
      'numberThenUpperKey',
    ] as const) {
      expect((await sdk.indexSignature[procedure]()).data?.result.data).toEqual(
        { A: 1, 1: 'x' },
      );
    }
    expect(
      (
        await sdk.indexSignature.nestedRecordInput({
          body: { scores: { 1: 'a' } },
        })
      ).data?.result.data,
    ).toEqual({ 1: 'a' });
    expect(
      (await sdk.indexSignature.topLevelRecordInput({ body: { 2: 'b' } })).data
        ?.result.data,
    ).toEqual({ 2: 'b' });
  });
});

// Its own document: on main these overflowed the stack, and a shared document
// would fail every other test with the same RangeError.
describe('generateOpenAPIDocument recursive index signatures', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(
      path.resolve(routersDir, 'recursiveIndexSignatureRouter.router.ts'),
      {
        exportName: 'RecursiveIndexSignatureRouter',
        title: 'Recursive Index Signature API',
        version: '1.0.0',
      },
    ),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('refers back to a recursive number index signature value', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'numericTree' })).toEqual(
      { $ref: '#/components/schemas/NumericTree' },
    );
    expect(doc.components?.schemas?.['NumericTree']).toEqual({
      type: 'object',
      patternProperties: {
        [NUMBER_KEY]: { $ref: '#/components/schemas/NumericTree' },
      },
      additionalProperties: false,
    });
  });

  it('refers back to a recursive string index signature value', async () => {
    const doc = await getDoc();
    expect(requireEnvelopeDataSchema({ doc, procPath: 'stringTree' })).toEqual({
      $ref: '#/components/schemas/StringTree',
    });
    expect(doc.components?.schemas?.['StringTree']).toEqual({
      type: 'object',
      additionalProperties: { $ref: '#/components/schemas/StringTree' },
    });
  });

  it('types and round-trips recursive index signature values', async () => {
    expectTypeOf<NumericTree>().toEqualTypeOf<{
      [key: string]: NumericTree;
    }>();
    expectTypeOf<StringTree>().toEqualTypeOf<{ [key: string]: StringTree }>();

    await using _server = await heyApiServerResource({
      router: RecursiveIndexSignatureRouter,
      client: treeClient,
    });
    const sdk = new TreeSdk({ client: treeClient });

    expect((await sdk.numericTree()).data?.result.data).toEqual({ 1: {} });
    expect((await sdk.stringTree()).data?.result.data).toEqual({ a: {} });
  });
});
