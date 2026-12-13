import { initTRPC } from '@trpc/server';

const t = initTRPC.create();

export const AppRouter = t.router({
  greeting: t.procedure.query(() => 'hello'),
});
