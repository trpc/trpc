import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import {
  AnyOrderInFirst,
  AnyOrderOutFirst,
  CollisionDirectionalFirst,
  CollisionFallbackFirst,
  DeepInput,
  DeepShared,
  PerfUnionRouter,
} from './anyOrderFixtures';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  AnyAndUnknown,
  AnyAndUnknownInput,
  AnyInputFirst,
  AnyInputFirstInput,
  AnyOutputFirst,
  AnyOutputFirstInput,
  AnyShared,
  AnySharedInput,
  AnyWrapper,
  AnyWrapperInput,
  DollarRef,
  InputFirst,
  InputFirst2,
  Item,
  OutputFirst,
  OutputFirst2,
  RecursiveChoiceA,
  RecursiveChoiceB,
  RecursiveChoiceInput,
  Tight,
  Wide,
  WideInput,
  UndefinedPropertyInputFirstInputData,
  UndefinedPropertyInputFirstOutputResponses,
  UndefinedPropertyOutputFirstInputData,
  UndefinedPropertyOutputFirstOutputResponses,
  UndefinedPropertyAnyAndUnknownCallableResultInputData,
  UndefinedPropertyAnyAndUnknownCallableResultOutputResponses,
  UndefinedPropertyAnyAndUnknownComposedResultInputData,
  UndefinedPropertyAnyAndUnknownComposedResultOutputResponses,
  UndefinedPropertyAnyAndUnknownDecoratedInputData,
  UndefinedPropertyAnyAndUnknownDecoratedOutputResponses,
  UndefinedPropertyAnyAndUnknownDecoratedUnionInputData,
  UndefinedPropertyAnyAndUnknownDecoratedUnionOutputResponses,
  UndefinedPropertyAnyAndUnknownInputData,
  UndefinedPropertyAnyAndUnknownOutputResponses,
  UndefinedPropertyAnyAndUnknownRecursiveChoiceInputData,
  UndefinedPropertyAnyAndUnknownRecursiveChoiceOutputResponses,
  UndefinedPropertyAnyAndUnknownRelaxedUnionInputData,
  UndefinedPropertyAnyAndUnknownRelaxedUnionOutputResponses,
  UndefinedPropertyAnyAndUnknownRelaxedUnionWithPayloadResponses,
  UndefinedPropertyAnyAndUnknownSameKindInputData,
  UndefinedPropertyAnyAndUnknownSameKindOutputResponses,
  UndefinedPropertyArrayResponses,
  UndefinedPropertyDefinedArrayResponses,
  UndefinedPropertyEnumArrayResponses,
  UndefinedPropertyObjectArrayResponses,
  UndefinedPropertyTupleResponses,
  UserWithOptionalNickname,
  UserWithUndefinedNickname,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import {
  getRequestBody,
  getSchemas,
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireOutputData,
  requireSchema,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const undefinedPropertyRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);
const anyOrderFixturePath = path.resolve(__dirname, 'anyOrderFixtures.ts');

const getDoc = memoize(() =>
  generateOpenAPIDocument(undefinedPropertyRouterPath, {
    exportName: 'EdgeCaseRouter',
    title: 'Undefined Property API',
    version: '1.0.0',
  }),
);

const getOutFirstDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'AnyOrderOutFirst',
    title: 'Any order',
    version: '1.0.0',
  }),
);

const getInFirstDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'AnyOrderInFirst',
    title: 'Any order',
    version: '1.0.0',
  }),
);

const getDeepSharedDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'DeepShared',
    title: 'Deep shared',
    version: '1.0.0',
  }),
);

const getDeepInputDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'DeepInput',
    title: 'Deep input',
    version: '1.0.0',
  }),
);

const getPerfUnionDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'PerfUnionRouter',
    title: 'Perf union',
    version: '1.0.0',
  }),
);

const getCollisionDirectionalFirstDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'CollisionDirectionalFirst',
    title: 'Collision',
    version: '1.0.0',
  }),
);

const getCollisionFallbackFirstDoc = memoize(() =>
  generateOpenAPIDocument(anyOrderFixturePath, {
    exportName: 'CollisionFallbackFirst',
    title: 'Collision',
    version: '1.0.0',
  }),
);

