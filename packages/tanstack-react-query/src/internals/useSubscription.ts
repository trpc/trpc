import { hashKey } from '@tanstack/react-query';
import type { Unsubscribable } from '@trpc/server/observable';
import { noop } from '@trpc/server/unstable-core-do-not-import';
import * as React from 'react';
import type {
  TRPCSubscriptionOptionsOut,
  TRPCSubscriptionResult,
} from './subscriptionOptions';

/**
 * Runs a subscription while the component is mounted.
 *
 * @example
 * ```ts
 * const trpc = useTRPC();
 * const sub = useSubscription(
 *   trpc.chat.onMessage.subscriptionOptions({ roomId }),
 * );
 * ```
 *
 * @see https://trpc.io/docs/client/tanstack-react-query/usage#subscriptionOptions
 */
export function useSubscription<TOutput, TError>(
  opts: TRPCSubscriptionOptionsOut<TOutput, TError, any>,
): TRPCSubscriptionResult<TOutput, TError> {
  type $Result = TRPCSubscriptionResult<TOutput, TError>;

  const optsRef = React.useRef(opts);
  optsRef.current = opts;

  const trackedProps = React.useRef(new Set<keyof $Result>([]));

  const addTrackedProp = React.useCallback((key: keyof $Result) => {
    trackedProps.current.add(key);
  }, []);

  type Unsubscribe = () => void;
  const currentSubscriptionRef = React.useRef<Unsubscribe>(noop);

  const reset = React.useCallback((): void => {
    // unsubscribe from the previous subscription
    currentSubscriptionRef.current();

    updateState(getInitialState);
    if (!opts.enabled) {
      currentSubscriptionRef.current = noop;
      return;
    }

    // A link can call back synchronously and trigger reset() before subscribe returns.
    let subscription: Unsubscribable | null = null;
    let isUnsubscribed = false;
    currentSubscriptionRef.current = () => {
      if (isUnsubscribed) {
        return;
      }
      // Unsubscribing can itself complete the observable.
      isUnsubscribed = true;
      subscription?.unsubscribe();
    };

    let isEnded = false;
    const setEnded = () => {
      if (isEnded) {
        return;
      }
      isEnded = true;
      updateState((prev) => ({
        ...prev,
        status: 'idle',
        data: undefined,
        error: null,
      }));
    };

    // Update state before calling user callbacks so a reset() inside them wins.
    subscription = opts.subscribe({
      onStarted: () => {
        if (isUnsubscribed) {
          return;
        }
        updateState((prev) => ({
          ...(prev as any),
          status: 'pending',
          error: null,
        }));
        optsRef.current.onStarted?.();
      },
      onData: (data) => {
        if (isUnsubscribed) {
          return;
        }
        updateState((prev) => ({
          ...(prev as any),
          status: 'pending',
          data,
          error: null,
        }));
        optsRef.current.onData?.(data);
      },
      onError: (error) => {
        if (isUnsubscribed) {
          return;
        }
        updateState((prev) => ({
          ...(prev as any),
          status: 'error',
          error,
        }));
        optsRef.current.onError?.(error);
      },
      onStopped: () => {
        if (isUnsubscribed) {
          return;
        }
        setEnded();
        optsRef.current.onStopped?.();
      },
      onComplete: () => {
        if (isUnsubscribed) {
          return;
        }
        setEnded();
        optsRef.current.onComplete?.();
      },
      onConnectionStateChange: (result) => {
        if (isUnsubscribed) {
          return;
        }
        updateState((prev) => {
          switch (result.state) {
            case 'connecting':
              return {
                ...prev,
                status: 'connecting',
                error: result.error,
              };
            case 'pending':
              // handled in onStarted
              return prev;
            case 'idle':
              return {
                ...prev,
                status: 'idle',
                data: undefined,
                error: null,
              };
          }
        });
        optsRef.current.onConnectionStateChange?.(result);
      },
    });

    if (isUnsubscribed) {
      subscription.unsubscribe();
    }
    // oxlint-disable-next-line react/exhaustive-deps
  }, [hashKey(opts.queryKey), opts.enabled]);

  const getInitialState = React.useCallback((): $Result => {
    return opts.enabled
      ? {
          data: undefined,
          error: null,
          status: 'connecting',
          reset,
        }
      : {
          data: undefined,
          error: null,
          status: 'idle',
          reset,
        };
  }, [opts.enabled, reset]);

  const resultRef = React.useRef<$Result>(getInitialState());

  const [state, setState] = React.useState<$Result>(
    trackResult(resultRef, addTrackedProp),
  );

  state.reset = reset;

  const updateState = React.useCallback(
    (callback: (prevState: $Result) => $Result) => {
      const prev = resultRef.current;
      const next = (resultRef.current = callback(prev));

      let shouldUpdate = false;
      for (const key of trackedProps.current) {
        if (prev[key] !== next[key]) {
          shouldUpdate = true;
          break;
        }
      }
      if (shouldUpdate) {
        setState(trackResult(resultRef, addTrackedProp));
      }
    },
    [addTrackedProp],
  );

  React.useEffect(() => {
    // a disabled subscription is reset to idle too, so it doesn't keep the
    // status and data of the one it replaced
    reset();

    return () => {
      currentSubscriptionRef.current();
    };
  }, [reset]);

  return state;
}

function trackResult<T extends object>(
  result: React.RefObject<T>,
  onTrackResult: (key: keyof T) => void,
): T {
  const trackedResult = new Proxy(result.current, {
    get(_target, prop) {
      onTrackResult(prop as keyof T);
      // Bypass target, so that we always get the latest value
      return result.current[prop as keyof T];
    },
  });

  return trackedResult;
}
