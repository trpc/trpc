/* oxlint-disable typescript/no-unsafe-function-type */
import * as path from 'node:path';
import type { AliasOptions } from 'vite';
import * as z from 'zod';
import { generateOpenAPIDocument } from '../../src/generate';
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

class Account {
  id = 'acc_1';
  #token = 'internal';
  constructor(public name: string) {}
  get label() {
    return `${this.id}: ${this.name}`;
  }
  get nickname() {
    return this.name;
  }
  set nickname(value: string) {
    this.name = value;
  }
}

type AccountLabel = Pick<Account, 'id' | 'label'>;

interface IAccount extends Account {
  plus: number;
}

const autoAccessorRouterPath = path.resolve(
  import.meta.dirname,
  '..',
  'fixtures',
  'autoAccessorRouter.ts',
);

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

  it('drops class private fields and accessors, which JSON does not send', async () => {
    expect(JSON.stringify(new Account('Ada'))).toBe(
      '{"name":"Ada","id":"acc_1"}',
    );
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          account: new Account('Ada'),
          literal: {
            get total() {
              return 1;
            },
          },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "account": { "$ref": "#/components/schemas/Account" },
              "literal": {
                "type": "object",
                "properties": { "total": { "type": "number" } },
                "required": ["total"],
                "additionalProperties": false,
              },
            },
            "required": ["account", "literal"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "Account": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "name": { "type": "string" } },
            "required": ["id", "name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          account: { id: string; name: string };
          literal: { total: number };
        };
      };
    }>();
  });

  it('keeps class getters picked into a mapped type, which may be a plain object', async () => {
    const label: AccountLabel = { id: 'acc_1', label: 'acc_1: Ada' };
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query(() => label) }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/AccountLabel" } },
        "#/components/schemas": {
          "AccountLabel": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "label": { "type": "string" } },
            "required": ["id", "label"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { id: string; label: string } };
    }>();
  });

  it('drops class private fields through an interface that extends the class', async () => {
    const account: IAccount = Object.assign(new Account('Ada'), { plus: 1 });
    const doc = await generateOpenApiDoc(
      t.router({ procedure: baseProcedure.query((): IAccount => account) }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/IAccount" } },
        "#/components/schemas": {
          "IAccount": {
            "type": "object",
            "properties": {
              "plus": { "type": "number" },
              "id": { "type": "string" },
              "name": { "type": "string" },
              "label": { "type": "string" },
              "nickname": { "type": "string" },
            },
            "required": ["plus", "id", "name", "label", "nickname"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          plus: number;
          id: string;
          name: string;
          label: string;
          nickname: string;
        };
      };
    }>();
  });

  it('drops class auto-accessors, which live on the prototype', async () => {
    const doc = await generateOpenAPIDocument(autoAccessorRouterPath);
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/Auto" } },
        "#/components/schemas": {
          "Auto": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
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
});
