import { initTRPC } from '../initTRPC';
import { resolveResponse } from './resolveResponse';

const t = initTRPC.create();
const router = t.router({
  save: t.procedure.mutation(() => 'saved'),
});

test('an unsupported content-type error message quotes the whole header', async () => {
  const res = await resolveResponse({
    router,
    req: new Request('http://localhost/save', {
      method: 'POST',
      body: 'a=1',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    }),
    path: 'save',
    createContext: async () => ({}),
    error: null,
    onError() {},
  });

  expect(res.status).toBe(415);
  const json = (await res.json()) as { error: { message: string } };
  expect(json.error.message).toBe(
    'Unsupported content-type "application/x-www-form-urlencoded"',
  );
});
