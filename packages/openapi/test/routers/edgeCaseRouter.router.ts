import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();

// ---------- Edge case types ----------

// Intersection with disjoint anonymous properties (should merge into single object)
type DisjointIntersection = { name: string } & { age: number };

// Intersection with conflicting anonymous property types (should use allOf)
type ConflictingIntersection = { id: string; label: string } & {
  id: number;
  extra: boolean;
};

// BigInt type
type WithBigInt = {
  id: bigint;
};

// Never type
type NeverField = {
  valid: string;
  impossible?: never;
};

// Promise return type (should unwrap)
type AsyncResult = Promise<{ data: string }>;

// Subscription (should be skipped in OpenAPI)
// Empty object input

type WithFunctions = {
  id: string;
  onEvent: (value: string) => void;
  optionalHook?: (value: number) => number;
  ctor: new () => { x: number };
};

type OnlyFunctions = {
  run: () => void;
};

type StandardFunctionInterfaces = {
  id: string;
  handler: Function;
  callable: CallableFunction;
  newable: NewableFunction;
  optionalHandler?: Function;
  nullableHandler: Function | null;
};

type FunctionUnionTarget = {
  label: string;
};

type FunctionUnion = {
  id: string;
  value: Function | FunctionUnionTarget | null;
  inline: (() => void) | FunctionUnionTarget;
};

type NullableFunction = {
  id: string;
  hook: (() => void) | null;
  maybeHook?: (() => void) | null;
};

type Status = 'active' | 'archived';

// Tuples whose tail elements may be absent at runtime
type PairWithOptionalMeta = [string, number?];
type PairWithExplicitUndefined = [string | undefined, number];
type StrictTriple = [string, number, boolean];

// The `string & {}` member keeps editor autocomplete for the literals
type Size = 'small' | 'large' | (string & {});

// A rest element repeats after the fixed prefix.
type TrailingRest = [string, ...number[]];
// An optional fixed element before a rest stays optional.
type OptionalThenRest = [string, number?, ...boolean[]];
// A leading rest cannot be expressed as a position in JSON Schema.
type LeadingRest = [...string[], number];
// Control: a tuple without rest keeps its exact length.
type StrictPair = [string, number];

// Event-name style IDs built from template literal types
type UserId = `user_${string}`;
type EventName = `a_${string}` | `b_${number}`;

declare const brand: unique symbol;
type BrandedUserId = UserId & { readonly [brand]: 'UserId' };

// JSON drops a property set to `undefined`, so these may arrive without `nickname`
type UserWithUndefinedNickname = {
  id: string;
  nickname: string | undefined;
};
type UserWithOptionalNickname = {
  id: string;
  nickname?: string;
};

// JSON turns an `undefined` array element into `null`
type Item = { id: string };
type Value = string | null | Value[] | undefined;
type OutputFirst = { items: Array<string | undefined> };
type InputFirst = { items: Array<string | undefined> };
type Plain = { id: string };
type BrandedId = string & { __brand: Array<string | undefined> };
type BrandedShared = { id: BrandedId };

// `any` and `unknown` accept `undefined`, which JSON drops from an object.
type AnyAndUnknown = {
  id: string;
  anything: any;
  something: unknown;
};
type AnyShared = { id: string; anything: any };
type AnyWrapper = { shared: AnyShared };
// Two aliases with the same shape, so one is reached output-first and the
// other input-first.
type AnyOutputFirst = { id: string; anything: any };
type AnyInputFirst = { id: string; anything: any };
// A property may be named like a JSON Schema keyword.
type DollarRef = { id: string; $ref: string };

// A callable intersection still carries a serialisable object member.
type Decorated = (() => void) & { value: unknown };
type DecoratedUnion = Decorated | { kind: 'other' };
// The callable projection overlaps the const branch, so both directions need
// `anyOf`.
type CallableResult = ((() => void) & { id: string }) | { id: 'ok' };

// Relaxing `payload` makes `{ id: 'ok' }` match both branches.
type RelaxedUnion = { id: string; payload: any } | { id: 'ok' };

// A renamed alias is still the same recursive union; while `A` is being
// converted, its `choice` reference is an empty placeholder.
type RecursiveChoiceA = {
  id: string;
  choice: RecursiveChoice;
  payload: any;
};
type RecursiveChoiceB = { id: 'ok'; choice?: RecursiveChoice };
type RecursiveChoice = RecursiveChoiceA | RecursiveChoiceB;

// The intersection becomes allOf; after `payload` relaxes, `{ id: 'ok' }`
// matches both the composed branch and the const branch.
type Wide = { id: string; payload: any };
type Tight = { id: string };
type ComposedResult = (Wide & Tight) | { id: 'ok' };

// Both branches carry the same discriminator value, so the early oneOf
// shortcut is not safe.
type SameKind = { kind: 'ok'; payload: any } | { kind: 'ok' };

