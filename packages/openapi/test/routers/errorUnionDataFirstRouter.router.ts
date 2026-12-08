import { initTRPC } from '@trpc/server';
import { z } from 'zod';

// The query response converts before the error shape; both use the same
// overlap policy.
class SharedError extends Error {}

type SharedLeaf = { id: string; payload: any } | { id: 'ok' };
type Shared = { value: SharedLeaf };

const t = initTRPC.create();

const withShared = t.procedure.errors((opts) => {
  if (opts.error.cause instanceof SharedError) {
    return {
      ...opts.shape,
      data: {
        ...opts.shape.data,
        shared: { value: { id: 'ok' } } as Shared,
      },
    };
  }
  return undefined;
});

export const ErrorUnionDataFirstRouter = t.router({
  queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
  withError: withShared.input(z.object({})).mutation(() => ({ ok: true })),
  throwsShared: withShared.input(z.object({})).mutation(() => {
    throw new SharedError('shared');
  }),
});

export type ErrorUnionDataFirstRouter = typeof ErrorUnionDataFirstRouter;
