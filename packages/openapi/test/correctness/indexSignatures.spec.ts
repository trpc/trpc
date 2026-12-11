import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

const NUMBER_KEY =
  '^(?:NaN|0|-?(?:Infinity|0\\.0{0,5}[1-9](?:\\d*[1-9])?|[1-9]\\d{0,20}(?:\\.\\d*[1-9])?|[1-9](?:\\.\\d*[1-9])?e(?:\\+(?:2[1-9]|[3-9]\\d|[1-3]\\d\\d)|-(?:[7-9]|[1-9]\\d\\d?))))$';
const USER_KEY = '^(?:user_(?:[\\s\\S]*))$';

interface NumberOrPrefixed {
  [id: number]: string;
  [key: `user_${string}`]: number;
}

interface IndexSignatureNamed {
  name: string;
}

interface NumericTree {
  [id: number]: NumericTree;
}

interface StringTree {
  [key: string]: StringTree;
}

type JsonNumericTree = { [key: string]: JsonNumericTree };

describe('index signatures', () => {
  it('keeps the value type of a number index signature', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Record<number, string> => ({
          1: 'one',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string } };
    }>();
  });

  it('keeps the value type of a template literal index signature', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<`user_${string}`, number> => ({ user_1: 1 }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": { "^(?:user_(?:[\\\\s\\\\S]*))$": { "type": "number" } },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: number } };
    }>();
  });

  it('allows number keys beside named properties', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { name: string; [id: number]: boolean } => ({
            name: 'a',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { name: string; [key: string]: boolean | string };
      };
    }>();
  });

  it('ties each non-string index signature to its own value type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): NumberOrPrefixed => ({
          1: 'one',
          user_a: 1,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
              "^(?:user_(?:[\\\\s\\\\S]*))$": { "type": "number" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: number | string } };
    }>();
  });

  it('escapes the text of a template literal key', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Record<`v1.${number}`, string> => ({
          'v1.2': 'b',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:v1\\\\.(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?)))))$": { "type": "string" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string } };
    }>();

    const versionPattern = new RegExp(
      '^(?:v1\\.(?:NaN|0|-?(?:Infinity|0\\.0{0,5}[1-9](?:\\d*[1-9])?|[1-9]\\d{0,20}(?:\\.\\d*[1-9])?|[1-9](?:\\.\\d*[1-9])?e(?:\\+(?:2[1-9]|[3-9]\\d|[1-3]\\d\\d)|-(?:[7-9]|[1-9]\\d\\d?)))))$',
      'u',
    );
    expect(versionPattern.test('v1.2')).toBe(true);
    expect(versionPattern.test('v1x2')).toBe(false);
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
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<Uppercase<string>, number> => ({ A: 1 }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "type": "object", "additionalProperties": { "type": "number" } },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: number } };
    }>();
  });

  it('keeps number keys when a closed member comes last in an intersection', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<number, boolean> & { name: string } => ({
            name: 'a',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { name: string; [key: string]: boolean | string };
      };
    }>();
  });

  it('keeps the other keys open when a string index signature comes before a number one', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { [k: string]: string | boolean } & { [k: number]: boolean } => ({
            a: 's',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
            },
            "additionalProperties": { "type": ["string", "boolean"] },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string | boolean } };
    }>();
  });

  it('keeps the other keys open when a number index signature comes before a string one', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { [k: number]: boolean } & { [k: string]: string | boolean } => ({
            a: 's',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
            },
            "additionalProperties": { "type": ["string", "boolean"] },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string | boolean } };
    }>();
  });

  it('keeps the other keys open when an unknown record comes before a number record', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<string, unknown> & Record<number, string> => ({
            a: 1,
            1: 'x',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": {},
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: unknown } };
    }>();
  });

  it('keeps the other keys open when a number record comes before an unknown record', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<number, string> & Record<string, unknown> => ({
            a: 1,
            1: 'x',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": {},
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: unknown } };
    }>();
  });

  it('keeps the other keys open when a key type with no regex comes before a number record', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<Uppercase<string>, number> & Record<number, string> => ({
            A: 1,
            1: 'x',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": { "type": "number" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: number | string } };
    }>();
  });

  it('keeps the other keys open when a number record comes before a key type with no regex', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<number, string> & Record<Uppercase<string>, number> => ({
            A: 1,
            1: 'x',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": { "type": "number" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: number | string } };
    }>();
  });

  it('leaves a number record open before a $ref member', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<number, boolean> & IndexSignatureNamed => ({ name: 'a' }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "allOf": [
              {
                "type": "object",
                "patternProperties": {
                  "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
                },
              },
              { "$ref": "#/components/schemas/IndexSignatureNamed" },
            ],
          },
        },
        "#/components/schemas": {
          "IndexSignatureNamed": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { [key: string]: unknown } & IndexSignatureNamed;
      };
    }>();
  });

  it('leaves a number record open after a $ref member', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): IndexSignatureNamed & Record<number, boolean> => ({ name: 'a' }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "allOf": [
              { "$ref": "#/components/schemas/IndexSignatureNamed" },
              {
                "type": "object",
                "patternProperties": {
                  "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
                },
              },
            ],
          },
        },
        "#/components/schemas": {
          "IndexSignatureNamed": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: IndexSignatureNamed & { [key: string]: unknown };
      };
    }>();
  });

  it('drops the value type of a key type with no regex before a $ref member', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<Uppercase<string>, number> & IndexSignatureNamed => ({
            name: 'a',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "allOf": [
              { "type": "object" },
              { "$ref": "#/components/schemas/IndexSignatureNamed" },
            ],
          },
        },
        "#/components/schemas": {
          "IndexSignatureNamed": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { [key: string]: unknown } & IndexSignatureNamed;
      };
    }>();
  });

  it('drops the value type of a key type with no regex after a $ref member', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): IndexSignatureNamed & Record<Uppercase<string>, number> => ({
            name: 'a',
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "allOf": [
              { "$ref": "#/components/schemas/IndexSignatureNamed" },
              { "type": "object" },
            ],
          },
        },
        "#/components/schemas": {
          "IndexSignatureNamed": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: IndexSignatureNamed & { [key: string]: unknown };
      };
    }>();
  });

  it('does not let a key type with no regex narrow a string record before it', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<string, string | number> &
            Record<Uppercase<string>, number> => ({ a: 's', A: 1 }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "additionalProperties": { "type": ["string", "number"] },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string | number } };
    }>();
  });

  it('does not let a key type with no regex narrow a string record after it', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<Uppercase<string>, number> &
            Record<string, string | number> => ({ a: 's', A: 1 }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "additionalProperties": { "type": ["string", "number"] },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string | number } };
    }>();
  });

  it('does not let a key type with no regex narrow another key type with no regex', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<Uppercase<string>, number> &
            Record<Lowercase<string>, string> => ({ A: 1, a: 's' }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "additionalProperties": { "anyOf": [{ "type": "number" }, { "type": "string" }] },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: number | string } };
    }>();
  });

  it('leaves a zero-padded named property that is not a number name to its own type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { '01': string; [id: number]: boolean } => ({
            '01': 'label',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "01": { "type": "string" } },
            "required": ["01"],
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    expect(new RegExp(NUMBER_KEY, 'u').test('01')).toBe(false);
  });

  it.fails('types a zero-padded named property beside a number index signature (known failure: hey-api writes the "01" key as 1)', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { '01': string; [id: number]: boolean } => ({
            '01': 'label',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { '01': string; [key: string]: boolean | string };
      };
    }>();
  });

  it('leaves an exponent named property that is not a number name to its own type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): { '1e+1': string; [id: number]: boolean } => ({
            '1e+1': 'label',
            1: true,
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "1e+1": { "type": "string" } },
            "required": ["1e+1"],
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "boolean" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { '1e+1': string; [key: string]: boolean | string };
      };
    }>();
    expect(new RegExp(NUMBER_KEY, 'u').test('1e+1')).toBe(false);
  });

  it('gives a key both value types when two records share its pattern', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): Record<number, { a: string }> &
            Record<number, { b: number }> => ({
            1: { a: 'x', b: 1 },
          }),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": {
                "type": "object",
                "properties": { "a": { "type": "string" }, "b": { "type": "number" } },
                "required": ["a", "b"],
                "additionalProperties": false,
              },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { [key: string]: { a: string; b: number } };
      };
    }>();
  });

  it('keeps a string index signature unchanged', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Record<string, string> => ({
          a: 'b',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "type": "object", "additionalProperties": { "type": "string" } },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: string } };
    }>();
  });

  it('keeps the value type of a nested z.record input with number keys', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ scores: z.record(z.number(), z.string()) }))
          .mutation(({ input }) => input.scores),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "scores": {
                "type": "object",
                "patternProperties": {
                  "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
                },
                "additionalProperties": false,
              },
            },
            "required": ["scores"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { scores: { [key: string]: string } };
        output: { [key: string]: string };
      };
    }>();
  });

  it('keeps the value type of a top-level z.record input with number keys', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.record(z.number(), z.string()))
          .mutation(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "type": "string" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { [key: string]: string };
        output: { [key: string]: string };
      };
    }>();
  });

  it('refers back to a recursive number index signature value', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): NumericTree => ({ 1: {} })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/NumericTree" } },
        "#/components/schemas": {
          "NumericTree": {
            "type": "object",
            "patternProperties": {
              "^(?:NaN|0|-?(?:Infinity|0\\\\.0{0,5}[1-9](?:\\\\d*[1-9])?|[1-9]\\\\d{0,20}(?:\\\\.\\\\d*[1-9])?|[1-9](?:\\\\.\\\\d*[1-9])?e(?:\\\\+(?:2[1-9]|[3-9]\\\\d|[1-3]\\\\d\\\\d)|-(?:[7-9]|[1-9]\\\\d\\\\d?))))$": { "$ref": "#/components/schemas/NumericTree" },
            },
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: JsonNumericTree };
    }>();
  });

  it('refers back to a recursive string index signature value', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): StringTree => ({ a: {} })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/StringTree" } },
        "#/components/schemas": {
          "StringTree": {
            "type": "object",
            "additionalProperties": { "$ref": "#/components/schemas/StringTree" },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: StringTree };
    }>();
  });

  it('matches every key String(n) gives, and rejects common other spellings', () => {
    const numberKey = new RegExp(NUMBER_KEY, 'u');
    const small = [0, -0, 1, -1.5, 0.1, 1e-6, 1e-7, -2.5e-8, Number.MIN_VALUE];
    const large = [1e20, 1e21, 1e100, Number.MAX_VALUE, Infinity, -Infinity];
    for (const n of [...small, ...large, NaN]) {
      expect(numberKey.test(String(n))).toBe(true);
    }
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
