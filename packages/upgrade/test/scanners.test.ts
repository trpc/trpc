import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDirResource } from './__tempDir';
import { expect, it } from 'vitest';
import { scanProject } from '../src/lib/ast/scanners';

/** Writes a project with these files, and a tsconfig that includes them */
function writeProject(root: string, files: Record<string, string>) {
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true }, include: ['*.ts'] }),
  );
  for (const [name, source] of Object.entries(files)) {
    writeFileSync(join(root, name), source);
  }
}

const router = `export type AppRouter = { router: true };\n`;

it('finds the router type of the only setup', () => {
  using fixture = tempDirResource('trpc-upgrade-scan-');
  const root = fixture.dir;
  writeProject(root, {
    'router.ts': router,
    'trpc.ts': `import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from './router';
export const trpc = createTRPCReact<AppRouter>();
`,
  });
  expect(scanProject(root).routerType).toEqual({
    name: 'AppRouter',
    file: join(root, 'router.ts'),
    extension: '',
  });
});

it('finds none when another setup has a router type it cannot follow', () => {
  using fixture = tempDirResource('trpc-upgrade-scan-');
  const root = fixture.dir;
  writeProject(root, {
    'router.ts': router,
    'trpc.ts': `import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from './router';
export const trpc = createTRPCReact<AppRouter>();
`,
    'other.ts': `import { createTRPCReact } from '@trpc/react-query';
import type * as api from './router';
export const other = createTRPCReact<api.AppRouter>();
`,
  });
  expect(scanProject(root).routerType).toBeNull();
});

it('finds none when another setup calls the factory by an alias', () => {
  using fixture = tempDirResource('trpc-upgrade-scan-');
  const root = fixture.dir;
  writeProject(root, {
    'router.ts': router,
    'other-router.ts': `export type OtherRouter = { other: true };\n`,
    'trpc.ts': `import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from './router';
export const trpc = createTRPCReact<AppRouter>();
`,
    'other.ts': `import { createTRPCReact as createReact } from '@trpc/react-query';
import type { OtherRouter } from './other-router';
export const other = createReact<OtherRouter>();
`,
  });
  expect(scanProject(root).routerType).toBeNull();
});

it("finds the setup's name when it calls the factory by an alias", () => {
  using fixture = tempDirResource('trpc-upgrade-scan-');
  const root = fixture.dir;
  writeProject(root, {
    'router.ts': router,
    'trpc.ts': `import { createTRPCReact as createReact } from '@trpc/react-query';
import type { AppRouter } from './router';
export const api = createReact<AppRouter>();
`,
  });
  const { references, routerType } = scanProject(root);
  expect(references.importName).toBe('api');
  expect(routerType).toEqual({
    name: 'AppRouter',
    file: join(root, 'router.ts'),
    extension: '',
  });
});

it('finds the procedures used as infinite queries, in any file', () => {
  using fixture = tempDirResource('trpc-upgrade-scan-');
  const root = fixture.dir;
  writeProject(root, {
    'router.ts': router,
    'trpc.ts': `import { createTRPCReact } from '@trpc/react-query';
import type { AppRouter } from './router';
export const trpc = createTRPCReact<AppRouter>();
`,
    'list.ts': `import { trpc } from './trpc';
export const useList = () => trpc.post.list.useInfiniteQuery({});
export const useFeed = () => trpc['post'].feed.useSuspenseInfiniteQuery({});
export const useTags = () => trpc.useUtils().tag.all.getInfiniteData({});
`,
    'other.ts': `import { trpc } from './trpc';
export const useFeedOnce = () => trpc.post.feed.useQuery({});
export const useTagList = () => trpc.useQueries((t) => [t.tag.all({})]);
export const useById = () => trpc.post.byId.useQuery({});
`,
  });
  expect(scanProject(root).infiniteQueryUse).toEqual({
    'post.list': 'infinite',
    'post.feed': 'both',
    'tag.all': 'both',
  });
});
