---
id: openapi
title: OpenAPI (alpha)
sidebar_label: OpenAPI (alpha)
slug: /openapi
section: "Client Usage"
order: 76
skill:
  name: openapi
  package: "@trpc/openapi"
  type: composition
  requires:
    - server-setup
  description: Generate OpenAPI 3.2 spec from a tRPC router with @trpc/openapi CLI
    (trpc-openapi) or generateOpenAPIDocument(). Generate typed REST client with
    @hey-api/openapi-ts, createTRPCHeyApiTypeResolvers() and
    configureTRPCHeyApiClient(), and read results from result.data. Configure
    transformers (superjson, EJSON) for generated clients. Compare spec
    versions with oasdiff. Alpha status.
---

:::caution
This package is in alpha. APIs may change without notice.

It requires TypeScript 7.1-beta or later to be installed. To use typescript <7.0, you will need to either install `@trpc/openapi@11.28.2-alpha`
:::

The `@trpc/openapi` package generates an OpenAPI 3.2 specification from your tRPC router. Use the spec to:

- Generate a typed API client in any language
- Call tRPC endpoints via HTTP tools like Postman or Insomnia
- Enable AI agent integrations such as MCP servers

## Install

```bash
pnpm add @trpc/openapi
```

:::note
`@trpc/openapi` is currently versioned like 11.x.x-alpha, and should work with any recent tRPC v11 version, but as always we recommend aligning the version numbers
:::

## Adapting your tRPC setup

The generator works with your existing router — no annotations or decorators required. A few things to be aware of:

