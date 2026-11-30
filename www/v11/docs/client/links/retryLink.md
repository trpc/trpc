---
id: retryLink
title: Retry Link
description: A link that retries failed operations
sidebar_label: Retry Link
slug: /client/links/retryLink
section: "Client Usage"
parent: "client/links"
order: 39
---

`retryLink` is a link that allows you to retry failed operations in your tRPC client. It provides a customizable way to handle transient errors, such as network failures or server errors, by automatically retrying the failed requests based on specified conditions.

:::tip
If you use `@trpc/react-query` you will generally **not** need this link as it's built into the `useQuery()` and the `useMutation()` hooks from `@tanstack/react-query`.
:::

:::info
With [nested queries in one request](/docs/client/vanilla/nested-queries#retries), each query of an `experimental_load()` goes through the links by itself. `retryLink` retries only the query that failed, and the queries that read it go in its retry's request.

Only with pipelining: once a query's retries give up, the queries that read it reject with its error. Skip them in `retry` with [`experimental_isPipelineFallback(opts.error)`](/docs/client/vanilla/nested-queries#retries). A load also aborts a query's operation to send it again when a link that doesn't pipeline takes it: skip that with `opts.op.signal?.aborted`. Without pipelining you don't need either.
:::

## Usage

You can import and add the `retryLink` to the `links` array when creating your tRPC client. This link can be placed before or after other links in your setup, depending on your requirements.

```ts twoslash
// @filename: server.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({});
export type AppRouter = typeof appRouter;

// @filename: client.ts
// ---cut---
import { createTRPCClient, httpBatchLink, retryLink, routerType } from '@trpc/client';
import type { AppRouter } from './server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    retryLink({
      retry(opts) {
        if (
          opts.error.data &&
          opts.error.data.code !== 'INTERNAL_SERVER_ERROR'
        ) {
          // Don't retry on non-500s
          return false;
        }
        if (opts.op.type !== 'query') {
          // Only retry queries
          return false;
        }

        // Retry up to 3 times
        return opts.attempts <= 3;
      },
      // Double every attempt, with max of 30 seconds (starting at 1 second)
      retryDelayMs: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
    }),
    httpBatchLink({
      url: 'http://localhost:3000',
    }),
  ],
});
```

In the example above, we add the `retryLink` before the `httpBatchLink`. The `retry` function is required and defines when to retry. In this example, it will:

- Retry the request if the error is a `TRPCClientError` with a status code of 500 or if we couldn't get a valid tRPC error.
- Retry the request up to 3 times.

## Changing retries for one call

Pass a `retry` function in a call's `context` to use it instead of the link's `retry` for that call. With `router: routerType<AppRouter>()`, it's typed like the link's.

```ts twoslash
// @filename: server.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
export const appRouter = t.router({
  createPayment: t.procedure.mutation(() => 'ok'),
});
export type AppRouter = typeof appRouter;

// @filename: client.ts
// ---cut---
import {
  createTRPCClient,
  httpBatchLink,
  retryLink,
  routerType,
} from '@trpc/client';
import type { AppRouter } from './server';

const client = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [
    // retry queries and mutations
    retryLink({ retry: (opts) => opts.attempts <= 3 }),
    httpBatchLink({ url: 'http://localhost:3000' }),
  ],
});

// never send a payment twice
await client.createPayment.mutate(undefined, {
  context: { retry: () => false },
});
```

## Options

```ts twoslash
type InferrableClientTypes = any;
type Operation = { id: number; type: string; input: unknown; path: string };
type TRPCClientError<T> = Error & { data: any };
// ---cut---
interface RetryLinkOptions<TInferrable extends InferrableClientTypes> {
  /**
   * The retry function
   */
  retry: (opts: RetryFnOptions<TInferrable>) => boolean;
  /**
   * The delay between retries in ms (defaults to 0)
   */
  retryDelayMs?: (attempt: number) => number;
}

interface RetryFnOptions<TInferrable extends InferrableClientTypes> {
  /**
   * The operation that failed
   */
  op: Operation;
  /**
   * The error that occurred
   */
  error: TRPCClientError<TInferrable>;
  /**
   * The number of attempts that have been made (including the first call)
   */
  attempts: number;
}
```

## Handling tracked() events

When using `retryLink` with subscriptions that use [`tracked()`](../../server/subscriptions.md#tracked), the link will automatically include the last known event ID when retrying. This ensures that when a subscription reconnects, it can resume from where it left off without missing any events.

For example, if you're using Server-sent Events (SSE) with `httpSubscriptionLink`, the `retryLink` will automatically handle reconnecting with the last event ID when errors like `401 Unauthorized` occur.