// Mutual recursion where the outer type has an `any` property. `back` is
// optional so a finite object can still exercise the cycle.
type MutualInner = { back?: MutualOuter };
type MutualOuter = { inner: MutualInner; outerAny: any };

// The relaxed type is reached only through refs, including a union alias.
type AliasOuter = { maybe?: MaybeAliasInner; outerAny: any };
type MaybeAliasInner = AliasInner | undefined;
type AliasInner = { back: AliasOuter; again?: MaybeAliasInner };

export const EdgeCaseRouter = t.router({
  // --- BigInt type ---
  bigint: t.procedure.query((): WithBigInt => ({
    id: BigInt(123),
  })),

  // --- Never field ---
  neverField: t.procedure.query((): NeverField => ({
    valid: 'hello',
  })),

  // --- Promise return (should unwrap) ---
  asyncReturn: t.procedure.query(async (): AsyncResult => ({
    data: 'async result',
  })),

  // --- Empty input (void-like) ---
  voidInput: t.procedure.query(() => 'no input needed'),

  // --- Undefined input ---
  undefinedInput: t.procedure
    .input(z.undefined())
    .query(() => 'undefined input'),

  // --- Void input ---
  voidExplicit: t.procedure.input(z.void()).query(() => 'void input'),

  // --- Subscription (should be excluded from OpenAPI) ---
  sub: t.procedure.subscription(async function* () {
    yield 'data';
  }),

  // --- Default options (no title/version) ---
  simpleQuery: t.procedure.query(() => 42),

  // --- Deeply nested router ---
  level1: t.router({
    level2: t.router({
      level3: t.router({
        deep: t.procedure.query(() => 'deep'),
      }),
    }),
  }),

  // --- Boolean-only union (true | false should collapse to boolean) ---
  boolUnion: t.procedure.query(() => {
    const val = true as true | false;
    return { flag: val };
  }),

  // --- Boolean | null ---
  boolNullable: t.procedure.query(() => {
    const val = true as boolean | null;
    return { flag: val };
  }),

  // --- Null-only return ---
  nullOnly: t.procedure.query(() => null),

  // --- Uint8Array / Buffer ---
  binary: t.procedure.query((): { data: Uint8Array } => ({
    data: new Uint8Array([1, 2, 3]),
  })),

  // --- Nullable object ---
  nullableObject: t.procedure.query(() => {
    const val = null as { id: number; name: string } | null;
    return val;
  }),

  // --- Mutation with no input ---
  noInputMutation: t.procedure.mutation(() => ({ success: true })),

  // --- Intersection with disjoint properties (merged into single object) ---
  disjointIntersection: t.procedure.query((): DisjointIntersection => ({
    name: 'Alice',
    age: 30,
  })),

  // --- Intersection with conflicting property types (allOf) ---
  conflictingIntersection: t.procedure.query(
    () =>
      ({
        id: 1,
        label: 'test',
        extra: true,
      }) as ConflictingIntersection,
  ),

  // --- Query with complex nullable union ---
  complexNullable: t.procedure.query(() => {
    const val = null as string | number | null;
    return { value: val };
  }),

  // --- Computed literal property name ---
  literalComputedKey: t.procedure.query((): { ['x-trace-id']: string } => ({
    ['x-trace-id']: 'trace-123',
  })),

  withFunctions: t.procedure.query((): WithFunctions => ({
    id: 'with-functions',
    onEvent: () => undefined,
    optionalHook: (value) => value,
    ctor: class {
      x = 0;
    },
  })),

  onlyFunctions: t.procedure.query((): OnlyFunctions => ({
    run: () => undefined,
  })),

  standardFunctionInterfaces: t.procedure.query(
    (): StandardFunctionInterfaces => ({
      id: 'standard-function-interfaces',
      handler: () => undefined,
      callable: () => undefined,
      newable: class {},
      optionalHandler: () => undefined,
      nullableHandler: null,
    }),
  ),

  topLevelFunction: t.procedure.query((): Function => () => undefined),

  functionUnion: t.procedure.query((): FunctionUnion => ({
    id: 'function-union',
    value: { label: 'x' },
    inline: { label: 'y' },
  })),

  nullableFunction: t.procedure.query((): NullableFunction => ({
    id: 'nullable-function',
    hook: null,
  })),

  nullableEnum: t.router({
    status: t.procedure.query((): Status | null => null),

    priority: t.procedure.query((): 1 | 2 | 3 | null => null),

    requiredStatus: t.procedure.query((): Status => 'active'),

    filter: t.procedure
      .input(z.object({ status: z.enum(['active', 'archived']).nullable() }))
      .query(({ input }) => input.status),
  }),

  optionalInput: t.router({
    optional: t.procedure
      .input(z.object({ name: z.string() }).optional())
      .mutation(({ input }) => input?.name ?? 'anonymous'),

    nullish: t.procedure
      .input(z.object({ name: z.string() }).nullish())
      .mutation(({ input }) => input?.name ?? 'anonymous'),

    required: t.procedure
      .input(z.object({ name: z.string() }))
      .mutation(({ input }) => input.name),

    nullable: t.procedure
      .input(z.object({ name: z.string() }).nullable())
      .mutation(({ input }) => input?.name ?? 'anonymous'),

    voidUnion: t.procedure
      .input(z.string().or(z.void()))
      .mutation(({ input }) => input ?? 'anonymous'),

    any: t.procedure.input(z.any()).mutation(({ input }) => String(input)),

    unknown: t.procedure
      .input(z.unknown())
      .mutation(({ input }) => String(input)),

    requiredOutput: t.procedure.output(z.string()).query(() => 'name'),

    optionalOutput: t.procedure
      .output(z.string().optional())
      .query(() => undefined),

    nullishOutput: t.procedure
      .output(z.string().nullish())
      .query(() => undefined),

    nullableOutput: t.procedure
      .output(z.string().nullable())
      .query(() => 'name'),
  }),

  optionalTuple: t.router({
    pairWithOptionalMeta: t.procedure.query((): PairWithOptionalMeta => [
      'hello',
    ]),

    pairWithExplicitUndefined: t.procedure.query(
      (): PairWithExplicitUndefined => ['hello', 42],
    ),

    strictTriple: t.procedure.query((): StrictTriple => ['hello', 42, true]),
  }),

  overlappingUnion: t.router({
    updatedAt: t.procedure.query((): Date | string => new Date()),

    deletedAt: t.procedure.query((): Date | string | null => null),

    size: t.procedure.query((): Size => 'small'),

    literalOrNumber: t.procedure.query((): 'auto' | number => 'auto'),

    bigintOrNumber: t.procedure.query(
      (): { value: bigint } | { value: number } => ({ value: 1 }),
    ),

    bareBigintOrNumber: t.procedure.query((): bigint | number => 1),
  }),

  restTuple: t.router({
    trailingRest: t.procedure.query((): TrailingRest => ['hello', 1, 2, 3]),

    optionalThenRest: t.procedure.query((): OptionalThenRest => [
      'hello',
      1,
      true,
    ]),

    leadingRest: t.procedure.query((): LeadingRest => ['a', 'b', 1]),

    strictPair: t.procedure.query((): StrictPair => ['hello', 1]),
  }),

  templateLiteral: t.router({
    userId: t.procedure.query((): UserId => 'user_42'),

    eventName: t.procedure.query((): EventName => 'a_x'),

    branded: t.procedure.query((): BrandedUserId => 'user_42' as BrandedUserId),
  }),

  undefinedProperty: t.router({
    userWithUndefinedNickname: t.procedure.query(
      (): UserWithUndefinedNickname => ({ id: '1', nickname: undefined }),
    ),
    userWithOptionalNickname: t.procedure.query(
      (): UserWithOptionalNickname => ({
        id: '1',
      }),
    ),

    array: t.procedure.query((): Array<string | undefined> => ['a', undefined]),

    enumArray: t.procedure.query((): Array<Status | undefined> => [
      'active',
      undefined,
    ]),

    objectArray: t.procedure.query((): Array<Item | undefined> => [
      { id: '1' },
      undefined,
    ]),

    tuple: t.procedure.query((): [string | undefined, number] => [
      undefined,
      42,
    ]),

    optionalTuple: t.procedure.query((): [string, number?] => [
      'hello',
      undefined,
    ]),

    restTuple: t.procedure.query((): [string, ...(number | undefined)[]] => [
      'hello',
      1,
      undefined,
    ]),

    recursive: t.procedure.query((): Value[] => ['a', null, ['b']]),

    definedArray: t.procedure.query((): string[] => ['a']),

    outputFirstOutput: t.procedure.query((): OutputFirst => ({
      items: ['a', undefined],
    })),

    outputFirstInput: t.procedure
      .input(z.custom<OutputFirst>())
      .mutation(({ input }) => input.items.length),

    inputFirstInput: t.procedure
      .input(z.custom<InputFirst>())
      .mutation(({ input }) => input.items.length),

    inputFirstOutput: t.procedure.query((): InputFirst => ({
      items: ['a', undefined],
    })),

    plain: t.procedure
      .input(z.custom<Plain>())
      .mutation(({ input }): Plain => input),

    optionalElementInput: t.procedure
      .input(z.array(z.string().optional()))
      .mutation(({ input }) => input.length),

    brandedOutput: t.procedure.query((): BrandedShared => ({
      id: 'a' as BrandedId,
    })),

    brandedInput: t.procedure
      .input(z.custom<BrandedShared>())
      .mutation(() => 1),

    anyAndUnknown: t.router({
      // Control: output drops keys whose value is `undefined`.
      output: t.procedure.query((): AnyAndUnknown => ({
        id: '1',
        anything: undefined,
        something: undefined,
      })),

      // The same type as an input keeps every key required.
      input: t.procedure
        .input(z.custom<AnyAndUnknown>())
        .mutation(({ input }) => input.id),

      // The output is built first; the input still gets a strict component.
      outputFirstOutput: t.procedure.query((): AnyOutputFirst => ({
        id: '1',
        anything: undefined,
      })),

      outputFirstInput: t.procedure
        .input(z.custom<AnyOutputFirst>())
        .mutation(({ input }) => input.id),

      // The input is built first; the output still gets a relaxed component.
      inputFirstInput: t.procedure
        .input(z.custom<AnyInputFirst>())
        .mutation(({ input }) => input.id),

      inputFirstOutput: t.procedure.query((): AnyInputFirst => ({
        id: '1',
        anything: undefined,
      })),

      // The relaxed type is nested inside a wrapper, so the wrapper needs a
      // component per direction too.
      wrapperOutput: t.procedure.query((): AnyWrapper => ({
        shared: { id: '1', anything: undefined },
      })),

      wrapperInput: t.procedure
        .input(z.custom<AnyWrapper>())
        .mutation(({ input }) => input.shared.id),

      dollarRef: t.procedure.query((): DollarRef => ({
        id: '1',
        $ref: 'schema',
      })),

      dollarRefInput: t.procedure
        .input(z.custom<DollarRef>())
        .mutation(({ input }) => input.$ref),

      // The output has a relaxed `outerAny`; the input must not reuse any
      // component that reaches it through the cycle.
      mutualOutput: t.procedure.query((): MutualOuter => ({
        inner: {},
        outerAny: undefined,
      })),
      mutualInput: t.procedure
        .input(z.custom<MutualInner>())
        .mutation(({ input }) => input.back?.outerAny),

      // The same reachability, through a union alias and an optional field.
      aliasOutput: t.procedure.query((): AliasOuter => ({}) as AliasOuter),
      aliasInput: t.procedure
        .input(z.custom<MaybeAliasInner>())
        .mutation(({ input }) => input?.back.outerAny),

      // A callable intersection whose object member is still serialised.
      decoratedOutput: t.procedure.query((): Decorated =>
        Object.assign(() => undefined, {
          value: undefined,
          toJSON: () => ({ value: 'x' }),
        }),
      ),
      decoratedInput: t.procedure
        .input(z.custom<Decorated>())
        .mutation(({ input }) => typeof input.value),

      decoratedUnionOutput: t.procedure.query((): DecoratedUnion =>
        Object.assign(() => undefined, {
          value: undefined,
          toJSON: () => ({ value: 'x' }),
        }),
      ),
      decoratedUnionInput: t.procedure
        .input(z.custom<DecoratedUnion>())
        .mutation(({ input }) => 'value' in input),

      callableResultOutput: t.procedure.query((): CallableResult =>
        Object.assign(() => undefined, {
          id: 'ok',
          toJSON: () => ({ id: 'ok' }),
        }),
      ),
      callableResultInput: t.procedure
        .input(z.custom<CallableResult>())
        .mutation(({ input }) => input.id),

      // `{ id: 'ok' }` matches both relaxed union branches; `anyOf` must
      // accept it while the input side keeps `oneOf`.
      relaxedUnionOutput: t.procedure.query((): RelaxedUnion => ({ id: 'ok' })),
      relaxedUnionWithPayload: t.procedure.query((): RelaxedUnion => ({
        id: 'x',
        payload: undefined,
      })),
      relaxedUnionInput: t.procedure
        .input(z.custom<RelaxedUnion>())
        .mutation(({ input }) => input.id),

      recursiveChoiceOutput: t.procedure.query((): RecursiveChoice => ({
        id: 'root',
        choice: { id: 'ok', choice: { id: 'ok' } },
        payload: undefined,
      })),
      recursiveChoiceInput: t.procedure
        .input(z.custom<RecursiveChoice>())
        .mutation(({ input }) => input.id),

      composedResultOutput: t.procedure.query((): ComposedResult => ({
        id: 'ok',
        payload: undefined,
      })),
      composedResultInput: t.procedure
        .input(z.custom<ComposedResult>())
        .mutation(({ input }) => input.id),

      sameKindOutput: t.procedure.query((): SameKind => ({
        kind: 'ok',
        payload: undefined,
      })),
      sameKindInput: t.procedure
        .input(z.custom<SameKind>())
        .mutation(({ input }) => input.kind),
    }),
  }),
});

export type EdgeCaseRouter = typeof EdgeCaseRouter;
