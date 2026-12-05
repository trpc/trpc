---
id: aborting-procedure-calls
title: Aborting Procedure Calls
sidebar_label: Aborting Procedure Calls
slug: /client/react/aborting-procedure-calls
section: "Client Usage"
parent: "client/react"
order: 65
---

:::warning Deprecated
The classic React Query integration (`@trpc/react-query`) only gets bug fixes, and will be removed in the next major version of tRPC. New projects should use the [TanStack React Query integration](/docs/client/tanstack-react-query) (`@trpc/tanstack-react-query`). To move an existing project, follow the [migration guide](/docs/client/tanstack-react-query/migrating).
:::

By default, tRPC does not cancel in-flight requests. Set `abortOnUnmount` to pass [React Query's `AbortSignal`](https://tanstack.com/query/v5/docs/framework/react/guides/query-cancellation) through to the procedure call.

The name only mentions unmount. Unmount and a query-key change abort the request only when no other observer is still using that query. `queryClient.cancelQueries()` and `utils.<route>.cancel()` abort it even if observers remain.

TanStack Query does not store the result of a request that is still in flight when it is cancelled. `cancelQueries()` also reverts the query to its previous data. `cancelQueries({ revert: false })` leaves data that was already written, including partial data from a stream.

With [`httpBatchLink`](/docs/client/links/httpBatchLink), cancelling one query does not abort the HTTP request while another call in that batch is still active. That query's result is dropped. The request continues for the rest of the batch.

:::note
@tanstack/react-query only supports aborting queries.
:::

```twoslash include router
import { initTRPC } from '@trpc/server';
import { z } from "zod";
const t = initTRPC.create();

const appRouter = t.router({
  post: t.router({
    byId: t.procedure
      .input(z.object({ id: z.string() }))
      .query(async ({input}) => {
        return { id: input.id, title: 'Hello' };
      }),
  })
});
export type AppRouter = typeof appRouter;
```

### Globally

```ts twoslash title="client.ts"
// @target: esnext
// @filename: server.ts
import { initTRPC } from '@trpc/server';
import { z } from 'zod';
const t = initTRPC.create();
const appRouter = t.router({
  post: t.router({
    byId: t.procedure.input(z.object({ id: z.string() })).query(async ({ input }) => {
      return { id: input.id, title: 'Hello' };
    }),
  }),
});
export type AppRouter = typeof appRouter;

// @filename: utils.ts
// ---cut---
import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from './server';

export const trpc = createTRPCReact<AppRouter>({
  abortOnUnmount: true,
});
```

### Per-request

You may also override this behavior at the query level.

```tsx twoslash title="pages/post/[id].tsx"
// @filename: server/router.ts
// @include: router
// @filename: utils/trpc.ts
import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from '../server/router';

export const trpc = createTRPCReact<AppRouter>();

// @filename: pages/posts.tsx
declare const useRouter: any;
// ---cut---
import { trpc } from '../utils/trpc';

function PostViewPage() {
  const { query } = useRouter();
  const postQuery = trpc.post.byId.useQuery(
    { id: query.id },
    { trpc: { abortOnUnmount: true } }
  );

  // ...
}
```
