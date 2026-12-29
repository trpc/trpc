import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

class Money {
  constructor(public cents: number) {}
  toJSON() {
    return (this.cents / 100).toFixed(2);
  }
}

class Ping {
  toJSON(): Pong {
    return new Pong();
  }
}

class Pong {
  toJSON(): Ping {
    return new Ping();
  }
}

class Wrapper {
  constructor(public items: unknown[]) {}
  toJSON(): { items: Array<string | undefined> } {
    return { items: ['a', undefined] };
  }
}

type Holder = { value: Wrapper };

class MaybeString {
  constructor(public value?: string) {}
  toJSON(): string | undefined {
    return this.value;
  }
}

class Omitted {
  toJSON(): undefined {
    return undefined;
  }
}

type BrandedMoney = Money & { __brand: 'Money' };

class SelfReturning {
  constructor(public count: number) {}
  toJSON(): this {
    return this;
  }
}

class Timestamped {
  constructor(public at: Date) {}
  toJSON(): { at: Date } {
    return { at: this.at };
  }
}

class Box<T> {
  constructor(public value: T) {}
  toJSON(): T {
    return this.value;
  }
}

class Envelope {
  constructor(public raw: string) {}
  toJSON(): { payload: unknown } {
    return { payload: this.raw };
  }
}

type EnvelopeHolder = { value: Envelope };

