/* oxlint-disable typescript/no-non-null-assertion */

type BatchItem<TKey, TValue> = {
  /** Why the item's signal aborted before its batch was sent, or `null`. */
  abortReason: { reason: unknown } | null;
  /** Stops watching the signal once the item has been dispatched. */
  release: () => void;
  key: TKey;
  resolve: ((value: TValue) => void) | null;
  reject: ((error: Error) => void) | null;
  batch: Batch<TKey, TValue> | null;
};
type Batch<TKey, TValue> = {
  items: BatchItem<TKey, TValue>[];
};
export type BatchLoader<TKey, TValue> = {
  validate: (keys: TKey[]) => boolean;
  fetch: (keys: TKey[]) => Promise<TValue[] | Promise<TValue>[]>;
};

/**
 * A function that should never be called unless we messed something up.
 */
const throwFatalError = () => {
  throw new Error(
    'Something went wrong. Please submit an issue at https://github.com/trpc/trpc/issues/new',
  );
};

/**
 * Dataloader that's very inspired by https://github.com/graphql/dataloader
 * Less configuration, no caching, and allows you to cancel requests
 * When cancelling a single fetch the whole batch will be cancelled only when _all_ items are cancelled
 */
export function dataLoader<TKey, TValue>(
  batchLoader: BatchLoader<TKey, TValue>,
) {
  let pendingItems: BatchItem<TKey, TValue>[] | null = null;
  let dispatchTimer: ReturnType<typeof setTimeout> | null = null;

  const destroyTimerAndPendingItems = () => {
    clearTimeout(dispatchTimer as any);
    dispatchTimer = null;
    pendingItems = null;
  };

  /** Rejects an item aborted before its batch was sent, which leaves it out of the request. */
  function rejectIfAborted(item: BatchItem<TKey, TValue>) {
    if (!item.abortReason) {
      return false;
    }
    item.reject?.(item.abortReason.reason as Error);
    return true;
  }

  /**
   * Iterate through the items and split them into groups based on the `batchLoader`'s validate function
   */
  function groupItems(items: BatchItem<TKey, TValue>[]) {
    const groupedItems: BatchItem<TKey, TValue>[][] = [[]];
    let index = 0;
    while (true) {
      const item = items[index];
      if (!item) {
        // we're done
        break;
      }
      const lastGroup = groupedItems[groupedItems.length - 1]!;

      if (rejectIfAborted(item)) {
        index++;
        continue;
      }

      let isValid: boolean;
      try {
        isValid = batchLoader.validate(
          lastGroup.concat(item).map((it) => it.key),
        );
      } catch (cause) {
        item.reject?.(cause as Error);
        index++;
        continue;
      }

      if (isValid) {
        lastGroup.push(item);
        index++;
        continue;
      }

      if (lastGroup.length === 0) {
        item.reject?.(new Error('Input is too big for a single dispatch'));
        index++;
        continue;
      }
      // Create new group, next iteration will try to add the item to that
      groupedItems.push([]);
    }
    return groupedItems;
  }

  function dispatch() {
    const dispatched = pendingItems!;
    const groupedItems = groupItems(dispatched);
    destroyTimerAndPendingItems();
    // Signals stay watched until each group is sent: `validate` runs the
    // transformer and an earlier group's `fetch` runs `headers`, and either
    // can abort a call already grouped.
    const grouped = new Set(groupedItems.flat());
    for (const item of dispatched) {
      if (!grouped.has(item)) {
        item.release();
      }
    }

    // Create batches for each group of items
    for (const group of groupedItems) {
      const items = group.filter((item) => !rejectIfAborted(item));
      for (const item of group) {
        item.release();
      }
      if (!items.length) {
        continue;
      }
      const batch: Batch<TKey, TValue> = {
        items,
      };
      for (const item of items) {
        item.batch = batch;
      }
      const promise = batchLoader.fetch(batch.items.map((_item) => _item.key));

      promise
        .then(async (result) => {
          await Promise.all(
            result.map(async (valueOrPromise, index) => {
              const item = batch.items[index]!;
              try {
                const value = await Promise.resolve(valueOrPromise);

                item.resolve?.(value);
              } catch (cause) {
                item.reject?.(cause as Error);
              }

              item.batch = null;
              item.reject = null;
              item.resolve = null;
            }),
          );

          for (const item of batch.items) {
            item.reject?.(new Error('Missing result'));
            item.batch = null;
          }
        })
        .catch((cause) => {
          for (const item of batch.items) {
            item.reject?.(cause);
            item.batch = null;
          }
        });
    }
  }
  function load(key: TKey, signal: AbortSignal | null): Promise<TValue> {
    const item: BatchItem<TKey, TValue> = {
      abortReason: null,
      release: () => {
        // nothing to release without a signal
      },
      key,
      batch: null,
      resolve: throwFatalError,
      reject: throwFatalError,
    };

    const promise = new Promise<TValue>((resolve, reject) => {
      item.reject = reject;
      item.resolve = resolve;

      pendingItems ??= [];
      pendingItems.push(item);
    });

    if (signal?.aborted) {
      item.abortReason = { reason: signal.reason };
    } else if (signal) {
      const onAbort = () => {
        item.abortReason = { reason: signal.reason };
      };
      signal.addEventListener('abort', onAbort, { once: true });
      item.release = () => signal.removeEventListener('abort', onAbort);
    }

    dispatchTimer ??= setTimeout(dispatch);

    return promise;
  }

  return {
    load,
  };
}