describe('generateOpenAPIDocument properties that accept undefined', () => {
  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('does not require a property whose type includes undefined', async () => {
    const doc = await getDoc();
    // `JSON.stringify({ id: '1', nickname: undefined })` is `{"id":"1"}`
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.userWithUndefinedNickname',
      }),
    ).toEqual({
      type: 'object',
      properties: {
        id: { type: 'string' },
        nickname: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    });
  });

  it('describes it the same as an optional property', async () => {
    const doc = await getDoc();
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.userWithUndefinedNickname',
      }),
    ).toEqual(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.userWithOptionalNickname',
      }),
    );
  });
});

describe('hey-api client for properties that accept undefined', () => {
  it('types a property that accepts undefined as optional', () => {
    expectTypeOf<UserWithUndefinedNickname>().toEqualTypeOf<{
      id: string;
      nickname?: string;
    }>();
    expectTypeOf<UserWithUndefinedNickname>().toEqualTypeOf<UserWithOptionalNickname>();
  });

  it('round-trips an object without the undefined property through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.undefinedProperty.userWithUndefinedNickname()).data?.result
        .data,
    ).toStrictEqual({ id: '1' });
    expect(
      (await sdk.undefinedProperty.userWithOptionalNickname()).data?.result
        .data,
    ).toStrictEqual({ id: '1' });
  });
});

describe('generateOpenAPIDocument undefined array and tuple elements', () => {
  it('allows null for an array element that may be undefined', async () => {
    const doc = await getDoc();
    // `JSON.stringify(['a', undefined])` is `["a",null]`
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'undefinedProperty.array' }),
    ).toEqual({
      type: 'array',
      items: { type: ['string', 'null'] },
    });
  });

  it('adds null to the enum of a literal union element', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.enumArray',
      }),
    ).toEqual({
      type: 'array',
      items: { type: ['string', 'null'], enum: ['active', 'archived', null] },
    });
  });

  it('allows null beside a referenced object element', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.objectArray',
      }),
    ).toEqual({
      type: 'array',
      items: {
        anyOf: [{ $ref: '#/components/schemas/Item' }, { type: 'null' }],
      },
    });
  });

  it('allows null for a tuple element that may be undefined', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'undefinedProperty.tuple' }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: ['string', 'null'] }, { type: 'number' }],
      items: false,
      minItems: 2,
      maxItems: 2,
    });
  });

  it('allows null for an optional tuple element set to undefined', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.optionalTuple',
      }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string' }, { type: ['number', 'null'] }],
      items: false,
      minItems: 1,
      maxItems: 2,
    });
  });

  it('allows null for a rest element that may be undefined', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.restTuple',
      }),
    ).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string' }],
      items: { type: ['number', 'null'] },
      minItems: 1,
    });
  });

  it('keeps null inclusive beside a referenced element that may accept null itself', async () => {
    const doc = await getDoc();
    // `Value` already accepts null, so `oneOf` would reject null for
    // matching both members.
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.recursive',
      }),
    ).toEqual({
      type: 'array',
      items: {
        anyOf: [{ $ref: '#/components/schemas/Value' }, { type: 'null' }],
      },
    });
  });

  it('does not allow null for an input element that may be undefined', async () => {
    const doc = await getDoc();
    // Requests are not serialised by tRPC, and the input parser rejects null.
    expect(
      getRequestBody(doc, 'undefinedProperty.optionalElementInput')?.content[
        'application/json'
      ]?.schema,
    ).toEqual({ type: 'array', items: { type: 'string' } });
  });

  it('gives a type shared by an output and a later input a component per direction', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.outputFirstOutput',
      }),
    ).toEqual({ $ref: '#/components/schemas/OutputFirst' });
    expect(
      getRequestBody(doc, 'undefinedProperty.outputFirstInput')?.content[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/OutputFirst2' });
    expect(requireSchema(doc, 'OutputFirst').properties?.['items']).toEqual({
      type: 'array',
      items: { type: ['string', 'null'] },
    });
    expect(requireSchema(doc, 'OutputFirst2').properties?.['items']).toEqual({
      type: 'array',
      items: { type: 'string' },
    });
  });

  it('gives a type shared by an input and a later output a component per direction', async () => {
    const doc = await getDoc();
    expect(
      getRequestBody(doc, 'undefinedProperty.inputFirstInput')?.content[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/InputFirst' });
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.inputFirstOutput',
      }),
    ).toEqual({ $ref: '#/components/schemas/InputFirst2' });
    expect(requireSchema(doc, 'InputFirst').properties?.['items']).toEqual({
      type: 'array',
      items: { type: 'string' },
    });
    expect(requireSchema(doc, 'InputFirst2').properties?.['items']).toEqual({
      type: 'array',
      items: { type: ['string', 'null'] },
    });
  });

  it('keeps one component when the only undefined element is in a brand', async () => {
    const doc = await getDoc();
    // The brand object never reaches the wire, so the schema doesn't change.
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.brandedOutput',
      }),
    ).toEqual({ $ref: '#/components/schemas/BrandedShared' });
    expect(
      getRequestBody(doc, 'undefinedProperty.brandedInput')?.content[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/BrandedShared' });
    expect(Object.keys(getSchemas(doc))).not.toContain('BrandedShared2');
  });

  it('keeps one component for a shared type without undefined elements', async () => {
    const doc = await getDoc();
    expect(
      getRequestBody(doc, 'undefinedProperty.plain')?.content[
        'application/json'
      ]?.schema,
    ).toEqual({ $ref: '#/components/schemas/Plain' });
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.plain',
        method: 'post',
      }),
    ).toEqual({
      $ref: '#/components/schemas/Plain',
    });
    expect(Object.keys(getSchemas(doc))).not.toContain('Plain2');
  });

  it('keeps elements that cannot be undefined non-nullable', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'undefinedProperty.definedArray',
      }),
    ).toEqual({
      type: 'array',
      items: { type: 'string' },
    });
  });
});

