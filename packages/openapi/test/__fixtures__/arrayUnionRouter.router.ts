import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();

type ArrayUnion = { x: string }[] | { y: number }[];

export const ArrayUnionRouter = t.router({
  arrayOutput: t.procedure.query((): ArrayUnion => []),
  arrayInput: t.procedure
    .input(z.custom<ArrayUnion>())
    .mutation(({ input }) => input.length),
});
