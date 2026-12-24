import type {
  AnyTRPCProcedure,
  AnyTRPCRouter,
  StrictAnyTRPCRouter,
  TRPCRouterRecord,
} from '@trpc/server';
import { initTRPC } from '@trpc/server';

const t = initTRPC.create();

const appRouter = t.router({
  hello: t.procedure.query(() => 'world'),
  post: t.router({
    byId: t.procedure.mutation(() => 'post'),
  }),
});

function getType(procedure: AnyTRPCProcedure) {
  return procedure._def.type;
}

test('StrictAnyTRPCRouter types procedures and record', () => {
  type Def = StrictAnyTRPCRouter['_def'];
  expectTypeOf<Def['procedures']>().toEqualTypeOf<
    Record<string, AnyTRPCProcedure>
  >();
  expectTypeOf<Def['record']>().toEqualTypeOf<TRPCRouterRecord>();
  expectTypeOf<Def['_config']['$types']['ctx']>().toBeAny();
});

test('reads procedures in plain code', () => {
  const loose: AnyTRPCRouter = appRouter;
  const router: StrictAnyTRPCRouter = loose;

  const types = Object.entries(router._def.procedures).map(([path, p]) => {
    expectTypeOf(p).toEqualTypeOf<AnyTRPCProcedure>();
    expect(getType(p)).toBe(p._def.type);
    return [path, p._def.type];
  });

  // flat, keyed by path
  expect(types).toEqual([
    ['hello', 'query'],
    ['post.byId', 'mutation'],
  ]);
});

test('reads procedures in a generic function', () => {
  function inspect<T extends AnyTRPCRouter>(router: T, path: string) {
    const strict: StrictAnyTRPCRouter = router;
    const p = strict._def.procedures[path]!;
    expectTypeOf(p).toEqualTypeOf<AnyTRPCProcedure>();
    // @ts-expect-error a procedure has no such property
    void p._def.nope;
    return { type: p._def.type, passed: getType(p) };
  }

  expect(inspect(appRouter, 'hello')).toEqual({
    type: 'query',
    passed: 'query',
  });
  expect(inspect(appRouter, 'post.byId')).toEqual({
    type: 'mutation',
    passed: 'mutation',
  });
});

test('AnyTRPCRouter stays loose', () => {
  expectTypeOf<AnyTRPCRouter['_def']['procedures']>().toBeAny();
  expectTypeOf<AnyTRPCRouter['_def']['record']>().toBeAny();

  function inspect<T extends AnyTRPCRouter>(router: T) {
    const p = router._def.procedures['post.byId'];
    return [p._def.type, getType(p), router._def.record.post.byId._def.type];
  }

  expect(inspect(appRouter)).toEqual(['mutation', 'mutation', 'mutation']);
});
