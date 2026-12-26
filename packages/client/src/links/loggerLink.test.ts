import { describe, expect, test, vi } from 'vitest';
import { observable } from '@trpc/server/observable';
import { loggerLink } from './loggerLink';

describe('loggerLink', () => {
  test('preserves repeated FormData fields', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const group = vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {});
    const groupEnd = vi.spyOn(console, 'groupEnd').mockImplementation(() => {});
    const link = loggerLink()({} as any);
    const formData = new FormData();
    formData.append('tag', 'a');
    formData.append('tag', 'b');
    formData.append('name', 'x');
    const op: any = { id: 1, type: 'mutation', path: 'upload', input: formData, context: {} };
    await new Promise<void>((resolve) => {
      link({ op, next: () => observable((observer) => { observer.next({ result: { data: null } } as any); observer.complete(); }) }).subscribe({ complete: resolve });
    });
    const args = [...log.mock.calls.flat(), ...group.mock.calls.flat()];
    expect(JSON.stringify(args)).toContain('"tag":["a","b"]');
    log.mockRestore(); group.mockRestore(); groupEnd.mockRestore();
  });
});
