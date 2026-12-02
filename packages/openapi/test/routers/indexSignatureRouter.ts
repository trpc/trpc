import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();

interface NumericTree {
  [id: number]: NumericTree;
}

interface StringTree {
  [key: string]: StringTree;
}

interface NumberOrPrefixed {
  [id: number]: string;
  [key: `user_${string}`]: number;
}

export const IndexSignatureRouter = t.router({
  byId: t.procedure.query((): Record<number, string> => ({ 1: 'one' })),

  byPrefix: t.procedure.query((): Record<`user_${string}`, number> => ({
    user_1: 1,
  })),

  withName: t.procedure.query((): { name: string; [id: number]: boolean } => ({
    name: 'a',
    1: true,
  })),

  numericTree: t.procedure.query((): NumericTree => ({})),

  stringTree: t.procedure.query((): StringTree => ({})),

  numberOrPrefixed: t.procedure.query((): NumberOrPrefixed => ({
    1: 'one',
    user_a: 1,
  })),

  byKey: t.procedure.query((): Record<string, string> => ({ a: 'b' })),

  scores: t.procedure
    .input(z.object({ scores: z.record(z.number(), z.string()) }))
    .query(({ input }) => input.scores),

  lookup: t.procedure
    .input(z.record(z.number(), z.string()))
    .query(({ input }) => input),
});

export type IndexSignatureRouter = typeof IndexSignatureRouter;