describe('hey-api client for undefined array and tuple elements', () => {
  it('types elements that may be undefined as nullable', () => {
    expectTypeOf<
      UndefinedPropertyArrayResponses[200]['result']['data']
    >().toEqualTypeOf<Array<string | null>>();
    expectTypeOf<
      UndefinedPropertyEnumArrayResponses[200]['result']['data']
    >().toEqualTypeOf<Array<'active' | 'archived' | null>>();
    expectTypeOf<
      UndefinedPropertyObjectArrayResponses[200]['result']['data']
    >().toEqualTypeOf<Array<Item | null>>();
    expectTypeOf<
      UndefinedPropertyTupleResponses[200]['result']['data']
    >().toEqualTypeOf<[string | null, number]>();
    expectTypeOf<
      UndefinedPropertyDefinedArrayResponses[200]['result']['data']
    >().toEqualTypeOf<Array<string>>();
  });

  it('types a shared type with nullable items for outputs and string items for inputs', () => {
    expectTypeOf<
      UndefinedPropertyOutputFirstOutputResponses[200]['result']['data']
    >().toEqualTypeOf<OutputFirst>();
    expectTypeOf<OutputFirst>().toEqualTypeOf<{
      items: Array<string | null>;
    }>();
    expectTypeOf<
      UndefinedPropertyOutputFirstInputData['body']
    >().toEqualTypeOf<OutputFirst2>();
    expectTypeOf<OutputFirst2>().toEqualTypeOf<{ items: Array<string> }>();

    expectTypeOf<
      UndefinedPropertyInputFirstInputData['body']
    >().toEqualTypeOf<InputFirst>();
    expectTypeOf<InputFirst>().toEqualTypeOf<{ items: Array<string> }>();
    expectTypeOf<
      UndefinedPropertyInputFirstOutputResponses[200]['result']['data']
    >().toEqualTypeOf<InputFirst2>();
    expectTypeOf<InputFirst2>().toEqualTypeOf<{
      items: Array<string | null>;
    }>();
  });

  it('round-trips undefined elements as null through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.undefinedProperty.array()).data?.result.data).toEqual([
      'a',
      null,
    ]);
    expect((await sdk.undefinedProperty.enumArray()).data?.result.data).toEqual(
      ['active', null],
    );
    expect(
      (await sdk.undefinedProperty.objectArray()).data?.result.data,
    ).toEqual([{ id: '1' }, null]);
    expect((await sdk.undefinedProperty.tuple()).data?.result.data).toEqual([
      null,
      42,
    ]);
    expect(
      (await sdk.undefinedProperty.optionalTuple()).data?.result.data,
    ).toEqual(['hello', null]);
    expect((await sdk.undefinedProperty.restTuple()).data?.result.data).toEqual(
      ['hello', 1, null],
    );
    expect((await sdk.undefinedProperty.recursive()).data?.result.data).toEqual(
      ['a', null, ['b']],
    );
    expect(
      (await sdk.undefinedProperty.definedArray()).data?.result.data,
    ).toEqual(['a']);
  });

  it('round-trips a shared type in each direction through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.undefinedProperty.outputFirstOutput()).data?.result.data,
    ).toEqual({
      items: ['a', null],
    });
    expect(
      (await sdk.undefinedProperty.outputFirstInput({ body: { items: ['a'] } }))
        .data?.result.data,
    ).toBe(1);
    expect(
      (await sdk.undefinedProperty.plain({ body: { id: '1' } })).data?.result
        .data,
    ).toEqual({
      id: '1',
    });
  });

  it('rejects a null input element the schema does not allow', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.undefinedProperty.optionalElementInput({ body: ['a'] })).data
        ?.result.data,
    ).toBe(1);
    expect(
      (
        await sdk.undefinedProperty.optionalElementInput({
          body: [null as unknown as string],
        })
      ).error?.error.data.code,
    ).toBe('BAD_REQUEST');
  });
});

