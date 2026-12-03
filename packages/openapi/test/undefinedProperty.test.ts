import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  UserWithOptionalNickname,
  UserWithUndefinedNickname,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { requireOutputData } from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const undefinedPropertyRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);

describe('generateOpenAPIDocument properties that accept undefined', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(undefinedPropertyRouterPath, {
      exportName: 'EdgeCaseRouter',
      title: 'Undefined Property API',
      version: '1.0.0',
    }),
  );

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
