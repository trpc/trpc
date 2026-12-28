import { getServerAndReactClient } from '../__reactHelpers';
import { render } from '@testing-library/react';
import type { inferReactQueryProcedureOptions } from '@trpc/react-query';
import { initTRPC } from '@trpc/server';
import React from 'react';

function setup() {
  const t = initTRPC.create();
  const appRouter = t.router({
    post: t.router({
      byId: t.procedure.query(() => ({ id: 1, title: 'hello' })),
    }),
  });

  return getServerAndReactClient(appRouter);
}

test('inferReactQueryProcedureOptions includes select for query procedures', async () => {
  await using ctx = setup();
  const { client, App, appRouter } = ctx;

  type ReactQueryOptions = inferReactQueryProcedureOptions<typeof appRouter>;
  type PostByIdOptions = ReactQueryOptions['post']['byId'];

  // Regression: https://github.com/trpc/trpc/issues/7183
  // `select` was omitted from the inferred options type.
  type Select = NonNullable<PostByIdOptions['select']>;
  expectTypeOf<Parameters<Select>[0]>().toEqualTypeOf<{
    id: number;
    title: string;
  }>();

  function MyComponent() {
    const options: PostByIdOptions = {
      select: (data) => data,
    };
    const query = client.post.byId.useQuery(undefined, options);
    expectTypeOf(query.data).toEqualTypeOf<
      { id: number; title: string } | undefined
    >();

    return <pre>{JSON.stringify(query.data ?? 'n/a')}</pre>;
  }

  const utils = render(
    <App>
      <MyComponent />
    </App>,
  );

  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('{"id":1,"title":"hello"}');
  });
});
