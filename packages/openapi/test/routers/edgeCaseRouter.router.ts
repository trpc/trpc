import { initTRPC } from '@trpc/server';
import { z } from 'zod';

const t = initTRPC.create();

// ---------- Edge case types ----------

// `JSON.stringify` sends what `toJSON()` returns, as for Prisma's `Decimal`
class Money {
  constructor(public cents: number) {}
  toJSON() {
    return (this.cents / 100).toFixed(2);
  }
}

// `toJSON()` methods that lead back to each other
class Ping {
  toJSON(): Pong {
    return new Pong();
  }
}
class Pong {
  toJSON(): Ping {
    return new Ping();
  }
}

// `toJSON()` adds an array of optional elements, so the input and output
// schemas of `Holder` differ
class Wrapper {
  constructor(public items: unknown[]) {}
  toJSON(): { items: Array<string | undefined> } {
    return { items: ['a', undefined] };
  }
}
type Holder = { value: Wrapper };

// `toJSON()` that can return `undefined` makes a property optional and an
// array element nullable
class MaybeString {
  constructor(public value?: string) {}
  toJSON(): string | undefined {
    return this.value;
  }
}

class Omitted {
  toJSON(): undefined {
    return undefined;
  }
}

type BrandedMoney = Money & { __brand: 'Money' };

class SelfReturning {
  constructor(public count: number) {}
  toJSON(): this {
    return this;
  }
}

class Timestamped {
  constructor(public at: Date) {}
  toJSON(): { at: Date } {
    return { at: this.at };
  }
}

class Box<T> {
  constructor(public value: T) {}
  toJSON(): T {
    return this.value;
  }
}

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

  toJsonMethod: t.router({
    url: t.procedure.query(() => new URL('https://trpc.io/docs')),

    money: t.procedure.query(() => ({ price: new Money(1999) })),

    plain: t.procedure.query(() => ({ cents: 1999 })),

    cycle: t.procedure.query(() => ({ ping: new Ping() })),

    cycleDirect: t.procedure.query(() => new Ping()),

    cycleUnion: t.procedure.query((): Ping | number => new Ping()),

    holderInput: t.procedure.input(z.custom<Holder>()).mutation(() => 'ok'),

    holderOutput: t.procedure.query((): Holder => ({ value: new Wrapper([]) })),

    maybeProperty: t.procedure.query(() => ({
      label: 'a',
      value: new MaybeString(),
    })),

    maybeArray: t.procedure.query(() => [
      new MaybeString('a'),
      new MaybeString(),
    ]),

    omittedProperty: t.procedure.query(() => ({
      label: 'a',
      hidden: new Omitted(),
    })),

    branded: t.procedure.query(
      (): BrandedMoney => new Money(1999) as BrandedMoney,
    ),

    urlInput: t.procedure
      .input(z.custom<{ u: URL }>())
      .mutation(({ input }) => String(input.u)),

    selfReturning: t.procedure.query(() => new SelfReturning(3)),

    withDate: t.procedure.query(
      () => new Timestamped(new Date('2025-06-15T10:00:00.000Z')),
    ),

    boxedDate: t.procedure.query(
      () => new Box(new Date('2025-06-15T10:00:00.000Z')),
    ),
  }),
});

export type EdgeCaseRouter = typeof EdgeCaseRouter;
