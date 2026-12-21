import { initTRPC } from '@trpc/server';

const t = initTRPC.create();

// Node cannot parse `accessor`, so this class lives here rather than in a spec
// file. The generator still reads its types when the runtime import fails.
class Auto {
  id = 'x';
  accessor auto = 'hidden';
}

export const AppRouter = t.router({
  procedure: t.procedure.query(() => new Auto()),
});
