import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();

export const AppRouter = t.router({
  greeting: t.procedure
    .input(z.object({ name: z.string() }))
    .query(({ input }) => `Hello ${input.name}`),
});

export const NamedExportRouter = t.router({
  ping: t.procedure.query(() => 'pong'),
});
