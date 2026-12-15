import { EventEmitter } from 'events';
import type * as http from 'http';
import { expect, test, vi } from 'vitest';
import { initTRPC } from '../../@trpc/server';
import { nodeHTTPRequestHandler } from './nodeHTTPRequestHandler';

function createMockRes() {
  const emitter = new EventEmitter();
  const end = vi.fn((_chunk?: unknown) => {
    res.emit('finish');
    return res;
  });
  const res = Object.assign(emitter, {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    end,
  }) as unknown as http.ServerResponse;
  return { res, end };
}

test('internal_exceptionHandler handles errorFormatter without data.httpStatus', async () => {
  const t = initTRPC.create({
    errorFormatter({ shape }) {
      return {
        code: shape.code,
        message: shape.message,
      } as any;
    },
  });
  const appRouter = t.router({});

  const req = Object.assign(new EventEmitter(), {
    headers: { host: 'bad host' },
    url: '/test',
    method: 'GET',
    socket: new EventEmitter(),
  }) as http.IncomingMessage;
  const { res, end } = createMockRes();

  await expect(
    nodeHTTPRequestHandler({
      router: appRouter,
      req,
      res,
      path: 'test',
    }),
  ).resolves.toBeUndefined();

  expect(res.statusCode).toBe(400);
  expect(end).toHaveBeenCalledOnce();
});
