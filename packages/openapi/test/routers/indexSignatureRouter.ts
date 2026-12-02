import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();

export const IndexSignatureRouter = t.router({
  byId: t.procedure.query((): Record<number, string> => ({ 1: 'one' })),

  byPrefix: t.procedure.query((): Record<`user_${string}`, number> => ({
    user_1: 1,
  })),

  withName: t.procedure.query((): { name: string; [id: number]: boolean } => ({
    name: 'a',
    1: true,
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