describe('toJSON()', () => {
  it('describes a URL as the string its toJSON() returns', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => new URL('https://trpc.io/docs')),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: string };
    }>();
  });

  it('describes a class property as what its toJSON() returns', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({ price: new Money(1999) })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "price": { "type": "string" } },
            "required": ["price"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { price: string } };
    }>();
  });

  it('keeps an object without toJSON() unchanged', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({ cents: 1999 })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "cents": { "type": "number" } },
            "required": ["cents"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { cents: number } };
    }>();
  });

  it('accepts any object for a property whose toJSON() returns another toJSON() type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({ ping: new Ping() })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "ping": { "type": "object" } },
            "required": ["ping"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { ping: { [key: string]: unknown } } };
    }>();
  });

  it('accepts any object from a toJSON() that returns another toJSON() type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => new Ping()),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "object" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: unknown } };
    }>();
  });

  it('accepts any object for a union member whose toJSON() returns another toJSON() type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): Ping | number => new Ping()),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": ["number", "object"] } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: number | { [key: string]: unknown } };
    }>();
  });

  it('allows null array items that toJSON() adds only in the output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        holderInput: baseProcedure
          .input(z.custom<Holder>())
          .mutation(() => 'ok'),
        holderOutput: baseProcedure.query((): Holder => ({
          value: new Wrapper([]),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /holderInput": {
          "input": { "$ref": "#/components/schemas/Holder" },
          "output": { "type": "string" },
        },
        "GET /holderOutput": { "output": { "$ref": "#/components/schemas/Holder2" } },
        "#/components/schemas": {
          "Holder": {
            "type": "object",
            "properties": {
              "value": {
                "type": "object",
                "properties": {
                  "items": { "type": "array", "items": { "type": "string" } },
                },
                "required": ["items"],
                "additionalProperties": false,
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
          "Holder2": {
            "type": "object",
            "properties": {
              "value": {
                "type": "object",
                "properties": {
                  "items": { "type": "array", "items": { "type": ["string", "null"] } },
                },
                "required": ["items"],
                "additionalProperties": false,
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      holderInput: {
        input: { value: { items: Array<string> } };
        output: string;
      };
      holderOutput: {
        input: void;
        output: { value: { items: Array<string | null> } };
      };
    }>();
    await expect(doc).toGenerateHeyApiNamedTypes<{
      Holder: { value: { items: Array<string> } };
      Holder2: { value: { items: Array<string | null> } };
    }>();
  });

  it('makes a property optional when its toJSON() can return undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          label: 'a',
          value: new MaybeString(),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "label": { "type": "string" }, "value": { "type": "string" } },
            "required": ["label"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { label: string; value?: string } };
    }>();
  });

  it('makes array items nullable when their toJSON() can return undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => [
          new MaybeString('a'),
          new MaybeString(),
        ]),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "type": "array", "items": { "type": ["string", "null"] } },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: Array<string | null> };
    }>();
  });

  it('makes a property optional and unconstrained when its toJSON() returns undefined', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          label: 'a',
          hidden: new Omitted(),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "label": { "type": "string" }, "hidden": {} },
            "required": ["label"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { label: string; hidden?: unknown } };
    }>();
  });

  it('applies toJSON() to a branded class intersection instead of emitting allOf', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): BrandedMoney => new Money(1999) as BrandedMoney,
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: string };
    }>();
  });

  it('applies toJSON() to an input as well as an output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.custom<{ u: URL }>())
          .mutation(({ input }) => String(input.u)),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": { "u": { "type": "string" } },
            "required": ["u"],
            "additionalProperties": false,
          },
          "output": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: { u: string }; output: string };
    }>();
  });

  it('describes the fields of a class whose toJSON() returns this', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => new SelfReturning(3)),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "output": { "$ref": "#/components/schemas/SelfReturning" } },
        "#/components/schemas": {
          "SelfReturning": {
            "type": "object",
            "properties": { "count": { "type": "number" } },
            "required": ["count"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { count: number } };
    }>();
  });

  it('describes a Date that toJSON() returns in an object as a date-time string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          () => new Timestamped(new Date('2025-06-15T10:00:00.000Z')),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "at": { "type": "string", "format": "date-time" } },
            "required": ["at"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { at: Date } };
    }>();
  });

  it('accepts any object from a generic toJSON() that returns its type parameter', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          () => new Box(new Date('2025-06-15T10:00:00.000Z')),
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "object" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { [key: string]: unknown } };
    }>();
  });

  it('leaves an unknown property of a toJSON() result optional only in the output', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        holderInput: baseProcedure
          .input(z.custom<EnvelopeHolder>())
          .mutation(() => 'ok'),
        holderOutput: baseProcedure.query((): EnvelopeHolder => ({
          value: new Envelope('a'),
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /holderInput": {
          "input": { "$ref": "#/components/schemas/EnvelopeHolderInput" },
          "output": { "type": "string" },
        },
        "GET /holderOutput": { "output": { "$ref": "#/components/schemas/EnvelopeHolder" } },
        "#/components/schemas": {
          "EnvelopeHolderInput": {
            "type": "object",
            "properties": {
              "value": {
                "type": "object",
                "properties": { "payload": {} },
                "required": ["payload"],
                "additionalProperties": false,
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
          "EnvelopeHolder": {
            "type": "object",
            "properties": {
              "value": {
                "type": "object",
                "properties": { "payload": {} },
                "additionalProperties": false,
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      holderInput: {
        input: { value: { payload: unknown } };
        output: string;
      };
      holderOutput: {
        input: void;
        output: { value: { payload?: unknown } };
      };
    }>();
  });

  it('reads toJSON() before the elements of a class that extends an array', async () => {
    class Slots extends Array<string> {
      toJSON(): (string | undefined)[] {
        return [undefined, ...this];
      }
    }
    interface Day {
      slots: Slots;
    }
    class Cells extends Array<string> {
      toJSON(): { value: unknown }[] {
        return this.map((value) => ({ value }));
      }
    }
    interface Row {
      cells: Cells;
    }
    const doc = await generateOpenApiDoc(
      t.router({
        day: baseProcedure
          .input((value) => value as Day)
          .query(({ input }) => input),
        row: baseProcedure
          .input((value) => value as Row)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /day": {
          "input": { "$ref": "#/components/schemas/Day" },
          "output": { "$ref": "#/components/schemas/Day2" },
        },
        "GET /row": {
          "input": { "$ref": "#/components/schemas/RowInput" },
          "output": { "$ref": "#/components/schemas/Row" },
        },
        "#/components/schemas": {
          "Day": {
            "type": "object",
            "properties": { "slots": { "type": "array", "items": { "type": "string" } } },
            "required": ["slots"],
            "additionalProperties": false,
          },
          "Day2": {
            "type": "object",
            "properties": {
              "slots": { "type": "array", "items": { "type": ["string", "null"] } },
            },
            "required": ["slots"],
            "additionalProperties": false,
          },
          "RowInput": {
            "type": "object",
            "properties": {
              "cells": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "value": {} },
                  "required": ["value"],
                  "additionalProperties": false,
                },
              },
            },
            "required": ["cells"],
            "additionalProperties": false,
          },
          "Row": {
            "type": "object",
            "properties": {
              "cells": {
                "type": "array",
                "items": {
                  "type": "object",
                  "properties": { "value": {} },
                  "additionalProperties": false,
                },
              },
            },
            "required": ["cells"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      day: {
        input: { slots: Array<string> };
        output: { slots: Array<string | null> };
      };
      row: {
        input: { cells: Array<{ value: unknown }> };
        output: { cells: Array<{ value?: unknown }> };
      };
    }>();
  });
});
