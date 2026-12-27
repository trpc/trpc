// https://github.com/trpc/trpc/issues/8370
// @vitest-environment node
import { testServerAndClientResource } from '@trpc/client/__tests__/testClientResource';
import { httpLink, loggerLink } from '@trpc/client';
import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();
const appRouter = t.router({
  upload: t.procedure
    .input(
      z.custom<FormData>(
        // the server-side instance comes from undici, so check the tag
        (input) =>
          Object.prototype.toString.call(input) === '[object FormData]',
      ),
    )
    .mutation(({ input }) => ({
      tags: input.getAll('tag'),
      files: input.getAll('file').map((file) => (file as File).name),
    })),
});

test('loggerLink logs all values of repeated FormData fields', async () => {
  const logger = {
    log: vi.fn(),
    error: vi.fn(),
  };
  await using ctx = testServerAndClientResource(appRouter, {
    client: ({ httpUrl }) => ({
      links: [
        loggerLink({ console: logger, colorMode: 'none' }),
        httpLink({ url: httpUrl }),
      ],
    }),
  });

  const form = new FormData();
  form.append('tag', 'beach');
  form.append('tag', 'summer');
  form.append('name', 'trip');
  form.append('file', new File(['a'], 'a.txt'));
  form.append('file', new File(['b'], 'b.txt'));

  expect(await ctx.client.upload.mutate(form)).toEqual({
    tags: ['beach', 'summer'],
    files: ['a.txt', 'b.txt'],
  });

  const logged = logger.log.mock.calls[0]![1].input;
  expect(logged.tag).toEqual(['beach', 'summer']);
  expect(logged.name).toBe('trip');
  expect(logged.file.map((file: File) => file.name)).toEqual([
    'a.txt',
    'b.txt',
  ]);
});
