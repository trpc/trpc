import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('streams', () => {
  it('documents an async generator query as a JSONL batch of one', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(async function* () {
          yield 'tick';
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "lines": [{ "const": 0 }, { "type": "string" }] },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: 0 | string };
    }>();
  });

  it('gets no response type from hey-api, which does not read JSON lines', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(async function* () {
          yield 'tick';
        }),
      }),
    );

    await expect(doc).toGenerateHeyApiNamedTypes<{
      ProcedureResponses: { 200: unknown };
    }>();
  });

  it('prints the whole operation of a stream', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.input(z.string()).query(async function* ({
          input,
        }) {
          yield input;
        }),
      }),
    );

    expect(JSON.stringify(doc.paths?.['/procedure'], null, 2))
      .toMatchInlineSnapshot(`
        "{
          "get": {
            "operationId": "procedure",
            "tags": [
              "procedure"
            ],
            "responses": {
              "200": {
                "description": "A stream of JSON lines, as \`httpBatchStreamLink\` reads it. The first line is an object with the call under \`\\"0\\"\`. Each later line is a chunk \`[chunkId, status, value]\` that settles a promise or an async iterable an earlier line announced. A value is \`[[data], ...references]\`, and \`[]\` in place of \`[data]\` means \`undefined\`. A reference \`[key, type, chunkId]\` says that chunk \`chunkId\` fills the property \`key\` of \`data\`, or \`data\` itself when \`key\` is \`null\`; until then that place holds \`0\`. Type \`0\` is a promise: status \`0\` carries its value and status \`1\` the error object. Type \`1\` is an async iterable: status \`1\` carries a yielded value, status \`0\` the returned value and ends it, and status \`2\` carries the error object. The server sends this body with the \`content-type\` set in \`jsonl.contentType\`, which is \`application/json\` unless you change it.",
                "content": {
                  "application/jsonl": {
                    "itemSchema": {
                      "oneOf": [
                        {
                          "type": "object",
                          "properties": {
                            "0": {
                              "type": "array",
                              "prefixItems": [
                                {
                                  "type": "array",
                                  "items": {
                                    "const": 0
                                  },
                                  "maxItems": 1
                                }
                              ],
                              "items": {
                                "type": "array",
                                "prefixItems": [
                                  {
                                    "type": [
                                      "string",
                                      "integer",
                                      "null"
                                    ]
                                  },
                                  {
                                    "enum": [
                                      0,
                                      1
                                    ]
                                  },
                                  {
                                    "type": "integer"
                                  }
                                ],
                                "items": false,
                                "minItems": 3
                              },
                              "minItems": 1
                            }
                          },
                          "required": [
                            "0"
                          ],
                          "additionalProperties": false
                        },
                        {
                          "type": "array",
                          "prefixItems": [
                            {
                              "type": "integer"
                            },
                            {
                              "enum": [
                                0,
                                1,
                                2
                              ]
                            },
                            {
                              "anyOf": [
                                {
                                  "type": "array",
                                  "prefixItems": [
                                    {
                                      "type": "array",
                                      "items": {
                                        "anyOf": [
                                          {
                                            "type": "object",
                                            "properties": {
                                              "result": {
                                                "const": 0
                                              }
                                            },
                                            "required": [
                                              "result"
                                            ],
                                            "additionalProperties": false
                                          },
                                          {
                                            "type": "object",
                                            "properties": {
                                              "data": {
                                                "const": 0
                                              }
                                            },
                                            "required": [
                                              "data"
                                            ],
                                            "additionalProperties": false
                                          },
                                          {
                                            "type": "object",
                                            "properties": {
                                              "error": {
                                                "$ref": "#/components/schemas/DefaultErrorShape"
                                              }
                                            },
                                            "required": [
                                              "error"
                                            ],
                                            "additionalProperties": false
                                          },
                                          {
                                            "const": 0
                                          },
                                          {
                                            "type": "string"
                                          }
                                        ]
                                      },
                                      "maxItems": 1
                                    }
                                  ],
                                  "items": {
                                    "type": "array",
                                    "prefixItems": [
                                      {
                                        "type": [
                                          "string",
                                          "integer",
                                          "null"
                                        ]
                                      },
                                      {
                                        "enum": [
                                          0,
                                          1
                                        ]
                                      },
                                      {
                                        "type": "integer"
                                      }
                                    ],
                                    "items": false,
                                    "minItems": 3
                                  },
                                  "minItems": 1
                                },
                                {
                                  "$ref": "#/components/schemas/DefaultErrorShape"
                                }
                              ]
                            }
                          ],
                          "items": false,
                          "minItems": 3
                        }
                      ]
                    }
                  }
                }
              },
              "default": {
                "$ref": "#/components/responses/Error"
              }
            },
            "parameters": [
              {
                "name": "batch",
                "in": "query",
                "required": true,
                "schema": {
                  "type": "integer",
                  "const": 1
                }
              },
              {
                "name": "input",
                "in": "query",
                "required": true,
                "style": "deepObject",
                "content": {
                  "application/json": {
                    "schema": {
                      "type": "object",
                      "properties": {
                        "0": {
                          "type": "string"
                        }
                      },
                      "required": [
                        "0"
                      ],
                      "additionalProperties": false
                    }
                  }
                }
              },
              {
                "name": "trpc-accept",
                "in": "header",
                "required": true,
                "schema": {
                  "type": "string",
                  "const": "application/jsonl"
                }
              }
            ]
          }
        }"
      `);
  });

  it('takes the input under the batch index', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ to: z.number() }))
          .query(async function* ({ input }) {
            yield String(input.to);
          }),
        optional: baseProcedure
          .input(z.string().optional())
          .query(async function* ({ input }) {
            yield input ?? null;
          }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": { "to": { "type": "number" } },
            "required": ["to"],
            "additionalProperties": false,
          },
          "lines": [{ "const": 0 }, { "type": "string" }],
        },
        "GET /optional": {
          "input?": { "type": "string" },
          "lines": [{ "const": 0 }, { "type": ["string", "null"] }],
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: { to: number }; output: 0 | string };
      optional: { input: string | undefined; output: 0 | string | null };
    }>();
  });

  it('documents a mutation with the batch in the request body', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ text: z.string() }))
          .mutation(async function* ({ input }) {
            yield input.text;
          }),
        noInput: baseProcedure.mutation(async function* () {
          yield true;
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": { "text": { "type": "string" } },
            "required": ["text"],
            "additionalProperties": false,
          },
          "lines": [{ "const": 0 }, { "type": "string" }],
        },
        "POST /noInput": { "lines": [{ "const": 0 }, { "type": "boolean" }] },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: { text: string }; output: 0 | string };
      noInput: { input: void; output: 0 | boolean };
    }>();
  });

  it('lists the value a generator returns', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(async function* () {
          yield { n: 1 };
          return 'done' as const;
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "lines": [
            { "const": 0 },
            {
              "type": "object",
              "properties": { "n": { "type": "number" } },
              "required": ["n"],
              "additionalProperties": false,
            },
            { "type": "string", "const": "done" },
          ],
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: 0 | { n: number } | 'done' };
    }>();
  });

  it('refers to a named yield type as a component', async () => {
    interface Row {
      id: number;
    }
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(async function* (): AsyncGenerator<Row> {
          yield { id: 1 };
        }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": { "lines": [{ "const": 0 }, { "$ref": "#/components/schemas/Row" }] },
        "#/components/schemas": {
          "Row": {
            "type": "object",
            "properties": { "id": { "type": "number" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    expect(Object.keys(doc.components?.schemas ?? {})).not.toContain(
      'AsyncGenerator',
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: 0 | Row };
    }>();
  });

  it('puts a placeholder where an object holds a promise', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          title: 'report',
          total: Promise.resolve(42),
        })),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "lines": [
            {
              "type": "object",
              "properties": { "title": { "type": "string" }, "total": { "const": 0 } },
              "required": ["title", "total"],
              "additionalProperties": false,
            },
            { "type": "number" },
          ],
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { title: string; total: 0 } | number;
      };
    }>();
  });

  it('follows a promise to the promises and iterables in its value', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => ({
          nested: Promise.resolve({
            later: Promise.resolve('text'),
            rows: (async function* () {
              yield true;
            })(),
          }),
        })),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "lines": [
            {
              "type": "object",
              "properties": { "nested": { "const": 0 } },
              "required": ["nested"],
              "additionalProperties": false,
            },
            { "type": "string" },
            { "type": "boolean" },
            {
              "type": "object",
              "properties": { "later": { "const": 0 }, "rows": { "const": 0 } },
              "required": ["later", "rows"],
              "additionalProperties": false,
            },
          ],
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { nested: 0 } | { later: 0; rows: 0 } | string | boolean;
      };
    }>();
  });

  it('keeps a property that may hold a promise or a plain value', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): {
            either: Promise<number> | string;
            maybe?: Promise<number>;
          } => ({
            either: 'plain',
          }),
        ),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "lines": [
            {
              "type": "object",
              "properties": {
                "either": { "anyOf": [{ "const": 0 }, { "type": "string" }] },
                "maybe": { "const": 0 },
              },
              "required": ["either"],
              "additionalProperties": false,
            },
            { "type": "number" },
          ],
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { either: 0 | string; maybe?: 0 } | number;
      };
    }>();
  });

  it('documents an output that streams only sometimes as a stream', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.boolean())
          .query(({ input }) =>
            input ? { later: Promise.resolve(1) } : ('plain' as const),
          ),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": { "type": "boolean" },
          "lines": [
            {
              "anyOf": [
                {
                  "type": "object",
                  "properties": { "later": { "const": 0 } },
                  "required": ["later"],
                  "additionalProperties": false,
                },
                { "type": "string", "const": "plain" },
              ],
            },
            { "type": "number" },
          ],
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: boolean;
        output: { later: 0 } | 'plain' | number;
      };
    }>();
  });

  it('uses the error shape of the procedure in its lines', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .errors((opts) => ({
            ...opts.shape,
            data: { ...opts.shape.data, retryAfterMs: 1000 },
          }))
          .query(async function* () {
            yield 'tick';
          }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "lines": [{ "const": 0 }, { "type": "string" }],
          "responses": { "default": { "$ref": "#/components/responses/ProcedureError" } },
        },
        "#/components/schemas": {
          "ProcedureErrorShape": {
            "oneOf": [
              { "$ref": "#/components/schemas/DefaultErrorShape" },
              {
                "type": "object",
                "properties": {
                  "message": { "type": "string" },
                  "code": {
                    "type": "number",
                    "enum": [
                      -32700,
                      -32603,
                      -32600,
                      -32099,
                      -32029,
                      -32028,
                      -32022,
                      -32015,
                      -32013,
                      -32012,
                      -32009,
                      -32008,
                      -32005,
                      -32004,
                      -32003,
                      -32002,
                      -32001,
                    ],
                    "description": "A JSON-RPC 2.0 error code tRPC sends, such as \`-32004\`.",
                  },
                  "data": {
                    "type": "object",
                    "properties": {
                      "code": {
                        "type": "string",
                        "enum": [
                          "BAD_GATEWAY",
                          "BAD_REQUEST",
                          "CLIENT_CLOSED_REQUEST",
                          "CONFLICT",
                          "FORBIDDEN",
                          "GATEWAY_TIMEOUT",
                          "INTERNAL_SERVER_ERROR",
                          "METHOD_NOT_SUPPORTED",
                          "NOT_FOUND",
                          "NOT_IMPLEMENTED",
                          "PARSE_ERROR",
                          "PAYLOAD_TOO_LARGE",
                          "PAYMENT_REQUIRED",
                          "PRECONDITION_FAILED",
                          "PRECONDITION_REQUIRED",
                          "SERVICE_UNAVAILABLE",
                          "TIMEOUT",
                          "TOO_MANY_REQUESTS",
                          "UNAUTHORIZED",
                          "UNPROCESSABLE_CONTENT",
                          "UNSUPPORTED_MEDIA_TYPE",
                        ],
                      },
                      "httpStatus": { "type": "number" },
                      "path": {
                        "type": "string",
                        "description": "The path of the procedure that threw.",
                      },
                      "stack": {
                        "type": "string",
                        "description": "The error's stack trace, only when \`isDev\` is set.",
                      },
                      "retryAfterMs": { "type": "number" },
                    },
                    "required": ["code", "httpStatus", "retryAfterMs"],
                    "additionalProperties": false,
                  },
                },
                "required": ["message", "code", "data"],
                "additionalProperties": false,
              },
            ],
          },
        },
        "#/components/responses": {
          "ProcedureError": {
            "description": "Error response",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "error": { "$ref": "#/components/schemas/ProcedureErrorShape" },
                  },
                  "required": ["error"],
                },
              },
            },
          },
        },
      }
    `);
  });

  it('keeps a query that awaits its promise as a plain JSON response', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(async () => ({ total: 42 })),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": { "total": { "type": "number" } },
            "required": ["total"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: { input: void; output: { total: number } };
    }>();
  });

  it('leaves out a stream that takes FormData, which cannot be batched', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.instanceof(FormData))
          .mutation(async function* () {
            yield 1;
          }),
      }),
    );

    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`{}`);
    await expect(doc).toGenerateHeyApiTypes<{}>();
  });
});
