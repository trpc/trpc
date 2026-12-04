---
id: httpBatchLink
title: HTTP Batch Link
description: A terminating link that batches concurrent tRPC calls into a single HTTP request
sidebar_label: HTTP Batch Link
slug: /client/links/httpBatchLink
section: "Client Usage"
parent: "client/links"
order: 32
---

`httpBatchLink` is a [**terminating link**](../links.md#the-terminating-link) that batches an array of individual tRPC operations into a single HTTP request. A batch can include calls to different procedures (queries and mutations are batched separately).

## Usage

You can import and add the `httpBatchLink` to the `links` array as such:

```ts twoslash title="client/index.ts"
// @filename: server.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});
export type AppRouter = typeof appRouter;

// @filename: client.ts
// ---cut---
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import type { AppRouter } from './server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    httpBatchLink({
      url: 'http://localhost:3000',
      // transformer,
    }),
  ],
});
```

After that, calls made in the same event loop tick are batched together, so you don't need `Promise.all`, though it's a common way to do it. The code below will produce exactly **one** HTTP request, and the server will call `createContext` **once** for it:

```ts twoslash
// @target: esnext
// @filename: server.ts
import { initTRPC } from '@trpc/server';
import { z } from 'zod';
const t = initTRPC.create();
export const appRouter = t.router({
  post: t.router({
    byId: t.procedure.input(z.number()).query(({ input }) => ({ id: input, title: `Post ${input}` })),
  }),
});
export type AppRouter = typeof appRouter;

// @filename: client.ts
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import type { AppRouter } from './server';
const trpc = createTRPCClient({ router: routerType<AppRouter>(), links: [httpBatchLink({ url: 'http://localhost:3000' })] });
// ---cut---
const somePosts = await Promise.all([
  trpc.post.byId.query(1),
  trpc.post.byId.query(2),
  trpc.post.byId.query(3),
]);
```

Each procedure still runs its own resolver, so whether this makes one database query depends on your data layer. Prisma [batches `findUnique()` calls made in the same tick](https://www.prisma.io/docs/orm/prisma-client/queries/query-optimization-performance#solving-the-n1-problem) into one query, and a [DataLoader](https://github.com/graphql/dataloader) can do the same for other queries. Otherwise, each resolver makes its own query.

## `httpBatchLink` Options {#options}

The `httpBatchLink` function takes an options object that has the `HTTPBatchLinkOptions` shape.

```ts twoslash
type DataTransformerOptions = any;
type HTTPHeaders = Record<string, string | string[]>;
type Operation = { id: number; type: 'query' | 'mutation' | 'subscription'; path: string; input: unknown };
type NonEmptyArray<T> = [T, ...T[]];
import type { experimental_Pipelining } from '@trpc/client';
// ---cut---
export interface HTTPBatchLinkOptions extends HTTPLinkOptions {
  /**
   * Maximum length of HTTP URL allowed before operations are split into multiple requests
   * @default Infinity
   */
  maxURLLength?: number;
  /**
   * Maximum number of operations allowed in a single batch request
   * @default Infinity
   */
  maxItems?: number;
  /**
   * Lets a query read parts of its input from the data of another query in
   * the same batch. Pass `experimental_pipelining()` from `@trpc/client`.
   * The server must set `experimental_allowPipelining: true`
   * @see https://trpc.io/docs/client/vanilla/nested-queries#one-request
   */
  experimental_pipelining?: experimental_Pipelining;
}

export interface HTTPLinkOptions {
  url: string | URL;
  /**
   * Add ponyfill for fetch
   */
  fetch?: typeof fetch;
  /**
   * Data transformer
   * @see https://trpc.io/docs/server/data-transformers
   **/
  transformer?: DataTransformerOptions;
  /**
   * Headers to be set on outgoing requests or a callback that of said headers
   * @see https://trpc.io/docs/client/headers
   */
  headers?:
    | HTTPHeaders
    | ((opts: { opList: NonEmptyArray<Operation> }) => HTTPHeaders | Promise<HTTPHeaders>);
  /**
   * Send all requests as POST requests regardless of the procedure type
   * The server must separately allow overriding the method. See:
   * @see https://trpc.io/docs/rpc
   */
  methodOverride?: 'POST';
  /**
   * The character between a procedure path's segments in URLs. Must match
   * the server's `pathSeparator`.
   * @default '.'
   * @see https://trpc.io/docs/rpc#path-separator
   */
  pathSeparator?: '.' | '_' | '~' | '-';
}
```

## Setting a maximum URL length

When sending batch requests, sometimes the URL can become too large causing HTTP errors like [`413 Payload Too Large`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/413), [`414 URI Too Long`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/414), and [`404 Not Found`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/404). The `maxURLLength` option will limit the number of requests that can be sent together in a batch.

```ts twoslash title="client/index.ts"
// @filename: server.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});
export type AppRouter = typeof appRouter;

// @filename: client.ts
// ---cut---
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import type { AppRouter } from './server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    httpBatchLink({
      url: 'http://localhost:3000',
      maxURLLength: 2083, // a suitable size
      // alternatively, you can make all RPC-calls to be called with POST (also requires `allowMethodOverride: true` on the server)
      // methodOverride: 'POST',
    }),
  ],
});
```

## Limiting batch size

### 1. Set a maximum batch size on your server:

`maxBatchSize` limits how many operations may be sent in a single batch request. Requests exceeding this limit will be rejected with a `400 Bad Request` error. This can be passed to any tRPC adapter.

```ts twoslash title="server.ts"
// @filename: router.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});

// @filename: server.ts
// ---cut---
import { createHTTPServer } from '@trpc/server/adapters/standalone';
import { appRouter } from './router';

createHTTPServer({
  router: appRouter,
  maxBatchSize: 10,
});
```

or for example if using Next.js:

```ts twoslash title='pages/api/trpc/[trpc].ts'
// @filename: router.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});

// @filename: pages/api/trpc/[trpc].ts
// ---cut---
import { createNextApiHandler } from '@trpc/server/adapters/next';
import { appRouter } from '../../../router';

export default createNextApiHandler({
  router: appRouter,
  maxBatchSize: 10,
});
```

### 2. Set a matching limit on the client:

Use the `maxItems` option on your batch link to ensure the client doesn't exceed the server's limit. This splits large batches into multiple HTTP requests automatically

```ts title="client/index.ts"
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import type { AppRouter } from '../server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    httpBatchLink({
      url: 'http://localhost:3000',
      // 👇 should be the same or lower than the server's maxBatchSize
      maxItems: 10,
    }),
  ],
});
```

## Pipelining (experimental) {#pipelining}

Some queries need another query's data for their input: an author's id is in the post. With `experimental_pipelining`, the link sends such a query in the same request as the one it needs, and the server fills in its input. It costs no extra round trip. [`experimental_load()`](/docs/client/vanilla/nested-queries) and TanStack Query's `loadHandles()` use it for the queries of a page.

```ts twoslash title="client/index.ts"
// @filename: server.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});
export type AppRouter = typeof appRouter;

// @filename: client.ts
// ---cut---
import {
  createTRPCClient,
  experimental_pipelining,
  httpBatchLink,
  routerType,
} from '@trpc/client';
import type { AppRouter } from './server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    httpBatchLink({
      url: 'http://localhost:3000',
      experimental_pipelining: experimental_pipelining(),
    }),
  ],
});
```

- You pass it in, so the link's own module has none of its code. A bundler that tree-shakes leaves it out of an app that doesn't import it. The CommonJS build of `@trpc/client` loads it with the package.

- The server must set `experimental_allowPipelining`. Without it, the server runs nothing of such a request.
- The server [limits](/docs/client/vanilla/nested-queries#limits) what such a request can make it do: how deep a chain is, how many values a call reads, how long they are, and how many times it runs a procedure. The link plans with the default limits: a call that reads more than 16 values, or is more than 3 calls deep, waits for the data it reads and makes a request of its own. With `experimental_pipelining`, `maxItems` is 100 by default, as many calls as a server takes without `maxBatchSize`. That holds for every batch the link sends, ordinary ones too: requests keep their format, but a batch of more than 100 calls goes as two. Set `maxItems` to send more in one. The server checks the rest once the data has arrived. A call it refuses before any of its runs ran, such as for a list too long for `maxBatchSize`, falls back to a separate query. A list inside an item that goes over once other runs ran rejects its items' queries with the server's error instead, so a result can have some items with errors.
- Other requests are sent as they are without the option.
- A query that `experimental_load()` sends this way is still an operation of its own: the links before this one see it, with blanks in its input where the server fills in what it reads. See [What your links see](/docs/client/vanilla/nested-queries#links).
- `httpBatchStreamLink` takes the same option, and sends each result back when it is ready.

See [Nested queries in one request](/docs/client/vanilla/nested-queries#one-request).

## Disabling request batching

### 1. Disable `batching` on your server:

```ts twoslash title="server.ts"
// @filename: router.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});

// @filename: server.ts
// ---cut---
import { createHTTPServer } from '@trpc/server/adapters/standalone';
import { appRouter } from './router';

createHTTPServer({
  router: appRouter,
  // 👇 disable batching
  allowBatching: false,
});
```

or, if you're using Next.js:

```ts twoslash title='pages/api/trpc/[trpc].ts'
// @filename: router.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});

// @filename: pages/api/trpc/[trpc].ts
// ---cut---
import { createNextApiHandler } from '@trpc/server/adapters/next';
import { appRouter } from '../../../router';

export default createNextApiHandler({
  router: appRouter,
  // 👇 disable batching
  allowBatching: false,
});
```

### 2. Replace `httpBatchLink` with [`httpLink`](./httpLink.md) in your tRPC Client

```ts twoslash title="client/index.ts"
// @filename: server.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});
export type AppRouter = typeof appRouter;

// @filename: client.ts
// ---cut---
import { createTRPCClient, httpLink, routerType } from '@trpc/client';
import type { AppRouter } from './server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    httpLink({
      url: 'http://localhost:3000',
    }),
  ],
});
```

With Next.js, it's the same: swap the link in the `createTRPCClient` you pass to `TRPCProvider`.
