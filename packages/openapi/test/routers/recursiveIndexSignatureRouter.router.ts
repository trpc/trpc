import { initTRPC } from '@trpc/server';

const t = initTRPC.create();

// Its own router, not part of `edgeCaseRouter`: on main these overflowed the
// stack, which took the whole document down with them.
interface NumericTree {
  [id: number]: NumericTree;
}

interface StringTree {
  [key: string]: StringTree;
}

export const RecursiveIndexSignatureRouter = t.router({
  numericTree: t.procedure.query((): NumericTree => ({ 1: {} })),

  stringTree: t.procedure.query((): StringTree => ({ a: {} })),
});

export type RecursiveIndexSignatureRouter =
  typeof RecursiveIndexSignatureRouter;
