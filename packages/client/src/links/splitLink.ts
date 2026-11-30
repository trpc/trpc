import { observable } from '@trpc/server/observable';
import type { AnyRouter } from '@trpc/server/unstable-core-do-not-import';
import { createChain } from './internals/createChain';
import type {
  AugmentedOperationContext,
  inferLinksDeclaredContext,
  inferLinksTransformer,
  Operation,
  OperationContext,
  TRPCLink,
} from './types';

function asArray<TType>(value: TType | readonly TType[]): readonly TType[] {
  return Array.isArray(value) ? value : [value as TType];
}

// a field the call leaves out, or sets to `undefined`, takes its default
function withDefaults(
  defaults: Record<PropertyKey, unknown>,
  context: OperationContext,
): OperationContext {
  // spreading copies symbol keys too
  const merged: Record<PropertyKey, unknown> = { ...defaults, ...context };
  for (const key of Reflect.ownKeys(defaults)) {
    if (merged[key] === undefined) merged[key] = defaults[key];
  }
  return merged;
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
  TContext extends object,
> {
  /**
   * Picks the chain for an operation.
   */
  condition: (op: Operation<unknown, TContext>) => boolean;
  /**
   * The link to execute next if the test function returns `true`.
   */
  true: TTrue;
  /**
   * The link to execute next if the test function returns `false`.
   */
  false: TFalse;
}

// the types the branches' links read the defaults' fields as, so a
// default that a branch would read as another type is an error
type fitBranchContext<TContext, TTrue, TFalse> =
  inferLinksDeclaredContext<
    [...asLinks<TTrue>, ...asLinks<TFalse>]
  > extends infer $Branches
    ? { [TKey in keyof TContext & keyof $Branches]: $Branches[TKey] }
    : never;

type SplitLink<
  TRouter extends AnyRouter,
  TTrue extends SplitLinkBranch<TRouter>,
  TFalse extends SplitLinkBranch<TRouter>,
  TContext extends object,
> = TRPCLink<
  TRouter,
  {
    context: TContext &
      inferLinksDeclaredContext<[...asLinks<TTrue>, ...asLinks<TFalse>]>;
    // the branches', so the client checks each one
    transformer: splitLinkTransformer<
      TRouter,
      inferLinksTransformer<[...asLinks<TTrue>, ...asLinks<TFalse>]>
    >;
  }
>;

// With an explicit router type, the branches aren't inferred, but they
// were checked against the router's transformer, so it's the router's.
type splitLinkTransformer<TRouter extends AnyRouter, TBranches> = [
  TBranches,
] extends [never]
  ? 0 extends 1 & TRouter['_def']['_config']['$types']['transformer']
    ? never
    : TRouter['_def']['_config']['$types']['transformer']
  : TBranches;

/**
 * Sends each operation down one of two link chains, based on `condition`.
 *
 * Calls take the `context` both chains read. Give `context` defaults to
 * declare the fields `condition` reads; without them, `condition` reads
 * the fields added to `OperationContext`.
 * @example
 * splitLink({
 *   context: { skipBatch: false },
 *   condition: (op) => op.context.skipBatch,
 *   true: httpLink({ url }),
 *   false: httpBatchLink({ url }),
 * })
 *
 * @see https://trpc.io/docs/client/links/splitLink
 */
export function splitLink<
  TRouter extends AnyRouter = AnyRouter,
  // with an explicit router type, a branch is still a link or an array
  const TTrue extends SplitLinkBranch<TRouter> = SplitLinkBranch<TRouter>,
  const TFalse extends SplitLinkBranch<TRouter> = SplitLinkBranch<TRouter>,
>(
  opts: SplitLinkOptions<TRouter, TTrue, TFalse, OperationContext> & {
    context?: never;
  },
  // `condition` may read the fields added to `OperationContext`
): SplitLink<TRouter, TTrue, TFalse, AugmentedOperationContext>;
export function splitLink<
  TRouter extends AnyRouter,
  const TTrue extends SplitLinkBranch<TRouter>,
  const TFalse extends SplitLinkBranch<TRouter>,
  TContext extends object,
>(
  opts: SplitLinkOptions<TRouter, TTrue, TFalse, TContext> & {
    /**
     * Values for the `context` fields `condition` reads, used when a call
     * leaves one out. Their types are the fields calls can pass. A field a
     * call passes replaces its default whole: nested objects aren't merged.
     * A field the branches' links also read must fit their type.
     */
    context: TContext & fitBranchContext<TContext, TTrue, TFalse>;
  },
): SplitLink<TRouter, TTrue, TFalse, TContext>;
export function splitLink(
  opts: SplitLinkOptions<
    AnyRouter,
    SplitLinkBranch<AnyRouter>,
    SplitLinkBranch<AnyRouter>,
    any
  > & { context?: Record<PropertyKey, unknown> },
): TRPCLink<AnyRouter> {
  return (runtime) => {
    const yes = asArray(opts.true).map((link) => link(runtime));
    const no = asArray(opts.false).map((link) => link(runtime));
    return (props) => {
      return observable((observer) => {
        const op = opts.context
          ? {
              ...props.op,
              context: withDefaults(opts.context, props.op.context),
            }
          : props.op;
        const links = opts.condition(op) ? yes : no;
        return createChain({ op, links }).subscribe(observer);
      });
    };
  };
}
