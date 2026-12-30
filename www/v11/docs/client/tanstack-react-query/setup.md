---
id: setup
title: TanStack React Query
sidebar_label: Setup
description: Set up the TanStack React Query integration with or without React context, then query, mutate and invalidate
slug: /client/tanstack-react-query/setup
section: "Client Usage"
parent: "client/tanstack-react-query"
order: 48
skill:
  name: react-query-setup
  package: "@trpc/tanstack-react-query"
  type: framework
  requires:
    - client-setup
    - links
  description: Set up @trpc/tanstack-react-query with createTRPCContext(),
    TRPCProvider and the useTRPC() hook, or createTRPCOptionsProxy() without
    React context. Pass queryOptions/infiniteQueryOptions/mutationOptions/
    subscriptionOptions factories to TanStack Query hooks, invalidate with
    queryClient.invalidateQueries and queryFilter/pathFilter, read and write the
    cache with queryKey, prefix keys with keyPrefix, and infer types with
    inferInput/inferOutput.
  references:
    - client/tanstack-react-query/usage
    - client/tanstack-react-query/server-components
---

Compared to our [classic React Query Integration](/docs/client/react) this client is simpler and more TanStack Query-native, providing factories for common TanStack React Query interfaces like QueryKeys, QueryOptions, and MutationOptions. We think it's the future and recommend using this over the classic client, <a href="/blog/introducing-tanstack-react-query-client">read the announcement post</a> for more information about this change.

