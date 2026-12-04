import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  TemplateLiteralBrandedResponses,
  TemplateLiteralEventNameResponses,
  TemplateLiteralUserIdResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import { requireEnvelopeDataSchema } from './types';
import { validateOpenApi } from './validateOpenApi';

const routersDir = path.resolve(__dirname, 'routers');
const templateLiteralRouterPath = path.resolve(
  routersDir,
  'edgeCaseRouter.router.ts',
);

describe('generateOpenAPIDocument template literal outputs', () => {
  const getDoc = memoize(() =>
    generateOpenAPIDocument(templateLiteralRouterPath, {
      exportName: 'EdgeCaseRouter',
      title: 'Template Literal API',
      version: '1.0.0',
    }),
  );

  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));

    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('documents a template literal output as a string in result.data', async () => {
    const doc = await getDoc();
    // `user_${string}` should serialise as { type: 'string' } so that
    // generated clients (Swagger UI, hey-api) keep the result.data field.
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'templateLiteral.userId' }),
    ).toEqual({
      type: 'string',
    });
  });

  it('documents a union of template literals as a string in result.data', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'templateLiteral.eventName' }),
    ).toEqual({
      type: 'string',
    });
  });

  it('strips brand objects from branded template literals', async () => {
    const doc = await getDoc();
    // Like branded plain strings, only the string itself reaches the schema.
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'templateLiteral.branded' }),
    ).toEqual({
      type: 'string',
    });
  });
});

describe('hey-api client for template literal outputs', () => {
  it('types template literal outputs as strings', () => {
    expectTypeOf<
      TemplateLiteralUserIdResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      TemplateLiteralEventNameResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      TemplateLiteralBrandedResponses[200]['result']['data']
    >().toEqualTypeOf<string>();
  });

  it('round-trips template literal values through the generated client', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.templateLiteral.userId()).data?.result.data).toBe(
      'user_42',
    );
    expect((await sdk.templateLiteral.eventName()).data?.result.data).toBe(
      'a_x',
    );
    expect((await sdk.templateLiteral.branded()).data?.result.data).toBe(
      'user_42',
    );
  });
});
