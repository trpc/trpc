import { initTRPC } from '@trpc/server';
import { z } from 'zod';

// Test-only fixtures, not a codegen router: order-dependence and a
// shared-branch type graph that used to be walked exponentially.
const t = initTRPC.create();

type AnyShared = { id: string; anything: any };
type AnyWrapper = { shared: AnyShared };

export const AnyOrderOutFirst = t.router({
  getWrapper: t.procedure.query((): AnyWrapper => ({
    shared: { id: '1', anything: undefined },
  })),
  setShared: t.procedure
    .input(z.custom<AnyShared>())
    .mutation(({ input }) => input.id),
});

export const AnyOrderInFirst = t.router({
  setShared: t.procedure
    .input(z.custom<AnyShared>())
    .mutation(({ input }) => input.id),
  getWrapper: t.procedure.query((): AnyWrapper => ({
    shared: { id: '1', anything: undefined },
  })),
});

// Every layer references the previous one twice, so path-based walking
// revisits the leaf 2^30 times.
type Layer0 = { value: unknown };
type Layer1 = { left: Layer0; right: Layer0 };
type Layer2 = { left: Layer1; right: Layer1 };
type Layer3 = { left: Layer2; right: Layer2 };
type Layer4 = { left: Layer3; right: Layer3 };
type Layer5 = { left: Layer4; right: Layer4 };
type Layer6 = { left: Layer5; right: Layer5 };
type Layer7 = { left: Layer6; right: Layer6 };
type Layer8 = { left: Layer7; right: Layer7 };
type Layer9 = { left: Layer8; right: Layer8 };
type Layer10 = { left: Layer9; right: Layer9 };
type Layer11 = { left: Layer10; right: Layer10 };
type Layer12 = { left: Layer11; right: Layer11 };
type Layer13 = { left: Layer12; right: Layer12 };
type Layer14 = { left: Layer13; right: Layer13 };
type Layer15 = { left: Layer14; right: Layer14 };
type Layer16 = { left: Layer15; right: Layer15 };
type Layer17 = { left: Layer16; right: Layer16 };
type Layer18 = { left: Layer17; right: Layer17 };
type Layer19 = { left: Layer18; right: Layer18 };
type Layer20 = { left: Layer19; right: Layer19 };
type Layer21 = { left: Layer20; right: Layer20 };
type Layer22 = { left: Layer21; right: Layer21 };
type Layer23 = { left: Layer22; right: Layer22 };
type Layer24 = { left: Layer23; right: Layer23 };
type Layer25 = { left: Layer24; right: Layer24 };
type Layer26 = { left: Layer25; right: Layer25 };
type Layer27 = { left: Layer26; right: Layer26 };
type Layer28 = { left: Layer27; right: Layer27 };
type Layer29 = { left: Layer28; right: Layer28 };
type Layer30 = { left: Layer29; right: Layer29 };

export const DeepShared = t.router({
  deep: t.procedure.query((): Layer30 => ({}) as Layer30),
});

type Foo = { id: string; anything: any };

// Both procedures claim the name `FooInput`: the named type's input
// component and the fallback name derived from the `foo` procedure.
export const CollisionDirectionalFirst = t.router({
  named: t.procedure.input(z.custom<Foo>()).mutation(({ input }) => input.id),
  foo: t.procedure.input(z.any()).mutation(() => 1),
});

export const CollisionFallbackFirst = t.router({
  foo: t.procedure.input(z.any()).mutation(() => 1),
  named: t.procedure.input(z.custom<Foo>()).mutation(({ input }) => input.id),
});
