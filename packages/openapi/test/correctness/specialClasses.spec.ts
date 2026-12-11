/* oxlint-disable typescript/no-unsafe-function-type */
import type { AliasOptions } from 'vite';
import * as z from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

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
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ createdAt: z.date() }))
          .output(z.object({ createdAt: z.date() }))
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": { "createdAt": { "type": "string", "format": "date-time" } },
            "required": ["createdAt"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": { "createdAt": { "type": "string", "format": "date-time" } },
            "required": ["createdAt"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { createdAt: Date };
        output: { createdAt: Date };
      };
    }>();
  });

  it('infers a Date output property as a date-time string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          createdAt: new Date(),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "createdAt": { "type": "string", "format": "date-time" } },
            "required": ["createdAt"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { createdAt: Date };
      };
    }>();
  });

  it('documents Uint8Array as a binary string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): { data: Uint8Array } => ({
          data: new Uint8Array([1, 2, 3]),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "data": { "type": "string", "format": "binary" } },
            "required": ["data"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { data: Blob | File };
      };
    }>();
  });

  it('unwraps a Promise output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(async (): AsyncResult => ({
          data: 'async result',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "data": { "type": "string" } },
            "required": ["data"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { data: string };
      };
    }>();
  });

  it('drops function-valued and constructor properties', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): WithFunctions => ({
          id: 'with-functions',
          onEvent: () => undefined,
          optionalHook: (value) => value,
          ctor: class {
            x = 0;
          },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/WithFunctions" } },
        "#/components/schemas": {
          "WithFunctions": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { id: string };
      };
    }>();
  });

  it('treats Function, CallableFunction and NewableFunction as unserialisable', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): StandardFunctionInterfaces => ({
          id: 'standard-function-interfaces',
          handler: () => undefined,
          callable: () => undefined,
          newable: class {},
          optionalHandler: () => undefined,
          nullableHandler: null,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "$ref": "#/components/schemas/StandardFunctionInterfaces" },
        },
        "#/components/schemas": {
          "StandardFunctionInterfaces": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { id: string };
      };
    }>();
  });

  it('drops a property that is only ever a function or null', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): NullableFunction => ({
          id: 'nullable-function',
          hook: null,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/NullableFunction" } },
        "#/components/schemas": {
          "NullableFunction": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { id: string };
      };
    }>();
  });

  it('drops the callable member of a mixed union', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): FunctionUnion => ({
          id: 'function-union',
          value: { label: 'x' },
          inline: { label: 'y' },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/FunctionUnion" } },
        "#/components/schemas": {
          "FunctionUnion": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "value": {
                "oneOf": [
                  { "$ref": "#/components/schemas/FunctionUnionTarget" },
                  { "type": "null" },
                ],
              },
              "inline": { "$ref": "#/components/schemas/FunctionUnionTarget" },
            },
            "required": ["id"],
            "additionalProperties": false,
          },
          "FunctionUnionTarget": {
            "type": "object",
            "properties": { "label": { "type": "string" } },
            "required": ["label"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          id: string;
          value?: { label: string } | null;
          inline?: { label: string };
        };
      };
    }>();
  });

  it('collapses an object whose properties are all callable to a closed empty object', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): OnlyFunctions => ({
          run: () => undefined,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/OnlyFunctions" } },
        "#/components/schemas": {
          "OnlyFunctions": { "type": "object", "additionalProperties": false },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { [key: string]: never };
      };
    }>();
  });

  it('closes a third-party shape whose properties are all callable', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          () => ({}) as RootNodeModulesImportOutput,
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "$ref": "#/components/schemas/RootNodeModulesImportOutput" },
        },
        "#/components/schemas": {
          "RootNodeModulesImportOutput": {
            "type": "object",
            "properties": {
              "aliasOptions": {
                "oneOf": [
                  {
                    "type": "array",
                    "items": { "$ref": "#/components/schemas/Alias" },
                  },
                  {
                    "type": "object",
                    "additionalProperties": { "type": "string" },
                  },
                ],
              },
            },
            "required": ["aliasOptions"],
            "additionalProperties": false,
          },
          "Alias": {
            "type": "object",
            "properties": {
              "find": {
                "oneOf": [
                  { "type": "string" },
                  { "$ref": "#/components/schemas/RegExp" },
                ],
              },
              "replacement": { "type": "string" },
              "customResolver": {
                "oneOf": [
                  { "$ref": "#/components/schemas/ResolverObject" },
                  { "type": "null" },
                ],
              },
            },
            "required": ["find", "replacement"],
            "additionalProperties": false,
          },
          "RegExp": {
            "type": "object",
            "properties": {
              "source": { "type": "string" },
              "global": { "type": "boolean" },
              "ignoreCase": { "type": "boolean" },
              "multiline": { "type": "boolean" },
              "lastIndex": { "type": "number" },
              "flags": { "type": "string" },
              "sticky": { "type": "boolean" },
              "unicode": { "type": "boolean" },
              "dotAll": { "type": "boolean" },
              "hasIndices": { "type": "boolean" },
            },
            "required": [
              "source",
              "global",
              "ignoreCase",
              "multiline",
              "lastIndex",
              "flags",
              "sticky",
              "unicode",
              "dotAll",
              "hasIndices",
            ],
            "additionalProperties": false,
          },
          "ResolverObject": { "type": "object", "additionalProperties": false },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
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
      };
    }>();
  });

  it('documents a function output as no data', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Function => () => undefined),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`{ "GET /procedure": {} }`);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: void;
      };
    }>();
  });

  it('keeps a callable intersection and its union branch serialised', async () => {
    type Decorated = (() => void) & { value: unknown };
    type DecoratedUnion = Decorated | { kind: 'other' };
    const doc = await generateOpenApiDoc(
      t.router({
        decoratedOutput: baseProcedure.query((): Decorated =>
          Object.assign(() => undefined, {
            value: undefined,
            toJSON: () => ({ value: 'x' }),
          }),
        ),
        decoratedInput: baseProcedure
          .input(z.custom<Decorated>())
          .mutation(({ input }) => typeof input.value),
        decoratedUnionOutput: baseProcedure.query((): DecoratedUnion =>
          Object.assign(() => undefined, {
            value: undefined,
            toJSON: () => ({ value: 'x' }),
          }),
        ),
        decoratedUnionInput: baseProcedure
          .input(z.custom<DecoratedUnion>())
          .mutation(({ input }) => 'value' in input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /decoratedOutput": {
          "output": {
            "type": "object",
            "properties": { "value": {} },
            "additionalProperties": false,
          },
        },
        "POST /decoratedInput": {
          "input": {
            "type": "object",
            "properties": { "value": {} },
            "required": ["value"],
            "additionalProperties": false,
          },
          "output": {
            "type": "string",
            "enum": [
              "bigint",
              "boolean",
              "function",
              "number",
              "object",
              "string",
              "symbol",
              "undefined",
            ],
          },
        },
        "GET /decoratedUnionOutput": {
          "output": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "kind": { "type": "string", "const": "other" } },
                "required": ["kind"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "value": {} },
                "additionalProperties": false,
              },
            ],
          },
        },
        "POST /decoratedUnionInput": {
          "input": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "kind": { "type": "string", "const": "other" } },
                "required": ["kind"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "value": {} },
                "required": ["value"],
                "additionalProperties": false,
              },
            ],
          },
          "output": { "type": "boolean" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      decoratedOutput: { input: void; output: { value?: unknown } };
      decoratedInput: {
        input: { value: unknown };
        output:
          | 'string'
          | 'number'
          | 'bigint'
          | 'boolean'
          | 'symbol'
          | 'undefined'
          | 'object'
          | 'function';
      };
      decoratedUnionOutput: {
        input: void;
        output: { kind: 'other' } | { value?: unknown };
      };
      decoratedUnionInput: {
        input: { kind: 'other' } | { value: unknown };
        output: boolean;
      };
    }>();
  });
});