describe('generateOpenAPIDocument properties typed any or unknown', () => {
  it('does not require an output property typed any or unknown', async () => {
    const doc = await getDoc();
    // `anything: undefined` and `something: undefined` are dropped by JSON.
    const output = requireOutputData({
      doc,
      procPath: 'undefinedProperty.anyAndUnknown.output',
    });
    expect(output.required).toEqual(['id']);
    expect(requireSchemaObject(output.properties?.['anything'], doc)).toEqual(
      {},
    );
    expect(requireSchemaObject(output.properties?.['something'], doc)).toEqual(
      {},
    );
    expect(requireSchema(doc, 'AnyAndUnknown').required).toEqual(['id']);
  });

  it('keeps any or unknown input properties required', async () => {
    const doc = await getDoc();
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.input',
          'post',
        ),
        doc,
      ).required,
    ).toEqual(['id', 'anything', 'something']);
    expect(requireSchema(doc, 'AnyAndUnknownInput').required).toEqual([
      'id',
      'anything',
      'something',
    ]);
  });

  it('gives a type shared by an output and a later input one component per direction', async () => {
    const doc = await getDoc();
    expect(requireSchema(doc, 'AnyOutputFirst').required).toEqual(['id']);
    expect(requireSchema(doc, 'AnyOutputFirstInput').required).toEqual([
      'id',
      'anything',
    ]);
    expect(requireSchema(doc, 'AnyOutputFirstInput')).not.toEqual(
      requireSchema(doc, 'AnyOutputFirst'),
    );
  });

  it('gives a type shared by an input and a later output one component per direction', async () => {
    const doc = await getDoc();
    expect(requireSchema(doc, 'AnyInputFirst').required).toEqual(['id']);
    expect(requireSchema(doc, 'AnyInputFirstInput').required).toEqual([
      'id',
      'anything',
    ]);
    expect(Object.keys(getSchemas(doc))).not.toContain('AnyInputFirst2');
  });

  it('gives a wrapper and its nested type one component per direction', async () => {
    const doc = await getDoc();
    expect(requireSchema(doc, 'AnyWrapper').properties?.['shared']).toEqual({
      $ref: '#/components/schemas/AnyShared',
    });
    expect(
      requireSchema(doc, 'AnyWrapperInput').properties?.['shared'],
    ).toEqual({
      $ref: '#/components/schemas/AnySharedInput',
    });
    expect(requireSchema(doc, 'AnyShared').required).toEqual(['id']);
    expect(requireSchema(doc, 'AnySharedInput').required).toEqual([
      'id',
      'anything',
    ]);
    expect(requireSchema(doc, 'AnyWrapperInput').required).toEqual(['shared']);
  });

  it('keeps a recursive input strict when the output relaxed the cycle', async () => {
    const doc = await getDoc();
    expect(requireSchema(doc, 'MutualOuter').required).toEqual(['inner']);
    expect(requireSchema(doc, 'MutualOuterInput').required).toEqual([
      'inner',
      'outerAny',
    ]);
    expect(requireSchema(doc, 'MutualInnerInput').properties?.['back']).toEqual(
      { $ref: '#/components/schemas/MutualOuterInput' },
    );
  });

  it('keeps a union alias that reaches a relaxed type strict for inputs', async () => {
    const doc = await getDoc();
    expect(requireSchema(doc, 'AliasOuter').required).toBeUndefined();
    expect(requireSchema(doc, 'AliasOuterInput').required).toEqual([
      'outerAny',
    ]);
    expect(getSchemas(doc)['MaybeAliasInnerInput']).toEqual({
      $ref: '#/components/schemas/AliasInnerInput',
    });
    expect(requireSchema(doc, 'AliasInnerInput').properties?.['back']).toEqual({
      $ref: '#/components/schemas/AliasOuterInput',
    });
  });

  it('uses anyOf when relaxed output branches overlap, and oneOf for strict inputs', async () => {
    const doc = await getDoc();
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.relaxedUnionOutput',
      }),
    ).toEqual({
      anyOf: [
        {
          type: 'object',
          properties: {
            id: { type: 'string' },
            payload: { $ref: '#/components/schemas/OptionalInputAnyInput' },
          },
          required: ['id'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { id: { type: 'string', const: 'ok' } },
          required: ['id'],
          additionalProperties: false,
        },
      ],
    });
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.relaxedUnionWithPayload',
      }),
    ).toEqual({
      anyOf: [
        {
          type: 'object',
          properties: {
            id: { type: 'string' },
            payload: { $ref: '#/components/schemas/OptionalInputAnyInput' },
          },
          required: ['id'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { id: { type: 'string', const: 'ok' } },
          required: ['id'],
          additionalProperties: false,
        },
      ],
    });

    // The strict input branches cannot both match: the relaxed branch needs
    // `payload`, and the const branch is closed over `id`.
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.relaxedUnionInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({
      oneOf: [
        {
          type: 'object',
          properties: {
            id: { type: 'string' },
            payload: { $ref: '#/components/schemas/OptionalInputAnyInput' },
          },
          required: ['id', 'payload'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { id: { type: 'string', const: 'ok' } },
          required: ['id'],
          additionalProperties: false,
        },
      ],
    });
  });

  it('keeps a callable intersection and its union branch serialised', async () => {
    const doc = await getDoc();
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.decoratedOutput',
      }),
    ).toEqual({
      type: 'object',
      properties: {
        value: { $ref: '#/components/schemas/OptionalInputUnknownInput' },
      },
      additionalProperties: false,
    });
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.decoratedInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({
      type: 'object',
      properties: {
        value: { $ref: '#/components/schemas/OptionalInputUnknownInput' },
      },
      required: ['value'],
      additionalProperties: false,
    });

    // The branches cannot both match: `kind` is not allowed by the closed
    // value branch.
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.decoratedUnionOutput',
      }),
    ).toEqual({
      oneOf: [
        {
          type: 'object',
          properties: { kind: { type: 'string', const: 'other' } },
          required: ['kind'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            value: { $ref: '#/components/schemas/OptionalInputUnknownInput' },
          },
          additionalProperties: false,
        },
      ],
    });
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.decoratedUnionInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({
      oneOf: [
        {
          type: 'object',
          properties: { kind: { type: 'string', const: 'other' } },
          required: ['kind'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            value: { $ref: '#/components/schemas/OptionalInputUnknownInput' },
          },
          required: ['value'],
          additionalProperties: false,
        },
      ],
    });
  });

  it('uses anyOf for a callable projection that overlaps a union branch', async () => {
    const doc = await getDoc();
    const branches = [
      {
        type: 'object',
        properties: { id: { type: 'string', const: 'ok' } },
        required: ['id'],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
    ];
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.callableResultOutput',
      }),
    ).toEqual({ anyOf: branches });
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.callableResultInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({ anyOf: branches });
  });

  it('rechecks union overlap after recursive components complete', async () => {
    const doc = await getDoc();
    const members = [
      { $ref: '#/components/schemas/RecursiveChoiceA' },
      { $ref: '#/components/schemas/RecursiveChoiceB' },
    ];
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.recursiveChoiceOutput',
      }),
    ).toEqual({ anyOf: members });
    expect(
      requireSchema(doc, 'RecursiveChoiceA').properties?.['choice'],
    ).toEqual({ anyOf: members });
    expect(
      requireSchema(doc, 'RecursiveChoiceB').properties?.['choice'],
    ).toEqual({ anyOf: members });

    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.recursiveChoiceInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({
      oneOf: [
        { $ref: '#/components/schemas/RecursiveChoiceAInput' },
        { $ref: '#/components/schemas/RecursiveChoiceBInput' },
      ],
    });
  });

  it('treats an allOf branch as object-like for overlap', async () => {
    const doc = await getDoc();
    const constBranch = {
      type: 'object',
      properties: { id: { type: 'string', const: 'ok' } },
      required: ['id'],
      additionalProperties: false,
    };
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.composedResultOutput',
      }),
    ).toEqual({
      anyOf: [
        constBranch,
        {
          allOf: [
            { $ref: '#/components/schemas/Wide' },
            { $ref: '#/components/schemas/Tight' },
          ],
        },
      ],
    });
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.composedResultInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({
      oneOf: [
        constBranch,
        {
          allOf: [
            { $ref: '#/components/schemas/WideInput' },
            { $ref: '#/components/schemas/Tight' },
          ],
        },
      ],
    });
  });

  it('keeps duplicate-discriminator unions on the overlap path', async () => {
    const doc = await getDoc();
    expect(
      requireOutputData({
        doc,
        procPath: 'undefinedProperty.anyAndUnknown.sameKindOutput',
      }),
    ).toEqual({
      anyOf: [
        {
          type: 'object',
          properties: {
            kind: { type: 'string', const: 'ok' },
            payload: { $ref: '#/components/schemas/OptionalInputAnyInput' },
          },
          required: ['kind'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { kind: { type: 'string', const: 'ok' } },
          required: ['kind'],
          additionalProperties: false,
        },
      ],
    });
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.sameKindInput',
          'post',
        ),
        doc,
      ),
    ).toEqual({
      oneOf: [
        {
          type: 'object',
          properties: {
            kind: { type: 'string', const: 'ok' },
            payload: { $ref: '#/components/schemas/OptionalInputAnyInput' },
          },
          required: ['kind', 'payload'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { kind: { type: 'string', const: 'ok' } },
          required: ['kind'],
          additionalProperties: false,
        },
      ],
    });
  });

  it('keeps a property named $ref as a property', async () => {
    const doc = await getDoc();
    expect(requireSchema(doc, 'DollarRef').properties?.['$ref']).toEqual({
      type: 'string',
    });
    expect(
      requireSchemaObject(
        requireInputSchema(
          doc,
          'undefinedProperty.anyAndUnknown.dollarRefInput',
          'post',
        ),
        doc,
      ).properties?.['$ref'],
    ).toEqual({ type: 'string' });
  });

  it('loads every fixture router', () => {
    expect([
      AnyOrderInFirst,
      AnyOrderOutFirst,
      CollisionDirectionalFirst,
      CollisionFallbackFirst,
      DeepInput,
      DeepShared,
      PerfUnionRouter,
    ]).toHaveLength(7);
  });

  it('produces the same document whatever the procedure order', async () => {
    const outFirst = await getOutFirstDoc();
    const inFirst = await getInFirstDoc();
    const normalizedSchemas = (doc: typeof outFirst) =>
      Object.fromEntries(
        Object.entries(getSchemas(doc)).sort(([a], [b]) => a.localeCompare(b)),
      );
    const normalizedPaths = (doc: typeof outFirst) =>
      Object.fromEntries(
        Object.entries(doc.paths ?? {}).sort(([a], [b]) => a.localeCompare(b)),
      );

    expect(normalizedSchemas(inFirst)).toEqual(normalizedSchemas(outFirst));
    expect(normalizedPaths(inFirst)).toEqual(normalizedPaths(outFirst));
  });

  // Generation-only fixture: PerfUnionRouter is published outside the codegen
  // router directory, so there is no generated client to round-trip. A 15-level
  // hey-api client would also dwarf the point of this test. Document validity
  // and the exact schema are the contract here.
  it('memoizes overlapping schema pairs on a deep shared graph', async () => {
    const started = Date.now();
    const doc = await getPerfUnionDoc();
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await validateOpenApi(JSON.stringify(doc, null, 2))).toEqual([]);
    expect(requireOutputData({ doc, procPath: 'perf' })).toEqual({
      anyOf: [
        { $ref: '#/components/schemas/PerfLeft15' },
        { $ref: '#/components/schemas/PerfRight15' },
      ],
    });
    expect(requireSchema(doc, 'PerfLeft15')).toEqual({
      type: 'object',
      properties: {
        a: { $ref: '#/components/schemas/PerfLeft14' },
        b: { $ref: '#/components/schemas/PerfLeft14' },
        c: { $ref: '#/components/schemas/PerfLeft14' },
        d: { $ref: '#/components/schemas/PerfLeft14' },
      },
      required: ['a', 'b', 'c', 'd'],
      additionalProperties: false,
    });
    expect(requireSchema(doc, 'PerfLeft0')).toEqual({
      type: 'object',
      properties: { x: { type: 'string' } },
      additionalProperties: false,
    });
  });

  it('scans a 30-layer shared-branch type graph once', async () => {
    const started = Date.now();
    const doc = await getDeepInputDoc();
    expect(Date.now() - started).toBeLessThan(10_000);
    const names = Object.keys(getSchemas(doc));
    expect(names).toContain('NoAny30');
    // No any/unknown leaf means no directional clone on either side.
    expect(names.some((name) => /^NoAny\d+Input$/.test(name))).toBe(false);
  });

  it('keeps a shared-branch graph with a relaxed leaf directional', async () => {
    const doc = await getDeepSharedDoc();
    expect(getSchemas(doc)['Layer30']).toBeDefined();
    // The input side had to walk the same graph to reach the relaxed leaf.
    expect(getSchemas(doc)['Layer0Input']).toBeDefined();
  });

  // Known limitation: a directional `FooInput` and a fallback name derived
  // from a `foo` procedure race, and whichever registers second gets `2`.
  it.fails('allocates the same Input name whichever procedure registers first', async () => {
    const namedInputName = (
      doc: Awaited<ReturnType<typeof getCollisionDirectionalFirstDoc>>,
    ) =>
      Object.keys(getSchemas(doc)).find((name) => {
        const schema = getSchemas(doc)[name];
        return (
          schema !== undefined &&
          !('$ref' in schema) &&
          !!schema.properties?.['id']
        );
      });
    const directionalFirst = await getCollisionDirectionalFirstDoc();
    const fallbackFirst = await getCollisionFallbackFirstDoc();
    expect(namedInputName(fallbackFirst)).toBe(
      namedInputName(directionalFirst),
    );
  });
});

