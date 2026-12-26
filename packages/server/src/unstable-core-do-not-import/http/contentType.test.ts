import { initTRPC } from '../initTRPC';
import { getAcceptHeader } from './contentType';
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
  });

  expect(res.status).toBe(415);
  const json = (await res.json()) as { error: { message: string } };
  expect(json.error.message).toBe(
    'Unsupported content-type "application/x-www-form-urlencoded"',
  );
});

test('reads the jsonl media type in the Accept header case-insensitively', () => {
  // media types are case-insensitive
  // @see https://www.rfc-editor.org/rfc/rfc9110#section-8.3.1
  const headers = new Headers({ accept: 'Application/JSONL' });

  expect(getAcceptHeader(headers)).toBe('application/jsonl');
});

test('reads the jsonl media type when the Accept entry carries parameters', () => {
  const headers = new Headers({ accept: 'application/jsonl; q=0.9' });

  expect(getAcceptHeader(headers)).toBe('application/jsonl');
});

test('ignores an Accept entry with a zero quality value', () => {
  const headers = new Headers({
    accept: 'application/json, application/jsonl;q=0',
  });

  expect(getAcceptHeader(headers)).toBe(null);
});

test('does not split an Accept entry inside a quoted parameter value', () => {
  const headers = new Headers({
    accept:
      'application/json;profile="https://example.com/a,application/jsonl;v=1"',
  });

  expect(getAcceptHeader(headers)).toBe(null);
});

test('ignores an Accept entry whose quality value is zero with decimals', () => {
  const headers = new Headers({ accept: 'application/jsonl;q=0.000' });

  expect(getAcceptHeader(headers)).toBe(null);
});

test('keeps an empty trpc-accept header from falling back to Accept', () => {
  const headers = new Headers({
    'trpc-accept': '',
    accept: 'application/jsonl',
  });

  expect(getAcceptHeader(headers)).toBe('');
});

test('still finds a jsonl entry after an unterminated quoted parameter', () => {
  const headers = new Headers({
    accept: 'application/json;a="x, application/jsonl',
  });

  expect(getAcceptHeader(headers)).toBe('application/jsonl');
});

test('only accepts a well-formed quality value', () => {
  const header = (value: string) => new Headers({ accept: value });

  expect(getAcceptHeader(header('application/jsonl;q=1'))).toBe(
    'application/jsonl',
  );
  expect(getAcceptHeader(header('application/jsonl;q=0.5'))).toBe(
    'application/jsonl',
  );
  expect(getAcceptHeader(header('application/jsonl;q=1.5'))).toBe(null);
  expect(getAcceptHeader(header('application/jsonl;q=Infinity'))).toBe(null);
  expect(getAcceptHeader(header('application/jsonl;q'))).toBe(null);
});
