import { initTRPC } from '@trpc/server';
import { octetInputParser } from '@trpc/server/http';
import { z } from 'zod';

const t = initTRPC.create();

interface File {
  id: string;
  path: string;
}

export const NonJsonContentTypesRouter = t.router({
  formData: t.procedure
    .input(z.instanceof(FormData))
    .mutation(({ input }) => ({ keys: [...input.keys()] })),

  octet: t.procedure.input(octetInputParser).mutation(async ({ input }) => ({
    size: (await new Response(input).arrayBuffer()).byteLength,
  })),

  json: t.procedure
    .input(z.object({ name: z.string() }))
    .mutation(({ input }) => ({ name: input.name })),

  userFile: t.procedure
    .input(z.custom<File>())
    .mutation(({ input }) => ({ id: input.id })),
});
