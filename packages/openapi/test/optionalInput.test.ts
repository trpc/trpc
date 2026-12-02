import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import type { Document } from '../src/types';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/optionalInputRouter-heyapi/client.gen';
import { Sdk } from './routers/optionalInputRouter-heyapi/sdk.gen';
import type {
  NullableData,
  NullishOutputResponses,
  OptionalData,
  OptionalOutputResponses,
  RequiredData,
  RequiredOutputResponses,
  VoidUnionData,
} from './routers/optionalInputRouter-heyapi/types.gen';
import { OptionalInputRouter } from './routers/optionalInputRouter.router';
import {
  getRequestBody,
  requireProperty,
  requireResponseSchema,
  requireSchemaObject,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const optionalInputRouterPath = path.resolve(
  routersDir,
  'optionalInputRouter.router.ts',
);

const getDoc = memoize(() =>
  generateOpenAPIDocument(optionalInputRouterPath, {
    exportName: 'OptionalInputRouter',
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
  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const spec = JSON.stringify(doc, null, 2);
    const problems = await validateOpenApi(spec);

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('does not require the body of a mutation whose input is optional', async () => {
    const doc = await getDoc();
    // A client may omit the input; it then sends no body at all.
    expect(getRequestBody(doc, 'optional')?.required).toBe(false);
  });

  it('does not require the body of a mutation whose input is nullish', async () => {
    const doc = await getDoc();
    expect(getRequestBody(doc, 'nullish')?.required).toBe(false);
  });

  it('does not require the body of a mutation whose input is any', async () => {
    const doc = await getDoc();
    // `any` accepts `undefined` without an explicit `undefined` union member.
    expect(getRequestBody(doc, 'any')?.required).toBe(false);
  });

  it('does not require the body of a mutation whose input is unknown', async () => {
    const doc = await getDoc();
    // `unknown` accepts `undefined` without an explicit `undefined` union member.
    expect(getRequestBody(doc, 'unknown')?.required).toBe(false);
  });

  it('still requires the body of a mutation whose input is not optional', async () => {
    const doc = await getDoc();
    expect(getRequestBody(doc, 'required')?.required).toBe(true);
  });

  it('does not require the body of a mutation whose input is a union with void', async () => {
    const doc = await getDoc();
    // `void` is `undefined` as far as the wire is concerned.
    expect(getRequestBody(doc, 'voidUnion')?.required).toBe(false);
  });

  it('still requires the body of a mutation whose input only accepts null', async () => {
    const doc = await getDoc();
    // `null` is sent as a body, so only `undefined` can make the input optional.
    expect(getRequestBody(doc, 'nullable')?.required).toBe(true);
  });
});

describe('generateOpenAPIDocument optional procedure output', () => {
  it('does not require the data of a response whose output is optional', async () => {
    const doc = await getDoc();
    // JSON drops a property set to `undefined`, so a procedure that returns
    // nothing answers `{ "result": {} }`.
    expect(getResultObject(doc, 'optionalOutput').required).toBeUndefined();
  });

  it('does not require the data of a response whose output is nullish', async () => {
    const doc = await getDoc();
    expect(getResultObject(doc, 'nullishOutput').required).toBeUndefined();
  });

  it('still requires the data of a response whose output is not optional', async () => {
    const doc = await getDoc();
    expect(getResultObject(doc, 'requiredOutput').required).toEqual(['data']);
  });
});

describe('hey-api client for optional procedure input and output', () => {
  it('lets the caller omit the body only when the input accepts undefined', () => {
    expectTypeOf<undefined>().toExtend<OptionalData['body']>();
    expectTypeOf<undefined>().toExtend<VoidUnionData['body']>();
    expectTypeOf<undefined>().not.toExtend<RequiredData['body']>();
    expectTypeOf<undefined>().not.toExtend<NullableData['body']>();
    expectTypeOf<null>().toExtend<NullableData['body']>();
  });

  it('types the data of an optional output as optional', () => {
    expectTypeOf<OptionalOutputResponses[200]['result']>().toEqualTypeOf<{
      data?: string;
    }>();
    expectTypeOf<NullishOutputResponses[200]['result']>().toEqualTypeOf<{
      data?: string | null;
    }>();
    expectTypeOf<RequiredOutputResponses[200]['result']>().toEqualTypeOf<{
      data: string;
    }>();
  });

  it('round-trips mutations with a body through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: OptionalInputRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect(
      (await sdk.optional({ body: { name: 'Ann' } })).data?.result.data,
    ).toBe('Ann');
    expect(
      (await sdk.nullish({ body: { name: 'Ann' } })).data?.result.data,
    ).toBe('Ann');
    expect((await sdk.nullable({ body: null })).data?.result.data).toBe(
      'anonymous',
    );
    expect(
      (await sdk.required({ body: { name: 'Ann' } })).data?.result.data,
    ).toBe('Ann');
    expect((await sdk.voidUnion({ body: 'Ann' })).data?.result.data).toBe(
      'Ann',
    );
    expect((await sdk.any({ body: 1 })).data?.result.data).toBe('1');
    expect((await sdk.unknown({ body: 1 })).data?.result.data).toBe('1');
  });

  it.fails('round-trips mutations without a body through the generated client (the server answers 415 Missing content-type header)', async () => {
    await using _server = await heyApiServerResource({
      router: OptionalInputRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.optional()).data?.result.data).toBe('anonymous');
    expect((await sdk.nullish()).data?.result.data).toBe('anonymous');
    expect((await sdk.voidUnion()).data?.result.data).toBe('anonymous');
    expect((await sdk.any()).data?.result.data).toBe('undefined');
    expect((await sdk.unknown()).data?.result.data).toBe('undefined');
  });

  it('round-trips a response without data through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: OptionalInputRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.optionalOutput()).data?.result).toStrictEqual({});
    expect((await sdk.nullishOutput()).data?.result).toStrictEqual({});
    expect((await sdk.requiredOutput()).data?.result).toStrictEqual({
      data: 'name',
    });
  });
});