- **No output types needed** — unlike other OpenAPI tools, `.output()` schemas are optional. The generator infers return types from your implementation automatically.
- **Transformers** — if your server uses a [data transformer](/docs/server/data-transformers), your OpenAPI clients must use the same one. See [Transformers](#transformers) for setup and cross-language options.
- **Subscriptions** — described as [Server-Sent Events](#subscriptions). `configureTRPCHeyApiClient` reads them for the Hey API client.
- **Streamed queries and mutations** — a procedure that returns an async generator, or an object that holds a promise, is described in the [JSON lines format](#streamed-queries-and-mutations) that `httpBatchStreamLink` reads. Generated clients do not decode that format for you.
- **Descriptions** — Zod `.describe()` calls and JSDoc comments on types, routers, and procedures, all become `description` fields in the spec.

## Generate the spec

### CLI

```bash
pnpm exec trpc-openapi ./src/server/router.ts
```

| Option                | Default        | Description                                                          |
| --------------------- | -------------- | -------------------------------------------------------------------- |
| `-e, --export <name>` | `AppRouter`    | Name of the exported router type                                     |
| `-o, --output <file>` | `openapi.json` | Output file path                                                     |
| `--title <text>`      | `tRPC API`     | OpenAPI `info.title`                                                 |
| `--version <ver>`     | `0.0.0`        | OpenAPI `info.version`                                               |
| `--server-url <url>`  |                | Base URL (including any prefix), e.g. `https://api.example.com/trpc` |

```bash
pnpm exec trpc-openapi ./src/server/router.ts -o api.json --title "My API" --version 1.0.0 --server-url https://api.example.com/trpc
```

### Programmatic

```ts title='scripts/generate-openapi.ts'
import { generateOpenAPIDocument } from '@trpc/openapi';

const doc = await generateOpenAPIDocument('./src/server/router.ts', {
  exportName: 'AppRouter',
  title: 'My API',
  version: '1.0.0',
  servers: [{ url: 'https://api.example.com/trpc' }],
});
```

The generator builds the spec by statically analysing your router's TypeScript types. It also tries to import the router file to pick up Zod `.describe()` text, and carries on from the types alone if that import fails. Because of that, point it at a module that only defines the router, not one that starts your server.

## Subscriptions

Each [subscription](/docs/server/subscriptions) is a `GET` operation that takes its input the same way a query does. It responds with `text/event-stream`. The response's `itemSchema` describes one event. A value your procedure yields is an event without an `event` name. Its `data` is a JSON string, and the `contentSchema` of `data` is the schema of the value, without the `result.data` envelope that queries and mutations have.

The stream carries these events:

| Event name         | `data`                                     | When the server sends it                        |
| ------------------ | ------------------------------------------ | ----------------------------------------------- |
| None               | The yielded value, as JSON                 | For each value                                  |
| `connected`        | A JSON object with options for the client  | First                                           |
| `ping`             | Empty                                      | At an interval, if you turn on pings            |
| `restore-id`       | Empty                                      | After a plain value that follows a tracked one  |
| `return`           | Empty                                      | When the subscription ends                      |
| `serialized-error` | The `error` object of the error response   | When the procedure throws or rejects its input  |

A value sent with [`tracked()`](/docs/server/subscriptions#tracked) has its id in the event's `id` field, not in `data`. A `serialized-error` event arrives on a `200` response, not as an HTTP error status. The `itemSchema` names the other events and does not describe their `data`.

### Reading a subscription with Hey API

After you call [`configureTRPCHeyApiClient`](#hey-api-typescript), the `stream` of the generated SDK yields only the values of your procedure. If you pass a [data transformer](#transformers), each value is deserialized.

```ts title='src/usage.ts'
import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
import { client } from './generated/client.gen';
import { Sdk } from './generated/sdk.gen';

configureTRPCHeyApiClient(client, { baseUrl: 'http://localhost:3000' });
const sdk = new Sdk({ client });

const controller = new AbortController();
const { stream } = await sdk.onPostAdd({
  query: { input: { channel: 'news' } },
  signal: controller.signal,
  onSseEvent: (event) => {
    console.log(event.id); // the id of the last tracked() value
    console.log(event.event); // the name of a control event, such as 'ping'
  },
  onSseError: (error) => {
    console.log((error as Error).cause); // { error: <the tRPC error object> }
    controller.abort();
  },
});

for await (const post of stream) {
  console.log(post);
}
```

- **Ids and control events** arrive in `onSseEvent`. The stream does not yield them.
- **An error of the procedure** arrives in `onSseError` as an `Error`. Its `cause.error` is the tRPC `error` object. The stream does not throw.
- **Reconnects** are Hey API's. It connects again after every error and sends the last id in the `Last-Event-ID` header, which tRPC passes to your procedure as [`lastEventId`](/docs/server/subscriptions#tracked). It stops when you abort the `signal`, or after `sseMaxRetryAttempts` attempts.

:::caution
Hey API does not read `itemSchema` yet ([hey-api/hey-api#2921](https://github.com/hey-api/hey-api/issues/2921)). Until it does, the generated SDK types each value of the `stream` as `unknown`. The values themselves are not affected.
:::

## Streamed queries and mutations

A query or mutation streams when it returns an async generator, or an object with a promise or an async iterable in one of its properties. The server answers a plain `GET` or `POST` for such a procedure with a `415`. Only the request that [`httpBatchStreamLink`](/docs/client/links/httpBatchStreamLink) sends can call it, so that is the request the spec describes:

- A `batch=1` query parameter and a `trpc-accept: application/jsonl` header, both required.
- The input under the key `"0"`: `?input={"0":…}` for a query, `{"0":…}` as the body for a mutation.
- A `200` response of JSON lines. The response's `itemSchema` describes one line.

For this procedure:

```ts
const appRouter = t.router({
  numbers: t.procedure.query(async function* () {
    yield { n: 1 };
    yield { n: 2 };
    return 'done' as const;
  }),
});
```

the server sends these lines:

```json
{"0":[[0],[null,0,0]]}
[0,0,[[{"result":0}],["result",0,1]]]
[1,0,[[{"data":0}],["data",0,2]]]
[2,0,[[0],[null,1,3]]]
[3,1,[[{"n":1}]]]
[3,1,[[{"n":2}]]]
[3,0,[["done"]]]
```

- The first line is an object with the call under `"0"`. Every later line is a chunk: `[chunkId, status, value]`.
- A value is `[[data], ...references]`. `[]` in place of `[data]` means `undefined`.
- A reference is `[key, type, chunkId]`. It says that chunk `chunkId` fills the property `key` of `data`, or `data` itself when `key` is `null`. Until then that place holds `0`.
- Type `0` is a promise. Status `0` carries its value, and status `1` carries the error object.
- Type `1` is an async iterable. Status `1` carries a yielded value, status `0` carries the returned value and ends it, and status `2` carries the error object.

In the schema, the `data` of a chunk is one of your own values (`{ n: number }` or `'done'` above), an object with `0` where a promise or iterable belongs, or one of the `result`, `data` and `error` envelopes that tRPC wraps the call in.

:::caution

- The server sends this body with the `content-type` from [`jsonl.contentType`](/docs/client/links/httpBatchStreamLink#configure-jsonl-streaming-options), which is `application/json` unless you set it.
- `configureTRPCHeyApiClient` does not decode these lines, and the Hey API client fails to parse the body as JSON. Read the response as a stream and decode it yourself, or call the procedure with a tRPC client.
- A generator typed `AsyncGenerator<T>` has a return type of `any`. The spec treats that as no return value.

:::

## Generate a client from the spec

Any OpenAPI client generator should work, but the most tested integration is with [Hey API](https://heyapi.dev/openapi-ts/get-started).

A generated client will produce typed SDK functions matching your tRPC procedures:

- **Queries** → `GET /procedure.path`
- **Mutations** → `POST /procedure.path`
- **Subscriptions** → `GET /procedure.path`, answered with [Server-Sent Events](#subscriptions)
- **Streamed queries and mutations** → the same paths with `?batch=1`, answered with [JSON lines](#streamed-queries-and-mutations)

### Hey API (TypeScript)

[Hey API Documentation](https://heyapi.dev/)

```bash
pnpm add @trpc/openapi @hey-api/openapi-ts@next
```

Out of the box, an OpenAPI-generated client won't know about your transformer setup or how to encode query parameters. The `@trpc/openapi/heyapi` package provides a `configureTRPCHeyApiClient` helper that bridges this gap — it configures request serialisation, response parsing, and error deserialization so the generated SDK works correctly with tRPC endpoints.

#### Without a transformer

You can generate your client using Hey API's CLI or programmatic API in this case

```bash
pnpm exec openapi-ts -i openapi.json -o ./generated
```

Next a little configuration is required at runtime:

```ts title='src/usage.ts'
import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
import { client } from './generated/client.gen';
import { Sdk } from './generated/sdk.gen';

configureTRPCHeyApiClient(client, {
  baseUrl: 'http://localhost:3000',
});
const sdk = new Sdk({ client });

const result = await sdk.greeting({ query: { input: { name: 'World' } } });
const user = await sdk.user.create({ body: { name: 'Bob', age: 30 } });
```

#### With a transformer (superjson, devalue, etc.)

:::warning
If your backend uses a [data transformer](/docs/server/data-transformers) like `superjson`, you **must** pass it to the client config. Without this, Dates, Maps, Sets, and other non-JSON types may be silently wrong.
:::

First generate your client code using Hey API's programmatic API, this way you can use `createTRPCHeyApiTypeResolvers` to ensure your emitted types are correct:

```ts title='src/client.ts'
import { createClient } from '@hey-api/openapi-ts';
import { createTRPCHeyApiTypeResolvers } from '@trpc/openapi/heyapi';

const openApiJson = './path/to/openapi.json'
const outputDir = './generated'

await createClient({
  input: openApiJson,
  output: outputDir,
  plugins: [
    {
      name: '@hey-api/typescript',
      // Important: this ensures that your emitted types like Dates are correct
      '~resolvers': createTRPCHeyApiTypeResolvers(),
    },
    {
      name: '@hey-api/sdk',
      operations: { strategy: 'single' },
    },
  ],
});
```

At runtime configure the generated client with your transformer, you can then pass native types directly and get them back deserialised:

```ts title='src/usage.ts'
import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
import superjson from 'superjson';
import { client } from './generated/client.gen';
import { Sdk } from './generated/sdk.gen';

configureTRPCHeyApiClient(client, {
  baseUrl: 'http://localhost:3000',
  // Important, this transformer must match your tRPC API's transformer:
  transformer: superjson,
});
const sdk = new Sdk({ client });

const event = await sdk.getEvent({
  query: { input: { id: 'evt_1', at: new Date('2025-06-15T10:00:00Z') } },
});
// event.data.result.data.at is a Date object ✅

const created = await sdk.createEvent({
  body: { name: 'Conference', at: new Date('2025-09-01T09:00:00Z') },
});
```

#### Reading results and errors

The SDK returns tRPC's [response envelope](/docs/rpc#http-response-specification), so a procedure's return value is under `result.data`. A failed call resolves with `error` set to the tRPC error envelope instead of throwing:

```ts title='src/usage.ts'
import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
import { client } from './generated/client.gen';
import { Sdk } from './generated/sdk.gen';

configureTRPCHeyApiClient(client, { baseUrl: 'http://localhost:3000' });
const sdk = new Sdk({ client });

const { data, error } = await sdk.user.byId({ query: { input: '1' } });
if (error) {
  console.log(error.error.data.code); // e.g. 'NOT_FOUND'
} else {
  console.log(data?.result.data); // what the procedure returned
}
```

### Using a different generator or language

The generated OpenAPI spec works with any OpenAPI-compatible client generator which can:

- Emit accurate types for classes like Date
- Support customising Search Params and request/response body serialization

To integrate correctly with tRPC's protocol, you need to set up your generated client to do two things:

- **Transformers** — If your tRPC API uses a transformer, the client must serialise inputs and deserialise outputs using the same format
- **Query Inputs** — GET requests encode input as `?input=<JSON>`, not as individual query parameters

See the [Hey API config source](https://github.com/trpc/trpc/blob/f346e9bb97ff3c8a7e874f59110a47730293097a/packages/openapi/src/heyapi/index.ts) for a complete reference implementation.

### Transformers

tRPC [data transformers](/docs/server/data-transformers) let you send rich types like `Date`, `Map`, `Set`, and `BigInt` over the wire. When using the OpenAPI client, the same transformer must be configured on both the server and client so that inputs are serialised and outputs are deserialised correctly.

Any transformer that implements the tRPC `DataTransformer` interface (`serialize` / `deserialize`) works with `configureTRPCHeyApiClient`. Below are some tested options.

#### SuperJSON

The most popular transformer for TypeScript-to-TypeScript setups. Handles `Date`, `Map`, `Set`, `BigInt`, `RegExp`, and more.

```bash
pnpm add superjson
```

```ts title='src/server.ts'
import { initTRPC } from '@trpc/server';
import superjson from 'superjson';

const t = initTRPC.create({ transformer: superjson });
```

```ts title='src/client.ts'
import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
import superjson from 'superjson';
import { client } from './generated/client.gen';

configureTRPCHeyApiClient(client, {
  baseUrl: 'http://localhost:3000',
  transformer: superjson,
});
```

See the [superjson test](https://github.com/trpc/trpc/blob/main/packages/openapi/test/transformers/superjson.spec.ts) for a full end-to-end example.

#### MongoDB Extended JSON v2

[EJSON](https://www.mongodb.com/docs/manual/reference/mongodb-extended-json/#mongodb-extended-json-v2-usage) is a good choice when you need cross-language support. The `bson` npm package provides `EJSON.serialize` / `EJSON.deserialize` which map directly to a tRPC `DataTransformer`.

Available in: C, C#, C++, Go, Java, Node.js, Perl, PHP, Python, Ruby, Scala

```bash
pnpm add bson
```

```ts title='src/transformer.ts'
import { EJSON } from 'bson';
import type { Document } from 'bson';
import type { TRPCDataTransformer } from '@trpc/server';

export const ejsonTransformer: TRPCDataTransformer = {
  serialize: (value) => EJSON.serialize(value),
  deserialize: (value) => EJSON.deserialize(value as Document),
};
```

```ts title='src/client.ts'
import { configureTRPCHeyApiClient } from '@trpc/openapi/heyapi';
import { client } from './generated/client.gen';
import { ejsonTransformer } from './transformer';

configureTRPCHeyApiClient(client, {
  baseUrl: 'http://localhost:3000',
  transformer: ejsonTransformer,
});
```

See the [MongoDB EJSON test](https://github.com/trpc/trpc/blob/main/packages/openapi/test/transformers/mongoEjson.spec.ts) for a full end-to-end example.

#### Amazon Ion

[Amazon Ion](https://amazon-ion.github.io/ion-docs/) is a richly-typed data format with broad language support. It doesn't directly support the `TRPCDataTransformer` interface and requires a bit of boilerplate to make work with tRPC in JS/TS, but may be a good choice for your own system.

Available in: C, C#, D, Go, Java, JavaScript, PHP, Python, Rust

```bash
pnpm add ion-js
```

See the [Amazon Ion transformer](https://github.com/trpc/trpc/blob/main/packages/openapi/test/transformers/amazonIonTransformer.ts) for the implementation and boilerplate, and the [Amazon Ion test](https://github.com/trpc/trpc/blob/main/packages/openapi/test/transformers/amazonIon.spec.ts) for a full end-to-end example.

#### Writing a custom transformer

Any object with `serialize` and `deserialize` methods works:

```ts
import type { TRPCDataTransformer } from '@trpc/server';

const myTransformer: TRPCDataTransformer = {
  serialize: (value) => {
    /* encode rich types */
  },
  deserialize: (value) => {
    /* decode them back */
  },
};
```

Pass it to both `initTRPC.create({ transformer })` on the server and `configureTRPCHeyApiClient(client, { transformer })` on the client. See the [data transformers docs](/docs/server/data-transformers) for more details.

### Full example

For a complete, runnable project that ties all of these steps together, see the [openapi-codegen example](https://github.com/trpc/trpc/tree/main/examples/openapi-codegen). Its [codegen script](https://github.com/trpc/trpc/blob/main/examples/openapi-codegen/src/scripts/codegen.ts) generates the spec with `generateOpenAPIDocument` and then the SDK with Hey API in one step.

## API changelog and breaking-change checks with `oasdiff`

After generating OpenAPI specs, you can compare two versions with [`oasdiff`](https://github.com/oasdiff/oasdiff).

For installation options (Homebrew, Docker, binaries, etc), see the official docs:

- [oasdiff install docs](https://github.com/oasdiff/oasdiff/blob/main/docs/README.md)
- [oasdiff changelog and breaking checks](https://github.com/oasdiff/oasdiff/blob/main/docs/BREAKING-CHANGES.md)

Using this you can quick generate changelogs or detect inadvertent breaking changes to APIs to help plan and coordinate releases

```sh
# Get a complete changelog including minor and breaking changes
$ oasdiff changelog openapi.json openapi.next.json

3 changes: 2 error, 0 warning, 1 info
error [new-required-request-property] in API POST /createEvent
  added the new required request property 'location'
error [api-path-removed-without-deprecation] in API GET /getBigInt
  api path removed without deprecation
info [endpoint-added] in API GET /health
  endpoint added

# Get a list of breaking changes if any
$ oasdiff breaking openapi.json openapi.next.json

2 changes: 2 error, 0 warning, 0 info
error [new-required-request-property] in API POST /createEvent
  added the new required request property 'location'
error [api-path-removed-without-deprecation] in API GET /getBigInt
  api path removed without deprecation
```

## Common mistakes

- **Using the wrong export name.** `--export` (`exportName`) defaults to `AppRouter`. If your file exports the router as `appRouter`, pass `-e appRouter`. When the name isn't found, the error lists the file's exports.
- **Leaving the tRPC prefix out of the base URL.** The spec's paths are relative to where tRPC is mounted (`/user.create`), so if your adapter serves tRPC under `/trpc`, both `--server-url` and the client's `baseUrl` need to end in `/trpc`.
- **Skipping `createTRPCHeyApiTypeResolvers()` when you use a transformer.** Without it, Hey API types `Date` fields as `string` and `bigint` fields as `number`.
- **Configuring a transformer on the server only.** `configureTRPCHeyApiClient` needs the same `transformer` as your `initTRPC`, or rich types arrive still encoded.
- **Calling a streamed query like a plain one.** The server answers with a `415`. See [Streamed queries and mutations](#streamed-queries-and-mutations).
- **Reading a subscription without `configureTRPCHeyApiClient`.** The Hey API stream then also yields tRPC's control events and the error object, and skips your transformer. See [Subscriptions](#subscriptions).