describe('hey-api client for properties typed any or unknown', () => {
  it('types output properties as optional and input properties as required', () => {
    expectTypeOf<AnyAndUnknown>().toEqualTypeOf<{
      id: string;
      anything?: unknown;
      something?: unknown;
    }>();
    expectTypeOf<AnyAndUnknownInput>().toEqualTypeOf<{
      id: string;
      anything: unknown;
      something: unknown;
    }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownOutputResponses[200]['result']['data']
    >().toEqualTypeOf<AnyAndUnknown>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownInputData['body']
    >().toEqualTypeOf<AnyAndUnknownInput>();
    expectTypeOf<AnyOutputFirst>().toEqualTypeOf<{
      id: string;
      anything?: unknown;
    }>();
    expectTypeOf<AnyOutputFirstInput>().toEqualTypeOf<{
      id: string;
      anything: unknown;
    }>();
    expectTypeOf<AnyInputFirst>().toEqualTypeOf<{
      id: string;
      anything?: unknown;
    }>();
    expectTypeOf<AnyInputFirstInput>().toEqualTypeOf<{
      id: string;
      anything: unknown;
    }>();
    expectTypeOf<AnyShared>().toEqualTypeOf<{
      id: string;
      anything?: unknown;
    }>();
    expectTypeOf<AnySharedInput>().toEqualTypeOf<{
      id: string;
      anything: unknown;
    }>();
    expectTypeOf<AnyWrapperInput>().toEqualTypeOf<{
      shared: AnySharedInput;
    }>();
    expectTypeOf<DollarRef>().toEqualTypeOf<{
      id: string;
      $ref: string;
    }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownRelaxedUnionOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: string; payload?: unknown } | { id: 'ok' }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownRelaxedUnionWithPayloadResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: string; payload?: unknown } | { id: 'ok' }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownRelaxedUnionInputData['body']
    >().toEqualTypeOf<{ id: string; payload: unknown } | { id: 'ok' }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownDecoratedOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ value?: unknown }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownDecoratedInputData['body']
    >().toEqualTypeOf<{ value: unknown }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownDecoratedUnionOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ kind: 'other' } | { value?: unknown }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownDecoratedUnionInputData['body']
    >().toEqualTypeOf<{ kind: 'other' } | { value: unknown }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownCallableResultOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: 'ok' } | { id: string }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownCallableResultInputData['body']
    >().toEqualTypeOf<{ id: 'ok' } | { id: string }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownRecursiveChoiceOutputResponses[200]['result']['data']
    >().toEqualTypeOf<RecursiveChoiceA | RecursiveChoiceB>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownRecursiveChoiceInputData['body']
    >().toEqualTypeOf<RecursiveChoiceInput>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownComposedResultOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: 'ok' } | (Wide & Tight)>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownComposedResultInputData['body']
    >().toEqualTypeOf<{ id: 'ok' } | (WideInput & Tight)>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownSameKindOutputResponses[200]['result']['data']
    >().toEqualTypeOf<{ kind: 'ok'; payload?: unknown } | { kind: 'ok' }>();
    expectTypeOf<
      UndefinedPropertyAnyAndUnknownSameKindInputData['body']
    >().toEqualTypeOf<{ kind: 'ok'; payload: unknown } | { kind: 'ok' }>();
  });

  it('round-trips optional output keys and required input keys', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.undefinedProperty.anyAndUnknown.output()).data?.result.data,
    ).toEqual({ id: '1' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.input({
          body: { id: '1', anything: 1, something: 'x' },
        })
      ).data?.result.data,
    ).toBe('1');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.wrapperOutput()).data?.result
        .data,
    ).toEqual({ shared: { id: '1' } });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.wrapperInput({
          body: { shared: { id: '1', anything: null } },
        })
      ).data?.result.data,
    ).toBe('1');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.dollarRef()).data?.result.data,
    ).toEqual({ id: '1', $ref: 'schema' });
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.mutualOutput()).data?.result
        .data,
    ).toEqual({ inner: {} });
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.relaxedUnionOutput()).data
        ?.result.data,
    ).toEqual({ id: 'ok' });
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.relaxedUnionWithPayload()).data
        ?.result.data,
    ).toEqual({ id: 'x' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.relaxedUnionInput({
          body: { id: 'ok' },
        })
      ).data?.result.data,
    ).toBe('ok');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.decoratedOutput()).data?.result
        .data,
    ).toEqual({ value: 'x' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.decoratedInput({
          body: { value: 'x' },
        })
      ).data?.result.data,
    ).toBe('string');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.decoratedUnionOutput()).data
        ?.result.data,
    ).toEqual({ value: 'x' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.decoratedUnionInput({
          body: { value: 'x' },
        })
      ).data?.result.data,
    ).toBe(true);
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.callableResultOutput()).data
        ?.result.data,
    ).toEqual({ id: 'ok' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.callableResultInput({
          body: { id: 'ok' },
        })
      ).data?.result.data,
    ).toBe('ok');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.recursiveChoiceOutput()).data
        ?.result.data,
    ).toEqual({
      id: 'root',
      choice: { id: 'ok', choice: { id: 'ok' } },
    });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.recursiveChoiceInput({
          body: { id: 'ok', choice: { id: 'ok' } },
        })
      ).data?.result.data,
    ).toBe('ok');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.composedResultOutput()).data
        ?.result.data,
    ).toEqual({ id: 'ok' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.composedResultInput({
          // Tight is closed, so (WideInput & Tight) is unsatisfiable; use the const branch.
          body: { id: 'ok' },
        })
      ).data?.result.data,
    ).toBe('ok');
    expect(
      (await sdk.undefinedProperty.anyAndUnknown.sameKindOutput()).data?.result
        .data,
    ).toEqual({ kind: 'ok' });
    expect(
      (
        await sdk.undefinedProperty.anyAndUnknown.sameKindInput({
          body: { kind: 'ok', payload: null },
        })
      ).data?.result.data,
    ).toBe('ok');
  });
});
