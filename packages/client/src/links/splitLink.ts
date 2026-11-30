import { observable } from '@trpc/server/observable';
import type { AnyRouter } from '@trpc/server/unstable-core-do-not-import';
import { createChain } from './internals/createChain';
import type {
  AugmentedOperationContext,
  inferLinksDeclaredContext,
  Operation,
  TRPCLink,
} from './types';

function asArray<TType>(value: TType | readonly TType[]): readonly TType[] {
  return Array.isArray(value) ? value : [value as TType];
}

/**
 * A `splitLink` branch: one link or a chain of them.
 * @internal
 */
type SplitLinkBranch<TRouter extends AnyRouter> =
  | TRPCLink<TRouter, any>
  | readonly TRPCLink<TRouter, any>[];

// a tuple, so links whose declarations nest aren't merged into one
type asLinks<TBranch> = TBranch extends readonly unknown[]
  ? TBranch
  : [TBranch];

interface SplitLinkOptions<
  TRouter extends AnyRouter,
  TTrue extends SplitLinkBranch<TRouter>,
  TFalse extends SplitLinkBranch<TRouter>,
> {
  /**
   * Picks the chain for an operation.
   */
  condition: (op: Operation) => boolean;
  /**
   * The link to execute next if the test function returns `true`.
   */
  true: TTrue;
  /**
   * The link to execute next if the test function returns `false`.
   */
  false: TFalse;
}

/**
 * Sends each operation down one of two link chains, based on `condition`.
 *
 * Calls take the `context` both chains read. `condition` may read the
 * fields added to `OperationContext`.
 *
 * @see https://trpc.io/docs/client/links/splitLink
 */
export function splitLink<
  TRouter extends AnyRouter = AnyRouter,
  // with an explicit router type, a branch is still a link or an array
  const TTrue extends SplitLinkBranch<TRouter> = SplitLinkBranch<TRouter>,
  const TFalse extends SplitLinkBranch<TRouter> = SplitLinkBranch<TRouter>,
>(
  opts: SplitLinkOptions<TRouter, TTrue, TFalse>,
): TRPCLink<
  TRouter,
  {
    // `condition` may read the fields added to `OperationContext`
    context: AugmentedOperationContext &
      inferLinksDeclaredContext<[...asLinks<TTrue>, ...asLinks<TFalse>]>;
  }
> {
  return (runtime) => {
    const yes = asArray(opts.true).map((link) => link(runtime));
    const no = asArray(opts.false).map((link) => link(runtime));
    return (props) => {
      return observable((observer) => {
        const links = opts.condition(props.op) ? yes : no;
        return createChain({ op: props.op, links }).subscribe(observer);
      });
    };
  };
}
