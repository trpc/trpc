import { initTRPC } from '@trpc/server';
import { z } from 'zod';

// Test-only fixture: the same union type appears in a query output and in an
// error formatter's `data`. Whichever converts first must not set the policy
// for the other.
class SharedError extends Error {}

type SharedLeaf = { id: string; payload: any } | { id: 'ok' };
// A named object component: its union property is where the policy sticks.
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

export const ErrorFirst = t.router({
  withError: withShared.input(z.object({})).mutation(() => ({ ok: true })),
  queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
});

export const DataFirst = t.router({
  queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
  withError: withShared.input(z.object({})).mutation(() => ({ ok: true })),
});
