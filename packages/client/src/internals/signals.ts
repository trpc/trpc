import type { Maybe } from '@trpc/server/unstable-core-do-not-import';

/**
 * Like `Promise.all()` but for abort signals
 * - When all signals have been aborted, the merged signal will be aborted
 * - If one signal is `null`, no signal will be aborted
 */
export function allAbortSignals(...signals: Maybe<AbortSignal>[]): AbortSignal {
  const ac = new AbortController();

  const count = signals.length;

  let abortedCount = 0;

  // the merged signal aborts with the reason of the signal that aborted last
  const onAbort = (signal: AbortSignal) => {
    if (++abortedCount === count) {
      ac.abort(signal.reason);
    }
  };

  for (const signal of signals) {
    if (signal?.aborted) {
      onAbort(signal);
    } else {
      signal?.addEventListener('abort', () => onAbort(signal), {
        once: true,
      });
    }
  }

  return ac.signal;
}

/**
 * Like `Promise.race` but for abort signals
 *
 * Basically, a ponyfill for
 * [`AbortSignal.any`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static).
 */
export function raceAbortSignals(
  ...signals: Maybe<AbortSignal>[]
): AbortSignal {
  return raceAbortSignalsWithCleanup(...signals).signal;
}

// Completion can release input listeners without aborting a consumed response.
export function raceAbortSignalsWithCleanup(...signals: Maybe<AbortSignal>[]) {
  const ac = new AbortController();
  const cleanup = () => {
    for (const signal of signals) {
      signal?.removeEventListener('abort', onAbort);
    }
  };
  const onAbort = () => {
    cleanup();
    // like `AbortSignal.any()`, abort with the reason of the signal that aborted
    ac.abort(signals.find((signal) => signal?.aborted)?.reason);
  };

  for (const signal of signals) {
    if (signal?.aborted) {
      onAbort();
      break;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  }

  return { signal: ac.signal, cleanup };
}

export function abortSignalToPromise(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/**
 * Polyfill for DOMException with AbortError name
 */
class AbortError extends Error {
  constructor() {
    const name = 'AbortError';
    super(name);
    this.name = name;
    this.message = name;
  }
}

/**
 * Polyfill for `signal.throwIfAborted()`
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/throwIfAborted
 */
export const throwIfAborted = (signal: Maybe<AbortSignal>) => {
  if (!signal?.aborted) {
    return;
  }
  // If available, use the native implementation
  signal.throwIfAborted?.();

  // If we have `DOMException`, use it
  if (typeof DOMException !== 'undefined') {
    throw new DOMException('AbortError', 'AbortError');
  }

  // Otherwise, use our own implementation
  throw new AbortError();
};
