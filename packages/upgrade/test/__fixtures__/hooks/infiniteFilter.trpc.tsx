import { testReactResource } from '../../__helpers';
import { initTRPC } from '@trpc/server';
import { z } from 'zod';

export const t = initTRPC.create();

let calls = 0;
const list = t.procedure
  .input(z.object({ tag: z.string(), cursor: z.number().nullish() }))
  .query(() => ({ items: [`fetch ${++calls}`], nextCursor: null }));

export const appRouter = t.router({
  post: { list, search: list },
});

export const ctx = testReactResource(appRouter);
export const trpc = ctx.rq;
export const useTRPC = ctx.trq.useTRPC;
