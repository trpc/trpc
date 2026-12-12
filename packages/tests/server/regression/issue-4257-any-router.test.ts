import type {
  AnyTRPCProcedure,
  AnyTRPCRouter,
  TRPCRouterRecord,
} from '@trpc/server';
import { initTRPC } from '@trpc/server';

// Code that is generic over a router - an adapter, a plugin, a helper that
// walks the tree - only knows `AnyTRPCRouter`. Its procedures and records
// used to be `any`, so anything read off them went unchecked.

const t = initTRPC.create();

const appRouter = t.router({
  hello: t.procedure.query(() => 'world'),
  post: t.router({
    byId: t.procedure.query(() => 'post'),
  }),
});

function countProcedures<TRouter extends AnyTRPCRouter>(router: TRouter) {
  return Object.keys(router._def.procedures).length;
}

function findRecord<TRouter extends AnyTRPCRouter>(
  router: TRouter,
  path: string,
) {
  return router._def.record[path];
}

test('procedures and records are typed, not `any`, through AnyTRPCRouter', () => {
  expectTypeOf<
    AnyTRPCRouter['_def']['procedures']
  >().toEqualTypeOf<TRPCRouterRecord>();
  expectTypeOf<
    AnyTRPCRouter['_def']['record']
  >().toEqualTypeOf<TRPCRouterRecord>();

  // one entry is a procedure or a nested record, never `any`
  expectTypeOf<TRPCRouterRecord[string]>().toMatchTypeOf<
    AnyTRPCProcedure | TRPCRouterRecord
  >();

  // a concrete router still satisfies the loosened constraint
  expectTypeOf(appRouter).toMatchTypeOf<AnyTRPCRouter>();

  expect(countProcedures(appRouter)).toBe(2);
  expect(findRecord(appRouter, 'hello')).toBeDefined();
});
