import { createQueryClient } from './__queryClient';
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { getUntypedClient } from '@trpc/client';
import { createTRPCReact, getQueryKey } from '@trpc/react-query';
import { initTRPC } from '@trpc/server';
import { makeAsyncResource } from '@trpc/server/unstable-core-do-not-import';
import React, { createContext } from 'react';
import { z } from 'zod';

function setup() {
  const t = initTRPC.create();
  const appRouterA = t.router({
    serverAQuery: t.procedure.query(() => 'serverA'),
    serverAInfiniteQuery: t.procedure
      .input(z.object({ cursor: z.number().nullish(), limit: z.number() }))
      .query(() => 'serverA page'),
  });
  const appRouterB = t.router({
    serverBQuery: t.procedure.query(() => 'serverB'),
  });
  const appRouterC = t.router({
    serverCQuery: t.procedure.query(() => 'serverC'),
  });

  const resources = {
    A: testServerAndClientResource(appRouterA),
    B: testServerAndClientResource(appRouterB),
    C: testServerAndClientResource(appRouterC),
  };
  return makeAsyncResource(resources, async () => {
    await resources.A.close();
    await resources.B.close();
    await resources.C.close();
  });
}

test('multiple trpcProviders', async () => {
  await using ctx = setup();
  const A = (() => {
    return {
      trpc: createTRPCReact<(typeof ctx)['A']['router']>({
        // default context
      }),
      queryClient: createQueryClient(),
    };
  })();

  const B = (() => {
    return {
      trpc: createTRPCReact<(typeof ctx)['B']['router']>({
        context: createContext(null),
      }),
      queryClient: createQueryClient(),
    };
  })();

  const C = (() => {
    return {
      trpc: createTRPCReact<(typeof ctx)['C']['router']>({
        context: createContext(null),
      }),
      queryClient: createQueryClient(),
    };
  })();

  function MyComponent() {
    const queryA = A.trpc.serverAQuery.useQuery();
    const queryB = B.trpc.serverBQuery.useQuery();
    const queryC = C.trpc.serverCQuery.useQuery();

    return (
      <ul>
        <li>A:{queryA.data}</li>
        <li>B:{queryB.data}</li>
        <li>C:{queryC.data}</li>
      </ul>
    );
  }
  function App() {
    return (
      <A.trpc.Provider
        queryClient={A.queryClient}
        client={getUntypedClient(ctx.A.client)}
      >
        <QueryClientProvider client={A.queryClient}>
          <B.trpc.Provider
            queryClient={B.queryClient}
            client={getUntypedClient(ctx.B.client)}
          >
            <QueryClientProvider client={B.queryClient}>
              <C.trpc.Provider
                queryClient={C.queryClient}
                client={getUntypedClient(ctx.C.client)}
              >
                <QueryClientProvider client={C.queryClient}>
                  <MyComponent />
                </QueryClientProvider>
              </C.trpc.Provider>
            </QueryClientProvider>
          </B.trpc.Provider>
        </QueryClientProvider>
      </A.trpc.Provider>
    );
  }

  const utils = render(<App />);

  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('A:serverA');
  });
  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('B:serverB');
  });
  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('C:serverC');
  });
});

test('prefetch hooks use the query client of their own provider', async () => {
  await using ctx = setup();
  const trpc = createTRPCReact<(typeof ctx)['A']['router']>();
  const queryClient = createQueryClient();
  const otherQueryClient = createQueryClient();

  function MyComponent() {
    trpc.serverAQuery.usePrefetchQuery();
    trpc.serverAInfiniteQuery.usePrefetchInfiniteQuery({ limit: 1 }, {});
    return null;
  }

  render(
    <trpc.Provider
      queryClient={queryClient}
      client={getUntypedClient(ctx.A.client)}
    >
      <QueryClientProvider client={otherQueryClient}>
        <MyComponent />
      </QueryClientProvider>
    </trpc.Provider>,
  );

  await vi.waitFor(() => {
    expect(
      queryClient.getQueryData(
        getQueryKey(trpc.serverAQuery, undefined, 'query'),
      ),
    ).toBe('serverA');
    expect(
      queryClient.getQueryData(
        getQueryKey(trpc.serverAInfiniteQuery, { limit: 1 }, 'infinite'),
      ),
    ).toMatchObject({ pages: ['serverA page'] });
  });
  expect(otherQueryClient.getQueryCache().getAll()).toHaveLength(0);
});
