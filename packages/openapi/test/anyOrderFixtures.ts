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
  deepIn: t.procedure.input(z.custom<Layer30>()).mutation(() => 1),
});

// The same shared-branch shape with a leaf that has no any/unknown property,
// so reachability must visit every node before returning false.
type NoAny0 = { id: string };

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
type NoAny1 = { left: NoAny0; right: NoAny0 };
type NoAny2 = { left: NoAny1; right: NoAny1 };
type NoAny3 = { left: NoAny2; right: NoAny2 };
type NoAny4 = { left: NoAny3; right: NoAny3 };
type NoAny5 = { left: NoAny4; right: NoAny4 };
type NoAny6 = { left: NoAny5; right: NoAny5 };
type NoAny7 = { left: NoAny6; right: NoAny6 };
type NoAny8 = { left: NoAny7; right: NoAny7 };
type NoAny9 = { left: NoAny8; right: NoAny8 };
type NoAny10 = { left: NoAny9; right: NoAny9 };
type NoAny11 = { left: NoAny10; right: NoAny10 };
type NoAny12 = { left: NoAny11; right: NoAny11 };
type NoAny13 = { left: NoAny12; right: NoAny12 };
type NoAny14 = { left: NoAny13; right: NoAny13 };
type NoAny15 = { left: NoAny14; right: NoAny14 };
type NoAny16 = { left: NoAny15; right: NoAny15 };
type NoAny17 = { left: NoAny16; right: NoAny16 };
type NoAny18 = { left: NoAny17; right: NoAny17 };
type NoAny19 = { left: NoAny18; right: NoAny18 };
type NoAny20 = { left: NoAny19; right: NoAny19 };
type NoAny21 = { left: NoAny20; right: NoAny20 };
type NoAny22 = { left: NoAny21; right: NoAny21 };
type NoAny23 = { left: NoAny22; right: NoAny22 };
type NoAny24 = { left: NoAny23; right: NoAny23 };
type NoAny25 = { left: NoAny24; right: NoAny24 };
type NoAny26 = { left: NoAny25; right: NoAny25 };
type NoAny27 = { left: NoAny26; right: NoAny26 };
type NoAny28 = { left: NoAny27; right: NoAny27 };
type NoAny29 = { left: NoAny28; right: NoAny28 };
type NoAny30 = { left: NoAny29; right: NoAny29 };

export const DeepInput = t.router({
  deepIn: t.procedure.input(z.custom<NoAny30>()).mutation(() => 1),
});

// Two 15-level chains, four required links each. The leaves only differ in
// an optional property, so the branches overlap and pair visits would be
// 4^15 without memoisation.
type PerfLeft0 = { x?: string };
type PerfRight0 = { x?: number };
type PerfLeft1 = { a: PerfLeft0; b: PerfLeft0; c: PerfLeft0; d: PerfLeft0 };
type PerfRight1 = {
  a: PerfRight0;
  b: PerfRight0;
  c: PerfRight0;
  d: PerfRight0;
};
type PerfLeft2 = { a: PerfLeft1; b: PerfLeft1; c: PerfLeft1; d: PerfLeft1 };
type PerfRight2 = {
  a: PerfRight1;
  b: PerfRight1;
  c: PerfRight1;
  d: PerfRight1;
};
type PerfLeft3 = { a: PerfLeft2; b: PerfLeft2; c: PerfLeft2; d: PerfLeft2 };
type PerfRight3 = {
  a: PerfRight2;
  b: PerfRight2;
  c: PerfRight2;
  d: PerfRight2;
};
type PerfLeft4 = { a: PerfLeft3; b: PerfLeft3; c: PerfLeft3; d: PerfLeft3 };
type PerfRight4 = {
  a: PerfRight3;
  b: PerfRight3;
  c: PerfRight3;
  d: PerfRight3;
};
type PerfLeft5 = { a: PerfLeft4; b: PerfLeft4; c: PerfLeft4; d: PerfLeft4 };
type PerfRight5 = {
  a: PerfRight4;
  b: PerfRight4;
  c: PerfRight4;
  d: PerfRight4;
};
type PerfLeft6 = { a: PerfLeft5; b: PerfLeft5; c: PerfLeft5; d: PerfLeft5 };
type PerfRight6 = {
  a: PerfRight5;
  b: PerfRight5;
  c: PerfRight5;
  d: PerfRight5;
};
type PerfLeft7 = { a: PerfLeft6; b: PerfLeft6; c: PerfLeft6; d: PerfLeft6 };
type PerfRight7 = {
  a: PerfRight6;
  b: PerfRight6;
  c: PerfRight6;
  d: PerfRight6;
};
type PerfLeft8 = { a: PerfLeft7; b: PerfLeft7; c: PerfLeft7; d: PerfLeft7 };
type PerfRight8 = {
  a: PerfRight7;
  b: PerfRight7;
  c: PerfRight7;
  d: PerfRight7;
};
type PerfLeft9 = { a: PerfLeft8; b: PerfLeft8; c: PerfLeft8; d: PerfLeft8 };
type PerfRight9 = {
  a: PerfRight8;
  b: PerfRight8;
  c: PerfRight8;
  d: PerfRight8;
};
type PerfLeft10 = { a: PerfLeft9; b: PerfLeft9; c: PerfLeft9; d: PerfLeft9 };
type PerfRight10 = {
  a: PerfRight9;
  b: PerfRight9;
  c: PerfRight9;
  d: PerfRight9;
};
type PerfLeft11 = {
  a: PerfLeft10;
  b: PerfLeft10;
  c: PerfLeft10;
  d: PerfLeft10;
};
type PerfRight11 = {
  a: PerfRight10;
  b: PerfRight10;
  c: PerfRight10;
  d: PerfRight10;
};
type PerfLeft12 = {
  a: PerfLeft11;
  b: PerfLeft11;
  c: PerfLeft11;
  d: PerfLeft11;
};
type PerfRight12 = {
  a: PerfRight11;
  b: PerfRight11;
  c: PerfRight11;
  d: PerfRight11;
};
type PerfLeft13 = {
  a: PerfLeft12;
  b: PerfLeft12;
  c: PerfLeft12;
  d: PerfLeft12;
};
type PerfRight13 = {
  a: PerfRight12;
  b: PerfRight12;
  c: PerfRight12;
  d: PerfRight12;
};
type PerfLeft14 = {
  a: PerfLeft13;
  b: PerfLeft13;
  c: PerfLeft13;
  d: PerfLeft13;
};
type PerfRight14 = {
  a: PerfRight13;
  b: PerfRight13;
  c: PerfRight13;
  d: PerfRight13;
};
type PerfLeft15 = {
  a: PerfLeft14;
  b: PerfLeft14;
  c: PerfLeft14;
  d: PerfLeft14;
};
type PerfRight15 = {
  a: PerfRight14;
  b: PerfRight14;
  c: PerfRight14;
  d: PerfRight14;
};

type PerfUnion = PerfLeft15 | PerfRight15;

export const PerfUnionRouter = t.router({
  perf: t.procedure.query((): PerfUnion => ({}) as PerfUnion),
});
