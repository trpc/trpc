/* oxlint-disable typescript/ban-ts-comment */

import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { createAppRouter } from './__testHelpers';
import type { DehydratedState } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { withTRPC } from '@trpc/next';
import { ssrPrepass } from '@trpc/next/ssrPrepass';
import {
  makeResource,
  type ResponseMeta,
} from '@trpc/server/unstable-core-do-not-import';
import type { AppType, NextPageContext } from 'next/dist/shared/lib/utils';
import React from 'react';
import { expect, vitest } from 'vitest';

describe('withTRPC()', () => {
  test('useQuery', async () => {
    await using ctx = createAppRouter();
    // @ts-ignore
    const { window } = global;

    // @ts-ignore
    delete globalThis.window;
    const { trpc, trpcClientOptions } = ctx;
    const App: AppType = () => {
      const query = trpc.allPosts.useQuery();
      return <>{JSON.stringify(query.data)}</>;
    };

    const Wrapped = withTRPC({
      config: () => trpcClientOptions,
      ssr: true,
      ssrPrepass,
    })(App);

    const props = await Wrapped.getInitialProps!({
      AppTree: Wrapped,
      Component: <div />,
    } as any);

    // @ts-ignore
    globalThis.window = window;
    const utils = render(<Wrapped {...props} />);
    expect(utils.container).toHaveTextContent('first post');
  });

  describe('NextPageContext conditional ssr', async () => {
    test('useQuery: conditional ssr', async () => {
      await using ctx = createAppRouter();
      // @ts-ignore
      const { window } = global;
      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const mockContext = {
        pathname: '/',
        query: {},
      } as NextPageContext;
      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: ({ ctx }) => {
          return ctx?.pathname === '/';
        },
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
        ctx: mockContext,
      } as any);
      // @ts-ignore
      globalThis.window = window;
      const utils = render(<Wrapped {...props} />);
      expect(utils.container).toHaveTextContent('first post');
    });

    test('useQuery: should not ssr when conditional function throws', async () => {
      await using ctx = createAppRouter();
      // @ts-ignore
      const { window } = global;
      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const mockContext = {
        pathname: '/',
        query: {},
      } as NextPageContext;
      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: () => {
          throw new Error('oops');
        },
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
        ctx: mockContext,
      } as any);
      // @ts-ignore
      globalThis.window = window;
      const utils = render(<Wrapped {...props} />);
      expect(utils.container).not.toHaveTextContent('first post');
    });

    test('useQuery: conditional ssr false', async () => {
      await using ctx = createAppRouter();
      // @ts-ignore
      const { window } = global;
      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const mockContext = {
        pathname: '/',
        query: {},
      } as NextPageContext;
      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: ({ ctx }) => {
          return ctx?.pathname === '/not-matching-path';
        },
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
        ctx: mockContext,
      } as any);
      // @ts-ignore
      globalThis.window = window;
      const utils = render(<Wrapped {...props} />);
      expect(utils.container).not.toHaveTextContent('first post');
    });

    test('useQuery: async conditional ssr with delay', async () => {
      await using ctx = createAppRouter();
      // @ts-ignore
      const { window } = global;
      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const mockContext = {
        pathname: '/',
        query: {},
      } as NextPageContext;
      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: async ({ ctx }) => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return ctx?.pathname === '/';
        },
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
        ctx: mockContext,
      } as any);
      // @ts-ignore
      globalThis.window = window;
      const utils = render(<Wrapped {...props} />);
      expect(utils.container).toHaveTextContent('first post');
    }, 7000); // increase the timeout just for this test

    test('browser render', async () => {
      await using ctx = createAppRouter();
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: async () => {
          return true;
        },
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
      } as any);

      const utils = render(<Wrapped {...props} />);

      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
    });

    test('useInfiniteQuery with ssr: false in query but conditional ssr returns true', async () => {
      await using ctx = createAppRouter();
      const { window } = global;

      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;

      const App: AppType = () => {
        const query = trpc.paginatedPosts.useInfiniteQuery(
          {
            limit: 10,
          },
          {
            getNextPageParam: (lastPage) => lastPage.nextCursor,
            trpc: {
              ssr: false,
            },
          },
        );
        return <>{JSON.stringify(query.data ?? query.error)}</>;
      };
      const mockContext = {
        pathname: '/',
        query: {},
      } as NextPageContext;
      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: async ({ ctx }) => {
          return ctx?.pathname === '/';
        },
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
        ctx: mockContext,
      } as any);

      globalThis.window = window;

      const utils = render(<Wrapped {...props} />);
      expect(utils.container).not.toHaveTextContent('first post');

      // should eventually be fetched
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
    }, 20000);

    test('ssr function not called on browser render', async () => {
      await using ctx = createAppRouter();
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const ssrFn = vitest.fn().mockResolvedValue(true);

      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: ssrFn,
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
      } as any);

      const utils = render(<Wrapped {...props} />);

      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
      expect(ssrFn).not.toHaveBeenCalled();
    });
  });

  test('useQueries', async () => {
    await using ctx = createAppRouter();
    // @ts-ignore
    const { window } = global;

    // @ts-ignore
    delete globalThis.window;
    const { trpc, trpcClientOptions } = ctx;
    const App: AppType = () => {
      const results = trpc.useQueries((t) => {
        return [t.allPosts()];
      });

      return <>{JSON.stringify(results[0].data)}</>;
    };

    const Wrapped = withTRPC({
      config: () => trpcClientOptions,
      ssr: true,
      ssrPrepass,
    })(App);

    const props = await Wrapped.getInitialProps!({
      AppTree: Wrapped,
      Component: <div />,
    } as any);

    const propsTyped = props as {
      pageProps: {
        trpcState: DehydratedState;
      };
    };
    const allData = propsTyped.pageProps.trpcState.queries.map((v) => [
      v.queryKey,
      v.state.data,
    ]);
    expect(allData).toHaveLength(1);
    expect(allData).toMatchInlineSnapshot(`
      Array [
        Array [
          Array [
            Array [
              "allPosts",
            ],
            Object {
              "type": "query",
            },
          ],
          Array [
            Object {
              "createdAt": 0,
              "id": "1",
              "title": "first post",
            },
            Object {
              "createdAt": 1,
              "id": "2",
              "title": "second post",
            },
          ],
        ],
      ]
    `);

    // @ts-ignore
    globalThis.window = window;

    const utils = render(<Wrapped {...props} />);
    expect(utils.container).toHaveTextContent('first post');
  });

  test('useInfiniteQuery', async () => {
    await using ctx = createAppRouter();
    const { window } = global;

    // @ts-ignore
    delete globalThis.window;
    const { trpc, trpcClientOptions } = ctx;
    const App: AppType = () => {
      const query = trpc.paginatedPosts.useInfiniteQuery(
        {
          limit: 10,
        },
        {
          getNextPageParam: (lastPage) => lastPage.nextCursor,
        },
      );
      return <>{JSON.stringify(query.data ?? query.error)}</>;
    };

    const Wrapped = withTRPC({
      config: () => trpcClientOptions,
      ssr: true,
      ssrPrepass,
    })(App);

    const props = await Wrapped.getInitialProps!({
      AppTree: Wrapped,
      Component: <div />,
    } as any);

    globalThis.window = window;

    const utils = render(<Wrapped {...props} />);
    expect(utils.container).toHaveTextContent('first post');
  });

  test('browser render', async () => {
    await using ctx = createAppRouter();
    const { trpc, trpcClientOptions } = ctx;
    const App: AppType = () => {
      const query = trpc.allPosts.useQuery();
      return <>{JSON.stringify(query.data)}</>;
    };

    const Wrapped = withTRPC({
      config: () => trpcClientOptions,
      ssr: true,
      ssrPrepass,
    })(App);

    const props = await Wrapped.getInitialProps!({
      AppTree: Wrapped,
      Component: <div />,
    } as any);

    const utils = render(<Wrapped {...props} />);

    await vi.waitFor(() => {
      expect(utils.container).toHaveTextContent('first post');
    });
  });

  describe('`ssr: false` on query', () => {
    test('useQuery()', async () => {
      await using ctx = createAppRouter();
      const { window } = global;

      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.allPosts.useQuery(undefined, {
          trpc: { ssr: false },
        });
        return <>{JSON.stringify(query.data)}</>;
      };

      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: true,
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
      } as any);

      globalThis.window = window;

      const utils = render(<Wrapped {...props} />);
      expect(utils.container).not.toHaveTextContent('first post');

      // should eventually be fetched
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
    });

    test('useInfiniteQuery', async () => {
      await using ctx = createAppRouter();
      const { window } = global;

      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App: AppType = () => {
        const query = trpc.paginatedPosts.useInfiniteQuery(
          {
            limit: 10,
          },
          {
            getNextPageParam: (lastPage) => lastPage.nextCursor,
            trpc: {
              ssr: false,
            },
          },
        );
        return <>{JSON.stringify(query.data ?? query.error)}</>;
      };

      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: true,
        ssrPrepass,
      })(App);

      const props = await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
      } as any);

      globalThis.window = window;

      const utils = render(<Wrapped {...props} />);
      expect(utils.container).not.toHaveTextContent('first post');

      // should eventually be fetched
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
    });
  });

  test('useQuery - ssr batching', async () => {
    await using ctx = createAppRouter();
    // @ts-ignore
    const { window } = global;

    // @ts-ignore
    delete globalThis.window;
    const { trpc, trpcClientOptions, createContext } = ctx;
    const App: AppType = () => {
      const query1 = trpc.postById.useQuery('1');
      const query2 = trpc.postById.useQuery('2');

      return <>{JSON.stringify([query1.data, query2.data])}</>;
    };

    const Wrapped = withTRPC({
      config: () => trpcClientOptions,
      ssr: true,
      ssrPrepass,
    })(App);

    const props = await Wrapped.getInitialProps!({
      AppTree: Wrapped,
      Component: <div />,
    } as any);

    // @ts-ignore
    globalThis.window = window;

    const utils = render(<Wrapped {...props} />);
    expect(utils.container).toHaveTextContent('first post');
    expect(utils.container).toHaveTextContent('second post');

    // confirm we've batched if createContext has only been called once
    expect(createContext).toHaveBeenCalledTimes(1);
  });

  describe('`enabled: false` on query during ssr', () => {
    describe('useQuery', () => {
      test('query is not included in serialized state', async () => {
        await using ctx = createAppRouter();
        const { window } = global;

        // @ts-ignore
        delete globalThis.window;
        const { trpc, trpcClientOptions } = ctx;
        const App: AppType = () => {
          const query1 = trpc.postById.useQuery('1');
          // query2 depends only on query1 status
          const query2 = trpc.postById.useQuery('2', {
            enabled: query1.status === 'success',
          });
          return (
            <>
              <>{JSON.stringify(query1.data)}</>
              <>{JSON.stringify(query2.data)}</>
            </>
          );
        };

        const Wrapped = withTRPC({
          config: () => trpcClientOptions,
          ssr: true,
          ssrPrepass,
        })(App);

        const props = await Wrapped.getInitialProps!({
          AppTree: Wrapped,
          Component: <div />,
        } as any);

        globalThis.window = window;

        const utils = render(<Wrapped {...props} />);

        // when queryKey does not change query2 only fetched in the browser
        expect(utils.container).toHaveTextContent('first post');
        expect(utils.container).not.toHaveTextContent('second post');

        await vi.waitFor(() => {
          expect(utils.container).toHaveTextContent('first post');
          expect(utils.container).toHaveTextContent('second post');
        });
      });
      test('query is not serialized when disabled or ssr: false', async () => {
        await using ctx = createAppRouter();
        const { window } = global;

        // @ts-ignore
        delete globalThis.window;
        const { trpc, trpcClientOptions } = ctx;
        const App: AppType = () => {
          const query1 = trpc.postById.useQuery('1');
          // query2 depends only on query1 status
          const query2 = trpc.postById.useQuery('2', {
            trpc: {
              ssr: false,
            },
          });
          return (
            <>
              <>{JSON.stringify(query1.data)}</>
              <>{JSON.stringify(query2.data)}</>
            </>
          );
        };

        const Wrapped = withTRPC({
          config: () => trpcClientOptions,
          ssr: true,
          ssrPrepass,
        })(App);

        const props = (await Wrapped.getInitialProps!({
          AppTree: Wrapped,
          Component: <div />,
        } as any)) as {
          pageProps: {
            trpcState: DehydratedState;
          };
        };

        globalThis.window = window;

        const utils = render(<Wrapped {...(props as any)} />);

        // when queryKey does not change query2 only fetched in the browser
        expect(utils.container).toHaveTextContent('first post');
        expect(utils.container).not.toHaveTextContent('second post');
        const dehydratedQueries = props.pageProps.trpcState.queries;
        expect(dehydratedQueries).toHaveLength(1);
        expect((dehydratedQueries[0]!.queryKey[1] as any).input).toEqual('1');
      });

      test('queryKey changes', async () => {
        await using ctx = createAppRouter();
        const { window } = global;

        // @ts-ignore
        delete globalThis.window;
        const { trpc, trpcClientOptions } = ctx;
        const App: AppType = () => {
          const query1 = trpc.postById.useQuery('1');
          // query2 depends on data fetched by query1
          const query2 = trpc.postById.useQuery(
            // workaround of TS requiring a string param
            query1.data
              ? (parseInt(query1.data.id) + 1).toString()
              : 'definitely not a post id',
            {
              enabled: !!query1.data,
            },
          );
          return (
            <>
              <>{JSON.stringify(query1.data)}</>
              <>{JSON.stringify(query2.data)}</>
            </>
          );
        };

        const Wrapped = withTRPC({
          config: () => trpcClientOptions,
          ssr: true,
          ssrPrepass,
        })(App);

        const props = await Wrapped.getInitialProps!({
          AppTree: Wrapped,
          Component: <div />,
        } as any);

        globalThis.window = window;

        const utils = render(<Wrapped {...props} />);

        // when queryKey changes both queries are fetched on the server
        expect(utils.container).toHaveTextContent('first post');
        expect(utils.container).toHaveTextContent('second post');

        await vi.waitFor(() => {
          expect(utils.container).toHaveTextContent('first post');
          expect(utils.container).toHaveTextContent('second post');
        });
      });
    });

    describe('useInfiniteQuery', () => {
      test('queryKey does not change', async () => {
        await using ctx = createAppRouter();
        const { window } = global;

        // @ts-ignore
        delete globalThis.window;
        const { trpc, trpcClientOptions } = ctx;
        const App: AppType = () => {
          const query1 = trpc.paginatedPosts.useInfiniteQuery(
            { limit: 1 },
            {
              getNextPageParam: (lastPage) => lastPage.nextCursor,
            },
          );
          // query2 depends only on query1 status
          const query2 = trpc.paginatedPosts.useInfiniteQuery(
            { limit: 2 },
            {
              getNextPageParam: (lastPage) => lastPage.nextCursor,
              enabled: query1.status === 'success',
            },
          );
          return (
            <>
              <>{JSON.stringify(query1.data)}</>
              <>{JSON.stringify(query2.data)}</>
            </>
          );
        };

        const Wrapped = withTRPC({
          config: () => trpcClientOptions,
          ssr: true,
          ssrPrepass,
        })(App);

        const props = await Wrapped.getInitialProps!({
          AppTree: Wrapped,
          Component: <div />,
        } as any);

        globalThis.window = window;

        const utils = render(<Wrapped {...props} />);

        // when queryKey does not change query2 only fetched in the browser
        expect(utils.container).toHaveTextContent('first post');
        expect(utils.container).not.toHaveTextContent('second post');

        await vi.waitFor(() => {
          expect(utils.container).toHaveTextContent('first post');
          expect(utils.container).toHaveTextContent('second post');
        });
      });

      test('queryKey changes', async () => {
        await using ctx = createAppRouter();
        const { window } = global;

        // @ts-ignore
        delete globalThis.window;
        const { trpc, trpcClientOptions } = ctx;
        const App: AppType = () => {
          const query1 = trpc.paginatedPosts.useInfiniteQuery(
            { limit: 1 },
            {
              getNextPageParam: (lastPage) => lastPage.nextCursor,
            },
          );
          // query2 depends on data fetched by query1
          const query2 = trpc.paginatedPosts.useInfiniteQuery(
            { limit: query1.data ? query1.data.pageParams.length + 1 : 0 },
            {
              getNextPageParam: (lastPage) => lastPage.nextCursor,
              enabled: query1.status === 'success',
            },
          );
          return (
            <>
              <>{JSON.stringify(query1.data)}</>
              <>{JSON.stringify(query2.data)}</>
            </>
          );
        };

        const Wrapped = withTRPC({
          config: () => trpcClientOptions,
          ssr: true,
          ssrPrepass,
        })(App);

        const props = await Wrapped.getInitialProps!({
          AppTree: Wrapped,
          Component: <div />,
        } as any);

        globalThis.window = window;

        const utils = render(<Wrapped {...props} />);

        // when queryKey changes both queries are fetched on the server
        expect(utils.container).toHaveTextContent('first post');
        expect(utils.container).toHaveTextContent('second post');

        await vi.waitFor(() => {
          expect(utils.container).toHaveTextContent('first post');
          expect(utils.container).toHaveTextContent('second post');
        });
      });
    });
  });

  describe('responseMeta headers', () => {
    async function getResponseHeaders(headers: ResponseMeta['headers']) {
      await using ctx = createAppRouter();
      vi.stubGlobal('window', undefined);
      using _window = makeResource({}, () => {
        vi.unstubAllGlobals();
      });

      const App: AppType = () => null;
      const Wrapped = withTRPC({
        config: () => ctx.trpcClientOptions,
        ssr: true,
        ssrPrepass,
        responseMeta: () => ({ headers }),
      })(App);

      const res = new ServerResponse(new IncomingMessage(new Socket()));
      await Wrapped.getInitialProps!({
        AppTree: Wrapped,
        Component: <div />,
        ctx: { res },
      } as any);

      return { ...res.getHeaders() };
    }

    test('sets headers from a `Headers` instance', async () => {
      const headers = new Headers({ 'cache-control': 's-maxage=60' });
      headers.append('set-cookie', 'a=1');
      headers.append('set-cookie', 'b=2');

      expect(await getResponseHeaders(headers)).toEqual({
        'cache-control': 's-maxage=60',
        'set-cookie': ['a=1', 'b=2'],
      });
    });

    test('sets headers from an object', async () => {
      expect(
        await getResponseHeaders({
          'cache-control': 's-maxage=60',
          'set-cookie': ['a=1', 'b=2'],
          'x-unset': undefined,
        }),
      ).toEqual({
        'cache-control': 's-maxage=60',
        'set-cookie': ['a=1', 'b=2'],
      });
    });
  });

  describe('individual pages', () => {
    test('useQuery', async () => {
      await using ctx = createAppRouter();
      // @ts-ignore
      const { window } = global;

      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
      })(App);

      // @ts-ignore
      globalThis.window = window;

      const utils = render(<Wrapped />);
      expect(utils.container).not.toHaveTextContent('first post');

      // should eventually be fetched
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
    });
    test('useQuery - ssr', async () => {
      await using ctx = createAppRouter();
      // @ts-ignore
      const { window } = global;

      // @ts-ignore
      delete globalThis.window;
      const { trpc, trpcClientOptions } = ctx;
      const App = () => {
        const query = trpc.allPosts.useQuery();
        return <>{JSON.stringify(query.data)}</>;
      };

      const Wrapped = withTRPC({
        config: () => trpcClientOptions,
        ssr: true,
        ssrPrepass,
      })(App);

      // @ts-ignore
      globalThis.window = window;

      // ssr should not work

      const utils = render(<Wrapped />);
      expect(utils.container).not.toHaveTextContent('first post');

      // should eventually be fetched
      await vi.waitFor(() => {
        expect(utils.container).toHaveTextContent('first post');
      });
    });
  });
});
