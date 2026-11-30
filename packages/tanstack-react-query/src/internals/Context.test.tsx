import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import '@testing-library/jest-dom/vitest';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createTRPCClient, httpBatchLink, routerType } from '@trpc/client';
import { initTRPC } from '@trpc/server';
import * as React from 'react';
import { expect, expectTypeOf, test, vi } from 'vitest';
import { createTRPCContext } from './Context';

function factory() {
  const t = initTRPC.create();
  const appRouter = t.router({
    byId: t.procedure
      .input((value) => value as { id: string })
      .query((opts) => opts.input),
  });
  return { appRouter };
}
type AppRouter = ReturnType<typeof factory>['appRouter'];

test('createTRPCContext takes the router type as `router`', async () => {
  const { appRouter } = factory();
  await using ctx = testServerAndClientResource(appRouter);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { TRPCProvider, useTRPC } = createTRPCContext({
    router: routerType<AppRouter>(),
  });
  expectTypeOf(useTRPC).toEqualTypeOf<
    ReturnType<typeof createTRPCContext<AppRouter>>['useTRPC']
  >();

  function MyComponent() {
    const query = useQuery(useTRPC().byId.queryOptions({ id: '1' }));
    return <div>{query.data?.id ?? query.status}</div>;
  }
  const trpcClient = createTRPCClient({
    router: routerType<AppRouter>(),
    links: [httpBatchLink({ url: ctx.httpUrl })],
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <MyComponent />
      </TRPCProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(utils.container).toHaveTextContent('1'));

  // `keyPrefix: true` makes the provider take the prefix
  const prefixed = createTRPCContext({
    router: routerType<AppRouter>(),
    keyPrefix: true,
  });
  expectTypeOf(prefixed.useTRPC).toEqualTypeOf<
    ReturnType<
      typeof createTRPCContext<AppRouter, { keyPrefix: true }>
    >['useTRPC']
  >();
  void (() => (
    // @ts-expect-error -- `keyPrefix` is required with `keyPrefix: true`
    <prefixed.TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
      {null}
    </prefixed.TRPCProvider>
  ));
});
