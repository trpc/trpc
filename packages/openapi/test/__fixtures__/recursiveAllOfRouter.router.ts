import { initTRPC } from '@trpc/server';

const t = initTRPC.create();

type Fields = { id: string };
type Recursive = Promise<Recursive> & Fields;
type RecursiveOut = { value: Recursive | string };

export const RecursiveAllOfRouter = t.router({
  recursiveOutput: t.procedure.query((): RecursiveOut => ({ value: 'ok' })),
});
