import { tracked } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('subscriptions', () => {
  it('documents an async generator as a GET event stream', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(async function* () {
          yield 1;
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "events": { "type": "number" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: number };
    }>();
  });

  it('prints the whole response of a subscription', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(async function* () {
          yield 'tick';
        }),
      }),
    );

    expect(
      JSON.stringify(
        doc.paths?.['/procedure']?.get?.responses?.['200'],
        null,
        2,
      ),
    ).toMatchInlineSnapshot(`
      "{
        "description": "A stream of server-sent events. Each value the subscription yields is an event without an \`event\` name, with the value as JSON in \`data\`. A value sent with \`tracked()\` also sets the event \`id\`. tRPC also sends \`connected\`, \`ping\`, \`restore-id\` and \`return\` events, and a \`serialized-error\` event whose \`data\` is the \`error\` object of the error response.",
        "content": {
          "text/event-stream": {
            "itemSchema": {
              "oneOf": [
                {
                  "type": "object",
                  "properties": {
                    "data": {
                      "type": "string",
                      "contentMediaType": "application/json",
                      "contentSchema": {
                        "type": "string"
                      }
                    },
                    "id": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "data"
                  ],
                  "not": {
                    "required": [
                      "event"
                    ]
                  }
                },
                {
                  "type": "object",
                  "properties": {
                    "event": {
                      "enum": [
                        "connected",
                        "ping",
                        "restore-id",
                        "return",
                        "serialized-error"
                      ]
                    },
                    "id": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "event"
                  ]
                }
              ]
            }
          }
        }
      }"
    `);
  });

  it('takes the input as a query parameter', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ channel: z.string() }))
          .subscription(async function* ({ input }) {
            yield input.channel;
          }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": { "channel": { "type": "string" } },
            "required": ["channel"],
            "additionalProperties": false,
          },
          "events": { "type": "string" },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: { channel: string }; output: string };
    }>();
  });

  it('describes a tracked event by its data, without the id', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(async function* () {
          yield tracked('1', { text: 'hello' });
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "events": {
            "type": "object",
            "properties": { "text": { "type": "string" } },
            "required": ["text"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { text: string } };
    }>();
  });

  it('unwraps only the tracked members of mixed yields', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(async function* () {
          yield tracked('1', { text: 'hello' });
          yield { typing: 'alice' };
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "events": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "text": { "type": "string" } },
                "required": ["text"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "typing": { "type": "string" } },
                "required": ["typing"],
                "additionalProperties": false,
              },
            ],
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { text: string } | { typing: string };
      };
    }>();
  });

  it('leaves the content schema out when a tracked value is unknown', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(async function* () {
          yield tracked('1', JSON.parse('1') as unknown);
          yield 'done';
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`{ "GET /procedure": { "events": {} } }`);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: unknown };
    }>();
  });

  it('refers to a named yield type as a component', async () => {
    interface Message {
      text: string;
    }
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(
          async function* (): AsyncGenerator<Message> {
            yield { text: 'hello' };
          },
        ),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "events": { "$ref": "#/components/schemas/Message" } },
        "#/components/schemas": {
          "Message": {
            "type": "object",
            "properties": { "text": { "type": "string" } },
            "required": ["text"],
            "additionalProperties": false,
          },
        },
      }
    `);
    expect(Object.keys(doc.components?.schemas ?? {})).not.toContain(
      'AsyncIterable',
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: Message };
    }>();
  });

  it('describes a Date in an event as a date-time string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(async function* () {
          yield { at: new Date() };
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "events": {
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

  it('documents the values of a legacy observable', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(() =>
          observable<number>((emit) => {
            emit.next(1);
          }),
        ),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "events": { "type": "number" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: number };
    }>();
  });

  it('documents a subscription in a nested router', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        post: t.router({
          onAdd: baseProcedure.subscription(async function* () {
            yield 'added';
          }),
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /post.onAdd": { "events": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      'post.onAdd': { input: void; output: string };
    }>();
  });

  it('merges the events of a resolver that returns one of two generators', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.boolean())
          .subscription(({ input }) => {
            async function* counts() {
              yield tracked('1', { count: 1 });
            }
            async function* names() {
              yield { name: 'alice' };
            }
            return input ? counts() : names();
          }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": { "type": "boolean" },
          "events": {
            "oneOf": [
              {
                "type": "object",
                "properties": { "count": { "type": "number" } },
                "required": ["count"],
                "additionalProperties": false,
              },
              {
                "type": "object",
                "properties": { "name": { "type": "string" } },
                "required": ["name"],
                "additionalProperties": false,
              },
            ],
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: boolean;
        output: { count: number } | { name: string };
      };
    }>();
  });

  it('keeps a user type named TrackedData whole', async () => {
    interface TrackedData<T> {
      id: string;
      data: T;
    }
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.subscription(
          async function* (): AsyncGenerator<TrackedData<number>> {
            yield { id: '1', data: 1 };
          },
        ),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "events": { "$ref": "#/components/schemas/TrackedData" } },
        "#/components/schemas": {
          "TrackedData": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "data": { "type": "number" } },
            "required": ["id", "data"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: TrackedData<number> };
    }>();
  });
});
