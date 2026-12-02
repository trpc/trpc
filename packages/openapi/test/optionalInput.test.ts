import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import type { Document } from '../src/types';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  OptionalInputNullableData,
  OptionalInputNullishOutputResponses,
  OptionalInputOptionalData,
  OptionalInputOptionalOutputResponses,
  OptionalInputRequiredData,
  OptionalInputRequiredOutputResponses,
  OptionalInputVoidUnionData,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import {
  getRequestBody,
  requireProperty,
  requireResponseSchema,
  requireSchemaObject,
} from './types';

const routersDir = path.resolve(__dirname, 'routers');
const optionalInputRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);

const getDoc = memoize(() =>
  generateOpenAPIDocument(optionalInputRouterPath, {
    exportName: 'EdgeCaseRouter',
    title: 'Optional Input API',
    version: '1.0.0',
  }),
);

function getResultObject(doc: Document, procPath: string) {
  const envelope = requireSchemaObject(
    requireResponseSchema({ doc, procPath }),
    doc,
  );
  return requireSchemaObject(requireProperty(envelope, 'result'), doc);
}

describe('generateOpenAPIDocument optional procedure input', () => {
  it('does not require the body of a mutation whose input is optional', async () => {
    const doc = await getDoc();
    // A client may omit the input; it then sends no body at all.
    expect(getRequestBody(doc, 'optionalInput.optional')?.required).toBe(false);
  });

  it('does not require the body of a mutation whose input is nullish', async () => {
    const doc = await getDoc();
    expect(getRequestBody(doc, 'optionalInput.nullish')?.required).toBe(false);
  });

  it('does not require the body of a mutation whose input is any', async () => {
    const doc = await getDoc();
    // `any` accepts `undefined` without an explicit `undefined` union member.
    expect(getRequestBody(doc, 'optionalInput.any')?.required).toBe(false);
  });

  it('does not require the body of a mutation whose input is unknown', async () => {
    const doc = await getDoc();
    // `unknown` accepts `undefined` without an explicit `undefined` union member.
    expect(getRequestBody(doc, 'optionalInput.unknown')?.required).toBe(false);
  });

  it('still requires the body of a mutation whose input is not optional', async () => {
    const doc = await getDoc();
    expect(getRequestBody(doc, 'optionalInput.required')?.required).toBe(true);
  });

  it('does not require the body of a mutation whose input is a union with void', async () => {
    const doc = await getDoc();
    // `void` is `undefined` as far as the wire is concerned.
    expect(getRequestBody(doc, 'optionalInput.voidUnion')?.required).toBe(
      false,
    );
  });

  it('still requires the body of a mutation whose input only accepts null', async () => {
    const doc = await getDoc();
    // `null` is sent as a body, so only `undefined` can make the input optional.
    expect(getRequestBody(doc, 'optionalInput.nullable')?.required).toBe(true);
  });
});

describe('generateOpenAPIDocument optional procedure output', () => {
  it('does not require the data of a response whose output is optional', async () => {
    const doc = await getDoc();
    // JSON drops a property set to `undefined`, so a procedure that returns
    // nothing answers `{ "result": {} }`.
    expect(
      getResultObject(doc, 'optionalInput.optionalOutput').required,
    ).toBeUndefined();
  });

  it('does not require the data of a response whose output is nullish', async () => {
    const doc = await getDoc();
    expect(
      getResultObject(doc, 'optionalInput.nullishOutput').required,
    ).toBeUndefined();
  });

  it('still requires the data of a response whose output is not optional', async () => {
    const doc = await getDoc();
    expect(
      getResultObject(doc, 'optionalInput.requiredOutput').required,
    ).toEqual(['data']);
  });
});

describe('hey-api client for optional procedure input and output', () => {
  it('lets the caller omit the body only when the input accepts undefined', () => {
    expectTypeOf<undefined>().toExtend<OptionalInputOptionalData['body']>();
    expectTypeOf<undefined>().toExtend<OptionalInputVoidUnionData['body']>();
    expectTypeOf<undefined>().not.toExtend<OptionalInputRequiredData['body']>();
    expectTypeOf<undefined>().not.toExtend<OptionalInputNullableData['body']>();
    expectTypeOf<null>().toExtend<OptionalInputNullableData['body']>();
  });

  it('types the data of an optional output as optional', () => {
    expectTypeOf<
      OptionalInputOptionalOutputResponses[200]['result']
    >().toEqualTypeOf<{
      data?: string;
    }>();
    expectTypeOf<
      OptionalInputNullishOutputResponses[200]['result']
    >().toEqualTypeOf<{
      data?: string | null;
    }>();
    expectTypeOf<
      OptionalInputRequiredOutputResponses[200]['result']
    >().toEqualTypeOf<{
      data: string;
    }>();
  });

  it('round-trips mutations with a body through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.optionalInput.optional({ body: { name: 'Ann' } })).data?.result
        .data,
    ).toBe('Ann');
    expect(
      (await sdk.optionalInput.nullish({ body: { name: 'Ann' } })).data?.result
        .data,
    ).toBe('Ann');
    expect(
      (await sdk.optionalInput.nullable({ body: null })).data?.result.data,
    ).toBe('anonymous');
    expect(
      (await sdk.optionalInput.required({ body: { name: 'Ann' } })).data?.result
        .data,
    ).toBe('Ann');
    expect(
      (await sdk.optionalInput.voidUnion({ body: 'Ann' })).data?.result.data,
    ).toBe('Ann');
    expect((await sdk.optionalInput.any({ body: 1 })).data?.result.data).toBe(
      '1',
    );
    expect(
      (await sdk.optionalInput.unknown({ body: 1 })).data?.result.data,
    ).toBe('1');
  });

  it.fails.each([
    ['optional', 'anonymous'],
    ['nullish', 'anonymous'],
    ['voidUnion', 'anonymous'],
    ['any', 'undefined'],
    ['unknown', 'undefined'],
  ] as const)(
    'round-trips %s without a body through the generated client (the server answers 415 Missing content-type header)',
    async (procedure, expected) => {
      await using _server = await heyApiServerResource({
        router: EdgeCaseRouter,
        client,
      });
      const sdk = new Sdk({ client });

      expect((await sdk.optionalInput[procedure]()).data?.result.data).toBe(
        expected,
      );
    },
  );

  it('round-trips a response without data through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.optionalInput.optionalOutput()).data?.result,
    ).toStrictEqual({});
    expect(
      (await sdk.optionalInput.nullishOutput()).data?.result,
    ).toStrictEqual({});
    expect(
      (await sdk.optionalInput.requiredOutput()).data?.result,
    ).toStrictEqual({
      data: 'name',
    });
  });
});
