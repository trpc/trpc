import { fakeTimersResource } from '@trpc/server/__tests__/fakeTimersResource';
import { waitError } from '@trpc/server/__tests__/waitError';
import { dataLoader } from '@trpc/client/internals/dataLoader';

describe('basic', () => {
  function setup() {
    const fetchFn = vi.fn();
    const validateFn = vi.fn();
    const loader = dataLoader<number, number>({
      validate: () => {
        validateFn();
        return true;
      },
      fetch: (keys) => {
        fetchFn(keys);
        return new Promise((resolve) => {
          resolve(keys.map((v) => v + 1));
        });
      },
    });
    return { fetchFn, validateFn, loader };
  }

  test('no time between calls', async () => {
    const { fetchFn, validateFn, loader } = setup();
    const $result = await Promise.all([
      loader.load(1, null),
      loader.load(2, null),
    ]);
    expect($result).toEqual([2, 3]);
    expect(validateFn.mock.calls.length).toMatchInlineSnapshot(`2`);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenNthCalledWith(1, [1, 2]);
  });

  test('time between calls', async () => {
    using fakeTimers = fakeTimersResource();
    const { fetchFn, validateFn, loader } = setup();
    const res1 = loader.load(3, null);
    await fakeTimers.advanceTimersByTimeAsync(0);

    const res2 = loader.load(4, null);
    await fakeTimers.advanceTimersByTimeAsync(0);

    const $result = await Promise.all([res1, res2]);

    expect($result).toEqual([4, 5]);
    expect(validateFn.mock.calls.length).toMatchInlineSnapshot(`2`);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn).toHaveBeenNthCalledWith(1, [3]);
    expect(fetchFn).toHaveBeenNthCalledWith(2, [4]);
  });
});

test('errors', async () => {
  const loader = dataLoader<number, number>({
    validate: () => true,
    fetch: () => {
      return new Promise((_resolve, reject) => {
        reject(new Error('Some error'));
      });
    },
  });

  const result1 = loader.load(1, null);
  const result2 = loader.load(2, null);

  await expect(result1).rejects.toMatchInlineSnapshot(`[Error: Some error]`);
  await expect(result2).rejects.toMatchInlineSnapshot(`[Error: Some error]`);
});

describe('validation', () => {
  test('a throwing validator rejects the item and allows later batches', async () => {
    using fakeTimers = fakeTimersResource();
    const error = new Error('Cannot serialize input');
    const fetch = vi.fn(async (keys: number[]) => keys);
    const loader = dataLoader<number, number>({
      validate: (keys) => {
        if (keys.includes(0)) {
          throw error;
        }
        return true;
      },
      fetch,
    });

    const result = waitError(loader.load(0, null));
    await fakeTimers.advanceTimersByTimeAsync(0);
    expect(await result).toBe(error);
    expect(fetch).not.toHaveBeenCalled();

    const next = loader.load(1, null);
    await fakeTimers.advanceTimersByTimeAsync(0);
    expect(await next).toBe(1);
    expect(fetch).toHaveBeenCalledExactlyOnceWith([1]);
  });

  function setup() {
    const validateFn = vi.fn();
    const fetchFn = vi.fn();
    const loader = dataLoader<number, number>({
      validate: (keys) => {
        validateFn(keys);
        const sum = keys.reduce((acc, key) => acc + key, 0);
        return sum < 10;
      },
      fetch: (keys) => {
        fetchFn(keys);
        return new Promise((resolve) => {
          resolve(keys.map((v) => v + 1));
        });
      },
    });
    return { validateFn, fetchFn, loader };
  }

  test('1', async () => {
    const { validateFn, loader } = setup();
    const $result = await Promise.all([
      loader.load(1, null),
      loader.load(9, null),
      loader.load(0, null),
    ]);
    expect($result).toEqual([2, 10, 1]);
    expect(validateFn.mock.calls.length).toMatchInlineSnapshot(`4`);
  });

  test('2', async () => {
    const { validateFn, fetchFn, loader } = setup();
    const $result = await Promise.all([
      loader.load(2, null),
      loader.load(9, null),
      loader.load(3, null),
      loader.load(4, null),
      loader.load(5, null),
      loader.load(1, null),
    ]);
    expect($result).toMatchInlineSnapshot(`
      Array [
        3,
        10,
        4,
        5,
        6,
        2,
      ]
    `);
    expect(validateFn.mock.calls.length).toMatchInlineSnapshot(`9`);
    expect(fetchFn.mock.calls.length).toMatchInlineSnapshot(`4`);
  });

  test('too large', async () => {
    const { loader } = setup();
    const $result = await waitError(loader.load(13, null));
    expect($result).toMatchInlineSnapshot(
      `[Error: Input is too big for a single dispatch]`,
    );
  });
});

test('leaves out an item whose signal aborts while its batch is validated', async () => {
  const ac = new AbortController();
  const fetch = vi.fn(async (keys: number[]) => keys);
  const loader = dataLoader<number, number>({
    validate: (keys) => {
      // like a transformer that aborts a call while it serializes the batch
      if (keys.length === 2) {
        ac.abort();
      }
      return true;
    },
    fetch,
  });

  const aborted = loader.load(1, ac.signal);
  const kept = loader.load(2, null);

  await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
  await expect(kept).resolves.toBe(2);
  expect(fetch.mock.calls).toEqual([[[2]]]);
});

test('leaves out an item of a later batch whose signal aborts while an earlier batch is fetched', async () => {
  const ac = new AbortController();
  const fetch = vi.fn(async (keys: number[]) => {
    // like a `headers` callback that aborts a call of the next batch
    if (keys.includes(1)) {
      ac.abort();
    }
    return keys;
  });
  const loader = dataLoader<number, number>({
    validate: (keys) => keys.length <= 1,
    fetch,
  });

  const first = loader.load(1, null);
  const aborted = loader.load(2, ac.signal);

  await expect(first).resolves.toBe(1);
  await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch.mock.calls).toEqual([[[1]]]);
});
