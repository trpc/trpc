import { testReactResource } from '../../__helpers';
import { initTRPC } from '@trpc/server';
import { makeResource } from '@trpc/server/unstable-core-do-not-import';
import { z } from 'zod';

let listAnswered = Promise.resolve();
let byIdCalls = 0;

export const t = initTRPC.create();
export const appRouter = t.router({
  post: {
    list: t.procedure.query(async () => {
      await listAnswered;
      return ['initial'];
    }),
    byId: t.procedure.input(z.object({ id: z.number() })).query(({ input }) => {
      byIdCalls++;
      if (byIdCalls > 1) {
        throw new Error('refetch failed');
      }
      return input;
    }),
  },
});

export const ctx = testReactResource(appRouter);
export const trpc = ctx.rq;
export const useTRPC = ctx.trq.useTRPC;

/** Holds `list` until it ends, and makes `byId` fail after its first call */
export function fixtureStateResource() {
  const { promise, resolve } = Promise.withResolvers<void>();
  listAnswered = promise;
  byIdCalls = 0;
  return makeResource({}, resolve);
}
