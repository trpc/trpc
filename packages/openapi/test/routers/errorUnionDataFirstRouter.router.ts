import { initTRPC } from '@trpc/server';
import { z } from 'zod';

// The query response converts before the error shape. The data policy must
// stay on the data component while the error keeps oneOf.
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
});

export type ErrorUnionDataFirstRouter = typeof ErrorUnionDataFirstRouter;
