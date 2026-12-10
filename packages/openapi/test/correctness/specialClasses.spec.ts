/* oxlint-disable typescript/no-unsafe-function-type */
import type { AliasOptions } from 'vite';
import * as z from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type AsyncResult = Promise<{ data: string }>;

type WithFunctions = {
  id: string;
  onEvent: (value: string) => void;
  optionalHook?: (value: number) => number;
  ctor: new () => { x: number };
};

type StandardFunctionInterfaces = {
  id: string;
  handler: Function;
  callable: CallableFunction;
  newable: NewableFunction;
  optionalHandler?: Function;
  nullableHandler: Function | null;
};

type NullableFunction = {
  id: string;
  hook: (() => void) | null;
  maybeHook?: (() => void) | null;
};

type FunctionUnionTarget = {
  label: string;
};

type FunctionUnion = {
  id: string;
  value: Function | FunctionUnionTarget | null;
  inline: (() => void) | FunctionUnionTarget;
};

type OnlyFunctions = {
  run: () => void;
};

type RegExpShape = {
  source: string;
  global: boolean;
  ignoreCase: boolean;
  multiline: boolean;
  lastIndex: number;
  flags: string;
  sticky: boolean;
  unicode: boolean;
  dotAll: boolean;
  hasIndices: boolean;
};

type RootNodeModulesImportOutput = {
  aliasOptions: AliasOptions;
};

describe('special classes', () => {
  it('documents a zod date as a date-time string', async () => {
    const procedure = baseProcedure
      .input(z.object({ createdAt: z.date() }))
      .output(z.object({ createdAt: z.date() }))
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { createdAt: { type: 'string', format: 'date-time' } },
        required: ['createdAt'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { createdAt: { type: 'string', format: 'date-time' } },
        required: ['createdAt'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { createdAt: Date };
      output: { createdAt: Date };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a Date output property as a date-time string', async () => {
    const procedure = baseProcedure.query(() => ({
      createdAt: new Date(),
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { createdAt: { type: 'string', format: 'date-time' } },
        required: ['createdAt'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { createdAt: Date };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents Uint8Array as a binary string', async () => {
    const procedure = baseProcedure.query((): { data: Uint8Array } => ({
      data: new Uint8Array([1, 2, 3]),
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { data: { type: 'string', format: 'binary' } },
        required: ['data'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { data: Blob | File };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('unwraps a Promise output', async () => {
    const procedure = baseProcedure.query(async (): AsyncResult => ({
      data: 'async result',
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { data: { type: 'string' } },
        required: ['data'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { data: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('drops function-valued and constructor properties', async () => {
    const procedure = baseProcedure.query((): WithFunctions => ({
      id: 'with-functions',
      onEvent: () => undefined,
      optionalHook: (value) => value,
      ctor: class {
        x = 0;
      },
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/WithFunctions' },
      components: {
        WithFunctions: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { id: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('treats Function, CallableFunction and NewableFunction as unserialisable', async () => {
    const procedure = baseProcedure.query((): StandardFunctionInterfaces => ({
      id: 'standard-function-interfaces',
      handler: () => undefined,
      callable: () => undefined,
      newable: class {},
      optionalHandler: () => undefined,
      nullableHandler: null,
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/StandardFunctionInterfaces' },
      components: {
        StandardFunctionInterfaces: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { id: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('drops a property that is only ever a function or null', async () => {
    const procedure = baseProcedure.query((): NullableFunction => ({
      id: 'nullable-function',
      hook: null,
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/NullableFunction' },
      components: {
        NullableFunction: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { id: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('drops the callable member of a mixed union', async () => {
    const procedure = baseProcedure.query((): FunctionUnion => ({
      id: 'function-union',
      value: { label: 'x' },
      inline: { label: 'y' },
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/FunctionUnion' },
      components: {
        FunctionUnion: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            value: {
              oneOf: [
                { $ref: '#/components/schemas/FunctionUnionTarget' },
                { type: 'null' },
              ],
            },
            inline: { $ref: '#/components/schemas/FunctionUnionTarget' },
          },
          required: ['id'],
          additionalProperties: false,
        },
        FunctionUnionTarget: {
          type: 'object',
          properties: { label: { type: 'string' } },
          required: ['label'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        id: string;
        value?: { label: string } | null;
        inline?: { label: string };
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('collapses an object whose properties are all callable to a closed empty object', async () => {
    const procedure = baseProcedure.query((): OnlyFunctions => ({
      run: () => undefined,
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/OnlyFunctions' },
      components: {
        OnlyFunctions: { type: 'object', additionalProperties: false },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { [key: string]: never };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('closes a third-party shape whose properties are all callable', async () => {
    const procedure = baseProcedure.query(
      () => ({}) as RootNodeModulesImportOutput,
    );
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/RootNodeModulesImportOutput' },
      components: {
        RootNodeModulesImportOutput: {
          type: 'object',
          properties: {
            aliasOptions: {
              oneOf: [
                {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Alias' },
                },
                {
                  type: 'object',
                  additionalProperties: { type: 'string' },
                },
              ],
            },
          },
          required: ['aliasOptions'],
          additionalProperties: false,
        },
        Alias: {
          type: 'object',
          properties: {
            find: {
              oneOf: [
                { type: 'string' },
                { $ref: '#/components/schemas/RegExp' },
              ],
            },
            replacement: { type: 'string' },
            customResolver: {
              oneOf: [
                { $ref: '#/components/schemas/ResolverObject' },
                { type: 'null' },
              ],
            },
          },
          required: ['find', 'replacement'],
          additionalProperties: false,
        },
        RegExp: {
          type: 'object',
          properties: {
            source: { type: 'string' },
            global: { type: 'boolean' },
            ignoreCase: { type: 'boolean' },
            multiline: { type: 'boolean' },
            lastIndex: { type: 'number' },
            flags: { type: 'string' },
            sticky: { type: 'boolean' },
            unicode: { type: 'boolean' },
            dotAll: { type: 'boolean' },
            hasIndices: { type: 'boolean' },
          },
          required: [
            'source',
            'global',
            'ignoreCase',
            'multiline',
            'lastIndex',
            'flags',
            'sticky',
            'unicode',
            'dotAll',
            'hasIndices',
          ],
          additionalProperties: false,
        },
        ResolverObject: { type: 'object', additionalProperties: false },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        aliasOptions:
          | Array<{
              find: string | RegExpShape;
              replacement: string;
              customResolver?: { [key: string]: never } | null;
            }>
          | { [key: string]: string };
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a function output as no data', async () => {
    const procedure = baseProcedure.query((): Function => () => undefined);
    const openapi = makeOpenApi({});
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: void;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
