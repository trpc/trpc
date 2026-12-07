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

// JSON object keys are strings, so `{ "1": "one" }` is how a
// `Record<number, string>` goes over the wire.
interface NumberOrPrefixed {
  [id: number]: string;
  [key: `user_${string}`]: number;
}

// A named interface becomes a $ref, so intersecting it gives an `allOf`.
interface IndexSignatureNamed {
  name: string;
}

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
  }),

  indexSignature: t.router({
    byId: t.procedure.query((): Record<number, string> => ({ 1: 'one' })),

    byPrefix: t.procedure.query((): Record<`user_${string}`, number> => ({
      user_1: 1,
    })),

    withName: t.procedure.query(
      (): { name: string; [id: number]: boolean } => ({ name: 'a', 1: true }),
    ),

    numberOrPrefixed: t.procedure.query((): NumberOrPrefixed => ({
      1: 'one',
      user_a: 1,
    })),

    // The `.` is escaped in the key pattern, and `${number}` matches numbers.
    byVersion: t.procedure.query((): Record<`v1.${number}`, string> => ({
      'v1.2': 'b',
    })),

    // No regex for `Uppercase<string>`, so any key may hold its value type.
    byUpperKey: t.procedure.query((): Record<Uppercase<string>, number> => ({
      A: 1,
    })),

    // The named member closes the object, which must still allow number keys.
    idsThenName: t.procedure.query(
      (): Record<number, boolean> & { name: string } => ({
        name: 'a',
        1: true,
      }),
    ),

    // A closed member must not replace the string index value type, in
    // either order.
    stringThenNumberIndex: t.procedure.query(
      (): { [k: string]: string | boolean } & { [k: number]: boolean } => ({
        a: 's',
        1: true,
      }),
    ),
    numberThenStringIndex: t.procedure.query(
      (): { [k: number]: boolean } & { [k: string]: string | boolean } => ({
        a: 's',
        1: true,
      }),
    ),
    unknownRecordThenNumber: t.procedure.query(
      (): Record<string, unknown> & Record<number, string> => ({
        a: 1,
        1: 'x',
      }),
    ),
    numberThenUnknownRecord: t.procedure.query(
      (): Record<number, string> & Record<string, unknown> => ({
        a: 1,
        1: 'x',
      }),
    ),
    upperKeyThenNumber: t.procedure.query(
      (): Record<Uppercase<string>, number> & Record<number, string> => ({
        A: 1,
        1: 'x',
      }),
    ),
    numberThenUpperKey: t.procedure.query(
      (): Record<number, string> & Record<Uppercase<string>, number> => ({
        A: 1,
        1: 'x',
      }),
    ),

    // In an `allOf`, the number record must not reject the $ref's `name`.
    idsAndNamedRef: t.procedure.query(
      (): Record<number, boolean> & IndexSignatureNamed => ({ name: 'a' }),
    ),
    namedRefAndIds: t.procedure.query(
      (): IndexSignatureNamed & Record<number, boolean> => ({ name: 'a' }),
    ),

    // Nor may a key type with no regex apply its value type to `name`.
    upperKeyAndNamedRef: t.procedure.query(
      (): Record<Uppercase<string>, number> & IndexSignatureNamed => ({
        name: 'a',
      }),
    ),
    namedRefAndUpperKey: t.procedure.query(
      (): IndexSignatureNamed & Record<Uppercase<string>, number> => ({
        name: 'a',
      }),
    ),

    // A key type with no regex must not narrow the other keys either.
    stringThenUpperKey: t.procedure.query(
      (): Record<string, string | number> &
        Record<Uppercase<string>, number> => ({ a: 's', A: 1 }),
    ),
    upperKeyThenString: t.procedure.query(
      (): Record<Uppercase<string>, number> &
        Record<string, string | number> => ({ a: 's', A: 1 }),
    ),
    upperThenLowerKey: t.procedure.query(
      (): Record<Uppercase<string>, number> &
        Record<Lowercase<string>, string> => ({ A: 1, a: 's' }),
    ),

    // `01` is not a number name in TS, so the number signature skips it.
    zeroPaddedName: t.procedure.query(
      (): { '01': string; [id: number]: boolean } => ({
        '01': 'label',
        1: true,
      }),
    ),

    // Nor is `1e+1`: `String(10)` is `10`.
    exponentName: t.procedure.query(
      (): { '1e+1': string; [id: number]: boolean } => ({
        '1e+1': 'label',
        1: true,
      }),
    ),

    // A number key must match both records' value types.
    twoNumberRecords: t.procedure.query(
      (): Record<number, { a: string }> & Record<number, { b: number }> => ({
        1: { a: 'x', b: 1 },
      }),
    ),

    // Control: a string index signature was already right on main.
    byKey: t.procedure.query((): Record<string, string> => ({ a: 'b' })),

    nestedRecordInput: t.procedure
      .input(z.object({ scores: z.record(z.number(), z.string()) }))
      .mutation(({ input }) => input.scores),

    topLevelRecordInput: t.procedure
      .input(z.record(z.number(), z.string()))
      .mutation(({ input }) => input),
  }),
});

export type EdgeCaseRouter = typeof EdgeCaseRouter;