:::tip
You can try this integration out on the homepage of tRPC.io: [https://trpc.io/?try=minimal-react#try-it-out](https://trpc.io/?try=minimal-react#try-it-out)
:::

<details>
<summary>❓ Do I have to use an integration?</summary>

No! The integration is fully optional. You can use `@tanstack/react-query` using just a [vanilla tRPC client](/docs/client/vanilla), although then you'll have to manually manage query keys and do not get the same level of DX as when using the integration package.

```ts twoslash title='utils/trpc.ts'
// @filename: server/router.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
const appRouter = t.router({
  post: t.router({
    list: t.procedure.query(() => [{ id: '1', title: 'Hello' }]),
  }),
});
export type AppRouter = typeof appRouter;

// @filename: utils/trpc.ts
// ---cut---
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import type { AppRouter } from '../server/router';

export const trpc = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [httpBatchLink({ url: 'YOUR_API_URL' })],
});
```

```tsx twoslash title='components/PostList.tsx'
// @filename: server/router.ts
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
const appRouter = t.router({
  post: t.router({
    list: t.procedure.query(() => [{ id: '1', title: 'Hello' }]),
  }),
});
export type AppRouter = typeof appRouter;

// @filename: utils/trpc.ts
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import type { AppRouter } from '../server/router';
export const trpc = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [httpBatchLink({ url: 'YOUR_API_URL' })],
});

// @filename: component.tsx
// ---cut---
import { useQuery } from '@tanstack/react-query';
import { trpc } from './utils/trpc';

function PostList() {
  const { data } = useQuery({
    queryKey: ['posts'] as const,
    queryFn: () => trpc.post.list.query(),
  });
  data; // Post[]

  // ...
}
```

</details>

## Setup

### 1. Install dependencies

The following dependencies should be installed

```package-install
@trpc/server @trpc/client @trpc/tanstack-react-query @tanstack/react-query
```

### 2. Import your `AppRouter`

```twoslash include router
// @filename: server/router.ts
// ---cut---
import { initTRPC } from '@trpc/server';
import { z } from "zod";
const t = initTRPC.create();

const appRouter = t.router({
  getUser: t.procedure.input(z.object({ id: z.string() })).query(() => ({ name: 'foo' })),
  createUser: t.procedure.input(z.object({ name: z.string() })).mutation(() => 'bar'),
});
export type AppRouter = typeof appRouter;
```

```twoslash include utils-a
// @filename: utils/trpc.ts
// ---cut---
import { routerType } from '@trpc/client';
import { createTRPCContext } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../server/router';

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext({ router: routerType<AppRouter>() });
```

Import your `AppRouter` type into the client application. This type holds the shape of your entire API.

```ts twoslash title="utils/trpc.ts"
// @filename: server/router.ts
// ---cut---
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
// @filename: utils/trpc.ts
// ---cut---
import type { AppRouter } from '../server/router';
```

:::tip
By using `import type` you ensure that the reference will be stripped at compile-time, meaning you don't inadvertently import server-side code into your client. For more information, [see the Typescript docs](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-8.html#type-only-imports-and-export).
:::

### 3a. Set up the tRPC context provider

In cases where you rely on React context, such as when using server-side rendering in full-stack frameworks like Next.js, it's important to create a new QueryClient for each request so that your users don't end up sharing the same cache, you can use the `createTRPCContext` to create a set of type-safe context providers and consumers from your `AppRouter` type signature.

```tsx title='utils/trpc.ts' twoslash
// @include: router
// @include: utils-a
```

Then, create a tRPC client, and wrap your application in the `TRPCProvider`, as below. You will also need to set up and connect React Query, which [they document in more depth](https://tanstack.com/query/latest/docs/framework/react/quick-start).

:::tip
If you already use React Query in your application, you **should** re-use the `QueryClient` and `QueryClientProvider` you already have. You can read more about the QueryClient initialization in the [React Query docs](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr#initial-setup).
:::

```tsx twoslash title='components/App.tsx'
// @jsx: react-jsx
// @include: router
// @include: utils-a

// @filename: components/App.tsx
// ---cut---
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import { useState } from 'react';
import type { AppRouter } from '../server/router';
import { TRPCProvider } from '../utils/trpc';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // With SSR, we usually want to set some default staleTime
        // above 0 to avoid refetching immediately on the client
        staleTime: 60 * 1000,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined = undefined;

function getQueryClient() {
  if (typeof window === 'undefined') {
    // Server: always make a new query client
    return makeQueryClient();
  } else {
    // Browser: make a new query client if we don't already have one
    // This is very important, so we don't re-make a new client if React
    // suspends during the initial render. This may not be needed if we
    // have a suspense boundary BELOW the creation of the query client
    if (!browserQueryClient) browserQueryClient = makeQueryClient();
    return browserQueryClient;
  }
}

export function App() {
  const queryClient = getQueryClient();
  const [trpcClient] = useState(() =>
    createTRPCClient({
      router: routerType<AppRouter>(),
      links: [
        httpBatchLink({
          url: 'http://localhost:2022',
        }),
      ],
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {null /* Your app here */}
      </TRPCProvider>
    </QueryClientProvider>
  );
}
```

#### Typing `trpc.context` from your links

Pass the function that creates the client as `client`, instead of `router`. Only its type is used. The `trpc.context` option is then typed from what the client's links read, as in [Typing call options](../custom-links.md#typing-call-options).

```tsx twoslash title='utils/trpc.ts'
// @include: router

// @filename: utils/trpc.ts
// ---cut---
import {
  createTRPCClient,
  httpBatchLink,
  retryLink,
  routerType,
} from '@trpc/client';
import { createTRPCContext } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../server/router';

export const makeTRPCClient = () =>
  createTRPCClient({
    router: routerType<AppRouter>(),
    links: [
      retryLink({ retry: (opts) => opts.attempts <= 3 }),
      httpBatchLink({ url: 'http://localhost:2022' }),
    ],
  });

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext({
  client: makeTRPCClient,
});

// `context` is typed from the links: `retryLink` reads `retry`
function useUserOptions() {
  const trpc = useTRPC();
  return trpc.getUser.queryOptions(
    { id: '1' },
    { trpc: { context: { retry: () => false } } },
  );
}
```

#### Exposing the React contexts

`createTRPCContext()` also returns the React contexts it uses: `TRPCContext` holds the options proxy and `TRPCClientContext` holds the tRPC client. Pass them to a context bridge when a separate renderer, such as a React Three Fiber canvas with Drei's `Html` component, has to read the same providers:

```tsx
import { Html, useContextBridge } from '@react-three/drei';
import { TRPCClientContext, TRPCContext } from './trpc';

function Scene() {
  const Bridge = useContextBridge(TRPCContext, TRPCClientContext);
  return (
    <Canvas>
      <Bridge>
        <Html>
          <MyTRPCComponent />
        </Html>
      </Bridge>
    </Canvas>
  );
}
```

### 3b. Set up with Query/Mutation Key Prefixing enabled

If you want to prefix all queries and mutations with a specific key, see [Query Key Prefixing](./usage.md#keyPrefix) for setup and usage examples.

### 3c. Set up without React context

When building an SPA using only client-side rendering with something like Vite, you can create the `QueryClient` and tRPC client outside of React context as singletons.

```ts twoslash title='utils/trpc.ts'
// @include: router

// @filename: utils/trpc.ts
// ---cut---
import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../server/router';

export const queryClient = new QueryClient();

const trpcClient = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [httpBatchLink({ url: 'http://localhost:2022' })],
});

// the router's type, and the `context` its links read, come from the client
export const trpc = createTRPCOptionsProxy({
  client: trpcClient,
  queryClient,
});
```

```tsx twoslash title='components/App.tsx'
// @include: router

// @filename: utils/trpc.ts
import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../server/router';
export const queryClient = new QueryClient();
const trpcClient = createTRPCClient({
  router: routerType<AppRouter>(),
  links: [httpBatchLink({ url: 'http://localhost:2022' })],
});
export const trpc = createTRPCOptionsProxy({
  client: trpcClient,
  queryClient,
});

// @filename: components/App.tsx
import React from 'react';
// ---cut---
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../utils/trpc';

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      {/* Your app here */}
    </QueryClientProvider>
  );
}
```

### 4. Fetch data

You can now use the tRPC React Query integration to call queries and mutations on your API.

```tsx twoslash title='components/user-list.tsx'
// @jsx: react-jsx
// @include: router
// @include: utils-a

// @filename: components/user-list.tsx
// ---cut---
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTRPC } from '../utils/trpc';

export default function UserList() {
  const trpc = useTRPC(); // use `import { trpc } from './utils/trpc'` if you're using the singleton pattern

  const userQuery = useQuery(trpc.getUser.queryOptions({ id: 'id_bilbo' }));
  const userCreator = useMutation(trpc.createUser.mutationOptions());

  return (
    <div>
      <p>{userQuery.data?.name}</p>

      <button onClick={() => userCreator.mutate({ name: 'Frodo' })}>
        Create Frodo
      </button>
    </div>
  );
}
```

:::tip
A component that starts its own query can only fetch once it renders. If a route loader or server component knows the input, start the query there with `const [{ user }] = await loadHandles(trpc, { user: ensureEntry(trpc.getUser, { id }) })`. That gives you a **handle**: pass `user` to the component, which reads the query with `useQuery(fromHandle(trpc, props.user))`, without repeating the procedure or its input. The handle only names the query, so the data must be in the browser's cache. A loader in the browser already shares that cache. A server has to send its cache along, for example with [`HydrateClient`](/docs/client/tanstack-react-query/handles#hydrate-client) in Next.js. See [Prefetching with handles](/docs/client/tanstack-react-query/handles).
:::

### 5. Invalidate queries after a mutation

There is no tRPC-specific cache API: use TanStack's `QueryClient` with the keys and filters from `trpc`. `queryFilter()` matches one procedure, for every input if you leave the input out, `pathFilter()` matches every query under a router, and `trpc.pathFilter()` matches every tRPC query. See [Usage](./usage.md) for all of them.

```tsx twoslash title='components/create-user.tsx'
// @jsx: react-jsx
// @filename: server/router.ts
import { initTRPC } from '@trpc/server';
import { z } from 'zod';
const t = initTRPC.create();
const appRouter = t.router({
  user: t.router({
    byId: t.procedure
      .input(z.object({ id: z.string() }))
      .query(({ input }) => ({ id: input.id, name: 'Bilbo' })),
    create: t.procedure
      .input(z.object({ name: z.string() }))
      .mutation(({ input }) => ({ id: 'id_frodo', name: input.name })),
  }),
});
export type AppRouter = typeof appRouter;

// @filename: utils/trpc.ts
import { routerType } from '@trpc/client';
import { createTRPCContext } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../server/router';
export const { TRPCProvider, useTRPC } = createTRPCContext({ router: routerType<AppRouter>() });

// @filename: components/create-user.tsx
// ---cut---
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '../utils/trpc';

export function CreateUser() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const userCreator = useMutation(
    trpc.user.create.mutationOptions({
      onSuccess: async (user) => {
        // Write the new user into the cache...
        queryClient.setQueryData(trpc.user.byId.queryKey({ id: user.id }), user);
        // ...and refetch every query under the `user` router
        await queryClient.invalidateQueries(trpc.user.pathFilter());
      },
    }),
  );

  return (
    <button onClick={() => userCreator.mutate({ name: 'Frodo' })}>
      Create Frodo
    </button>
  );
}
```

## Common mistakes

- **Calling `queryFilter()` on a router.** `queryOptions`, `queryKey` and `queryFilter` only exist on query procedures. For a router, use `pathKey()` and `pathFilter()`.
- **Writing query keys by hand.** A `useQuery({ queryKey: ['user', id], queryFn })` that calls the tRPC client works, but its key isn't tRPC's, so `queryFilter()`/`pathFilter()` invalidations and server-prefetched data never match it. Use the `trpc` factories instead.
- **Using the classic hooks.** `trpc.user.byId.useQuery()` and `trpc.useUtils()` belong to the [classic `@trpc/react-query` client](/docs/client/react). In this package, pass `trpc.*.queryOptions()` to TanStack's hooks and use `useQueryClient()` for the cache. See [Migrating](./migrating.md).
- **Calling `useTRPC()` outside the provider.** It throws `useTRPC() can only be used inside of a <TRPCProvider>`. Mount `TRPCProvider`, with the same `queryClient` you give `QueryClientProvider`, above every component that calls `useTRPC()`. The [singleton setup](#3c-set-up-without-react-context) has no provider: import `trpc` instead.
- **Sharing one `QueryClient` across server requests.** A module-level `new QueryClient()` is fine in a client-only SPA, but with server rendering it leaks one user's cache into another's. Create one per request on the server, as `getQueryClient()` does above.
