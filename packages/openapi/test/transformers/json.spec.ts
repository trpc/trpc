import { initTRPC } from '@trpc/server';
import { octetInputParser } from '@trpc/server/http';
import { z } from 'zod';
import { createHeyApiClient } from '../harness/heyApiClient';

interface ErrorBody {
  error: {
    code: number;
    data: { code: string; httpStatus: number; zodError?: unknown };
  };
}

declare const brand: unique symbol;

describe('json (no transformer)', () => {
  it('calls queries and mutations through the generated client', async () => {
    const t = initTRPC.create();
    const router = t.router({
      greeting: t.procedure
        .input(z.object({ name: z.string() }))
        .output(z.object({ message: z.string() }))
        .query(({ input }) => ({ message: `Hello ${input.name}` })),
      noInput: t.procedure.query(() => 'hello'),
      createUser: t.procedure
        .input(z.object({ name: z.string(), age: z.number().optional() }))
        .mutation(({ input }) => ({ id: 2, ...input })),
      echo: t.procedure.input(z.string()).mutation(({ input }) => input),
    });
    await using client = await createHeyApiClient({ router });

    const greeting = await client.sdk.greeting({
      query: { input: { name: 'World' } },
    });
    const noInput = await client.sdk.noInput();
    const createUser = await client.sdk.createUser({
      body: { name: 'Bob', age: 30 },
    });
    const echo = await client.sdk.echo({ body: 'test-echo' });

    expect(greeting.data?.result.data).toEqual({ message: 'Hello World' });
    expect(noInput.data?.result.data).toBe('hello');
    expect(createUser.data?.result.data).toEqual({
      id: 2,
      name: 'Bob',
      age: 30,
    });
    expect(echo.data?.result.data).toBe('test-echo');
  });

  it('calls a query and a mutation in a nested router through the generated client', async () => {
    const t = initTRPC.create();
    const router = t.router({
      user: t.router({
        list: t.procedure.query(() => [{ id: 1, name: 'Alice' }]),
        create: t.procedure
          .input(z.object({ name: z.string(), age: z.number().optional() }))
          .mutation(({ input }) => ({ id: 2, ...input })),
      }),
    });
    await using client = await createHeyApiClient({ router });

    const list = await client.sdk.user.list();
    const create = await client.sdk.user.create({
      body: { name: 'Bob', age: 30 },
    });

    expect(new URL(list.response.url).pathname).toEqual('/user.list');
    expect(list.data?.result.data).toEqual([{ id: 1, name: 'Alice' }]);
    expect(new URL(create.response.url).pathname).toEqual('/user.create');
    expect(create.data?.result.data).toEqual({ id: 2, name: 'Bob', age: 30 });
  });

  it('round-trips FormData and octet-stream inputs', async () => {
    const t = initTRPC.create();
    const router = t.router({
      formData: t.procedure
        .input(z.instanceof(FormData))
        .mutation(({ input }) => ({ keys: [...input.keys()] })),
      octet: t.procedure
        .input(octetInputParser)
        .mutation(async ({ input }) => ({
          size: (await new Response(input).arrayBuffer()).byteLength,
        })),
    });
    await using client = await createHeyApiClient({ router });

    const formData = await client.sdk.formData({ body: { name: 'Bilbo' } });
    const octet = await client.sdk.octet({ body: new Blob(['hello']) });

    expect(formData.response.status).toBe(200);
    expect(formData.data?.result.data).toEqual({ keys: ['name'] });
    expect(octet.response.status).toBe(200);
    expect(octet.data?.result.data).toEqual({ size: 5 });
  });

  it('returns custom errorFormatter fields in the error response', async () => {
    const t = initTRPC.create({
      errorFormatter(opts) {
        const { shape } = opts;
        return {
          ...shape,
          data: {
            ...shape.data,
            zodError:
              opts.error.code === 'BAD_REQUEST'
                ? ((
                    opts.error.cause as {
                      issues?: Array<{
                        message: string;
                        path: Array<string | number>;
                      }>;
                    }
                  )?.issues ?? null)
                : null,
          },
        };
      },
    });
    const router = t.router({
      hello: t.procedure
        .input(z.object({ name: z.string() }))
        .query(({ input }) => `Hello ${input.name}`),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.hello({
      query: { input: { name: 123 } },
    });

    const error = result.error as ErrorBody;
    expect(error.error.code).toBe(-32600);
    expect(error.error.data.code).toBe('BAD_REQUEST');
    expect(error.error.data.httpStatus).toBe(400);
    expect(error.error.data).toHaveProperty('zodError');
  });

  it('round-trips null and literal values of literal unions', async () => {
    const t = initTRPC.create();
    type Status = 'active' | 'archived';
    const router = t.router({
      status: t.procedure.query((): Status | null => null),
      priority: t.procedure.query((): 1 | 2 | 3 | null => null),
      requiredStatus: t.procedure.query((): Status => 'active'),
      filter: t.procedure
        .input(z.object({ status: z.enum(['active', 'archived']).nullable() }))
        .query(({ input }) => input.status),
    });
    await using client = await createHeyApiClient({ router });

    const status = await client.sdk.status();
    const priority = await client.sdk.priority();
    const requiredStatus = await client.sdk.requiredStatus();
    const filterNull = await client.sdk.filter({
      query: { input: { status: null } },
    });
    const filterArchived = await client.sdk.filter({
      query: { input: { status: 'archived' } },
    });

    expect(status.data?.result.data).toBeNull();
    expect(priority.data?.result.data).toBeNull();
    expect(requiredStatus.data?.result.data).toBe('active');
    expect(filterNull.data?.result.data).toBeNull();
    expect(filterArchived.data?.result.data).toBe('archived');
  });

  it('round-trips short and full tuples', async () => {
    const t = initTRPC.create();
    type PairWithOptionalMeta = [string, number?];
    type PairWithExplicitUndefined = [string | undefined, number];
    type StrictTriple = [string, number, boolean];
    const router = t.router({
      pairWithOptionalMeta: t.procedure.query((): PairWithOptionalMeta => [
        'hello',
      ]),
      pairWithExplicitUndefined: t.procedure.query(
        (): PairWithExplicitUndefined => ['hello', 42],
      ),
      strictTriple: t.procedure.query((): StrictTriple => ['hello', 42, true]),
    });
    await using client = await createHeyApiClient({ router });

    const pairWithOptionalMeta = await client.sdk.pairWithOptionalMeta();
    const pairWithExplicitUndefined =
      await client.sdk.pairWithExplicitUndefined();
    const strictTriple = await client.sdk.strictTriple();

    expect(pairWithOptionalMeta.data?.result.data).toEqual(['hello']);
    expect(pairWithExplicitUndefined.data?.result.data).toEqual(['hello', 42]);
    expect(strictTriple.data?.result.data).toEqual(['hello', 42, true]);
  });

  it('round-trips mutations that send a body', async () => {
    const t = initTRPC.create();
    const router = t.router({
      optional: t.procedure
        .input(z.object({ name: z.string() }).optional())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
      nullish: t.procedure
        .input(z.object({ name: z.string() }).nullish())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
      nullable: t.procedure
        .input(z.object({ name: z.string() }).nullable())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
      required: t.procedure
        .input(z.object({ name: z.string() }))
        .mutation(({ input }) => input.name),
      voidUnion: t.procedure
        .input(z.string().or(z.void()))
        .mutation(({ input }) => input ?? 'anonymous'),
      any: t.procedure.input(z.any()).mutation(({ input }) => String(input)),
      unknown: t.procedure
        .input(z.unknown())
        .mutation(({ input }) => String(input)),
    });
    await using client = await createHeyApiClient({ router });

    const optional = await client.sdk.optional({ body: { name: 'Ann' } });
    const nullish = await client.sdk.nullish({ body: { name: 'Ann' } });
    const nullable = await client.sdk.nullable({ body: null });
    const required = await client.sdk.required({ body: { name: 'Ann' } });
    const voidUnion = await client.sdk.voidUnion({ body: 'Ann' });
    const any = await client.sdk.any({ body: 1 });
    const unknown = await client.sdk.unknown({ body: 1 });

    expect(optional.data?.result.data).toBe('Ann');
    expect(nullish.data?.result.data).toBe('Ann');
    expect(nullable.data?.result.data).toBe('anonymous');
    expect(required.data?.result.data).toBe('Ann');
    expect(voidUnion.data?.result.data).toBe('Ann');
    expect(any.data?.result.data).toBe('1');
    expect(unknown.data?.result.data).toBe('1');
  });

  it.fails('round-trips an optional-input mutation without a body (known failure: the server answers 415)', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.object({ name: z.string() }).optional())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.data?.result.data).toBe('anonymous');
  });

  it.fails('round-trips a nullish-input mutation without a body (known failure: the server answers 415)', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.object({ name: z.string() }).nullish())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.data?.result.data).toBe('anonymous');
  });

  it.fails('round-trips a void-union-input mutation without a body (known failure: the server answers 415)', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.string().or(z.void()))
        .mutation(({ input }) => input ?? 'anonymous'),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.data?.result.data).toBe('anonymous');
  });

  it.fails('round-trips an any-input mutation without a body (known failure: the server answers 415)', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.any())
        .mutation(({ input }) => String(input)),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.data?.result.data).toBe('undefined');
  });

  it.fails('round-trips an unknown-input mutation without a body (known failure: the server answers 415)', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.unknown())
        .mutation(({ input }) => String(input)),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.data?.result.data).toBe('undefined');
  });

  it('round-trips a response without data', async () => {
    const t = initTRPC.create();
    const router = t.router({
      optionalOutput: t.procedure
        .output(z.string().optional())
        .query(() => undefined),
      nullishOutput: t.procedure
        .output(z.string().nullish())
        .query(() => undefined),
      requiredOutput: t.procedure.output(z.string()).query(() => 'name'),
    });
    await using client = await createHeyApiClient({ router });

    const optionalOutput = await client.sdk.optionalOutput();
    const nullishOutput = await client.sdk.nullishOutput();
    const requiredOutput = await client.sdk.requiredOutput();

    expect(optionalOutput.data?.result).toStrictEqual({});
    expect(nullishOutput.data?.result).toStrictEqual({});
    expect(requiredOutput.data?.result).toStrictEqual({ data: 'name' });
  });

  it('round-trips overlapping union values', async () => {
    const t = initTRPC.create();
    type Size = 'small' | 'large' | (string & {});
    const router = t.router({
      updatedAt: t.procedure.query((): Date | string => new Date()),
      deletedAt: t.procedure.query((): Date | string | null => null),
      size: t.procedure.query((): Size => 'small'),
      literalOrNumber: t.procedure.query((): 'auto' | number => 'auto'),
      bigintOrNumber: t.procedure.query(
        (): { value: bigint } | { value: number } => ({ value: 1 }),
      ),
      bareBigintOrNumber: t.procedure.query((): bigint | number => 1),
    });
    await using client = await createHeyApiClient({ router });

    const updatedAt = await client.sdk.updatedAt();
    const deletedAt = await client.sdk.deletedAt();
    const size = await client.sdk.size();
    const literalOrNumber = await client.sdk.literalOrNumber();
    const bigintOrNumber = await client.sdk.bigintOrNumber();
    const bareBigintOrNumber = await client.sdk.bareBigintOrNumber();

    expect(updatedAt.data?.result.data).toBeTypeOf('string');
    expect(
      Number.isNaN(Date.parse(updatedAt.data?.result.data as string)),
    ).toBe(false);
    expect(deletedAt.data?.result.data).toBeNull();
    expect(size.data?.result.data).toBe('small');
    expect(literalOrNumber.data?.result.data).toBe('auto');
    expect(bigintOrNumber.data?.result.data).toEqual({ value: 1 });
    expect(bareBigintOrNumber.data?.result.data).toBe(1);
  });

  it('round-trips tuples of any length', async () => {
    const t = initTRPC.create();
    type TrailingRest = [string, ...number[]];
    type OptionalThenRest = [string, number?, ...boolean[]];
    type LeadingRest = [...string[], number];
    type StrictPair = [string, number];
    const router = t.router({
      trailingRest: t.procedure.query((): TrailingRest => ['hello', 1, 2, 3]),
      optionalThenRest: t.procedure.query((): OptionalThenRest => [
        'hello',
        1,
        true,
      ]),
      leadingRest: t.procedure.query((): LeadingRest => ['a', 'b', 1]),
      strictPair: t.procedure.query((): StrictPair => ['hello', 1]),
    });
    await using client = await createHeyApiClient({ router });

    const trailingRest = await client.sdk.trailingRest();
    const optionalThenRest = await client.sdk.optionalThenRest();
    const leadingRest = await client.sdk.leadingRest();
    const strictPair = await client.sdk.strictPair();

    expect(trailingRest.data?.result.data).toEqual(['hello', 1, 2, 3]);
    expect(optionalThenRest.data?.result.data).toEqual(['hello', 1, true]);
    expect(leadingRest.data?.result.data).toEqual(['a', 'b', 1]);
    expect(strictPair.data?.result.data).toEqual(['hello', 1]);
  });

  it('round-trips template literal values', async () => {
    const t = initTRPC.create();
    type UserId = `user_${string}`;
    type EventName = `a_${string}` | `b_${number}`;
    type BrandedUserId = UserId & { readonly [brand]: 'UserId' };
    const router = t.router({
      userId: t.procedure.query((): UserId => 'user_42'),
      eventName: t.procedure.query((): EventName => 'a_x'),
      branded: t.procedure.query(
        (): BrandedUserId => 'user_42' as BrandedUserId,
      ),
    });
    await using client = await createHeyApiClient({ router });

    const userId = await client.sdk.userId();
    const eventName = await client.sdk.eventName();
    const branded = await client.sdk.branded();

    expect(userId.data?.result.data).toBe('user_42');
    expect(eventName.data?.result.data).toBe('a_x');
    expect(branded.data?.result.data).toBe('user_42');
  });

  it('round-trips an object without its undefined property', async () => {
    const t = initTRPC.create();
    type UserWithUndefinedNickname = {
      id: string;
      nickname: string | undefined;
    };
    type UserWithOptionalNickname = {
      id: string;
      nickname?: string;
    };
    const router = t.router({
      userWithUndefinedNickname: t.procedure.query(
        (): UserWithUndefinedNickname => ({ id: '1', nickname: undefined }),
      ),
      userWithOptionalNickname: t.procedure.query(
        (): UserWithOptionalNickname => ({ id: '1' }),
      ),
    });
    await using client = await createHeyApiClient({ router });

    const withUndefined = await client.sdk.userWithUndefinedNickname();
    const withOptional = await client.sdk.userWithOptionalNickname();

    expect(withUndefined.data?.result.data).toStrictEqual({ id: '1' });
    expect(withOptional.data?.result.data).toStrictEqual({ id: '1' });
  });

  it('round-trips undefined array and tuple elements as null', async () => {
    const t = initTRPC.create();
    type Status = 'active' | 'archived';
    type Item = { id: string };
    type Value = string | null | Value[] | undefined;
    const router = t.router({
      array: t.procedure.query((): Array<string | undefined> => [
        'a',
        undefined,
      ]),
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
    });
    await using client = await createHeyApiClient({ router });

    const array = await client.sdk.array();
    const enumArray = await client.sdk.enumArray();
    const objectArray = await client.sdk.objectArray();
    const tuple = await client.sdk.tuple();
    const optionalTuple = await client.sdk.optionalTuple();
    const restTuple = await client.sdk.restTuple();
    const recursive = await client.sdk.recursive();
    const definedArray = await client.sdk.definedArray();

    expect(array.data?.result.data).toEqual(['a', null]);
    expect(enumArray.data?.result.data).toEqual(['active', null]);
    expect(objectArray.data?.result.data).toEqual([{ id: '1' }, null]);
    expect(tuple.data?.result.data).toEqual([null, 42]);
    expect(optionalTuple.data?.result.data).toEqual(['hello', null]);
    expect(restTuple.data?.result.data).toEqual(['hello', 1, null]);
    expect(recursive.data?.result.data).toEqual(['a', null, ['b']]);
    expect(definedArray.data?.result.data).toEqual(['a']);
  });

  it('round-trips a type shared between input and output', async () => {
    const t = initTRPC.create();
    type OutputFirst = { items: Array<string | undefined> };
    type Plain = { id: string };
    const router = t.router({
      outputFirstOutput: t.procedure.query((): OutputFirst => ({
        items: ['a', undefined],
      })),
      outputFirstInput: t.procedure
        .input(z.custom<OutputFirst>())
        .mutation(({ input }) => input.items.length),
      plain: t.procedure
        .input(z.custom<Plain>())
        .mutation(({ input }): Plain => input),
    });
    await using client = await createHeyApiClient({ router });

    const outputFirstOutput = await client.sdk.outputFirstOutput();
    const outputFirstInput = await client.sdk.outputFirstInput({
      body: { items: ['a'] },
    });
    const plain = await client.sdk.plain({ body: { id: '1' } });

    expect(outputFirstOutput.data?.result.data).toEqual({ items: ['a', null] });
    expect(outputFirstInput.data?.result.data).toBe(1);
    expect(plain.data?.result.data).toEqual({ id: '1' });
  });

  it('rejects a null input element the schema does not allow', async () => {
    const t = initTRPC.create();
    const router = t.router({
      optionalElementInput: t.procedure
        .input(z.array(z.string().optional()))
        .mutation(({ input }) => input.length),
    });
    await using client = await createHeyApiClient({ router });

    const valid = await client.sdk.optionalElementInput({ body: ['a'] });
    const invalid = await client.sdk.optionalElementInput({ body: [null] });

    expect(valid.data?.result.data).toBe(1);
    expect((invalid.error as ErrorBody).error.data.code).toBe('BAD_REQUEST');
  });

  it('round-trips the values that toJSON() returns', async () => {
    const t = initTRPC.create();
    class Money {
      constructor(public cents: number) {}
      toJSON() {
        return (this.cents / 100).toFixed(2);
      }
    }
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
    class Wrapper {
      constructor(public items: unknown[]) {}
      toJSON(): { items: Array<string | undefined> } {
        return { items: ['a', undefined] };
      }
    }
    type Holder = { value: Wrapper };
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
    const router = t.router({
      url: t.procedure.query(() => new URL('https://trpc.io/docs')),
      money: t.procedure.query(() => ({ price: new Money(1999) })),
      plain: t.procedure.query(() => ({ cents: 1999 })),
      cycle: t.procedure.query(() => ({ ping: new Ping() })),
      cycleDirect: t.procedure.query(() => new Ping()),
      cycleUnion: t.procedure.query((): Ping | number => new Ping()),
      holderInput: t.procedure.input(z.custom<Holder>()).mutation(() => 'ok'),
      holderOutput: t.procedure.query((): Holder => ({
        value: new Wrapper([]),
      })),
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
    });
    await using client = await createHeyApiClient({ router });

    const url = await client.sdk.url();
    const money = await client.sdk.money();
    const plain = await client.sdk.plain();
    const cycle = await client.sdk.cycle();
    const cycleDirect = await client.sdk.cycleDirect();
    const cycleUnion = await client.sdk.cycleUnion();
    const holderInput = await client.sdk.holderInput({
      body: { value: { items: ['a'] } },
    });
    const holderOutput = await client.sdk.holderOutput();
    const maybeProperty = await client.sdk.maybeProperty();
    const maybeArray = await client.sdk.maybeArray();
    const omittedProperty = await client.sdk.omittedProperty();
    const branded = await client.sdk.branded();
    const urlInput = await client.sdk.urlInput({
      body: { u: 'https://trpc.io/docs' },
    });
    const selfReturning = await client.sdk.selfReturning();
    const withDate = await client.sdk.withDate();
    const boxedDate = await client.sdk.boxedDate();

    expect(url.data?.result.data).toBe('https://trpc.io/docs');
    expect(money.data?.result.data).toEqual({ price: '19.99' });
    expect(plain.data?.result.data).toEqual({ cents: 1999 });
    expect(cycle.data?.result.data).toEqual({ ping: {} });
    expect(cycleDirect.data?.result.data).toEqual({});
    expect(cycleUnion.data?.result.data).toEqual({});
    expect(holderInput.data?.result.data).toBe('ok');
    expect(holderOutput.data?.result.data).toEqual({
      value: { items: ['a', null] },
    });
    expect(maybeProperty.data?.result.data).toStrictEqual({ label: 'a' });
    expect(maybeArray.data?.result.data).toEqual(['a', null]);
    expect(omittedProperty.data?.result.data).toStrictEqual({ label: 'a' });
    expect(branded.data?.result.data).toBe('19.99');
    expect(urlInput.data?.result.data).toBe('https://trpc.io/docs');
    expect(selfReturning.data?.result.data).toEqual({ count: 3 });
    expect(withDate.data?.result.data).toEqual({
      at: '2025-06-15T10:00:00.000Z',
    });
    expect(boxedDate.data?.result.data).toEqual({});
  });

  it('round-trips optional output keys and required input keys', async () => {
    const t = initTRPC.create();
    type AnyAndUnknown = { id: string; anything: any; something: unknown };
    type AnyShared = { id: string; anything: any };
    type AnyWrapper = { shared: AnyShared };
    type DollarRef = { id: string; $ref: string };
    type MutualInner = { back?: MutualOuter };
    type MutualOuter = { inner: MutualInner; outerAny: any };
    type RelaxedUnion = { id: string; payload: any } | { id: 'ok' };
    type Decorated = (() => void) & { value: unknown };
    type DecoratedUnion = Decorated | { kind: 'other' };
    type CallableResult = ((() => void) & { id: string }) | { id: 'ok' };
    type RecursiveChoiceA = {
      id: string;
      choice: RecursiveChoice;
      payload: any;
    };
    type RecursiveChoiceB = { id: 'ok'; choice?: RecursiveChoice };
    type RecursiveChoice = RecursiveChoiceA | RecursiveChoiceB;
    type Wide = { id: string; payload: any };
    type Tight = { id: string };
    type ComposedResult = (Wide & Tight) | { id: 'ok' };
    type SameKind = { kind: 'ok'; payload: any } | { kind: 'ok' };
    const router = t.router({
      output: t.procedure.query((): AnyAndUnknown => ({
        id: '1',
        anything: undefined,
        something: undefined,
      })),
      input: t.procedure
        .input(z.custom<AnyAndUnknown>())
        .mutation(({ input }) => input.id),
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
      mutualOutput: t.procedure.query((): MutualOuter => ({
        inner: {},
        outerAny: undefined,
      })),
      relaxedUnionOutput: t.procedure.query((): RelaxedUnion => ({ id: 'ok' })),
      relaxedUnionWithPayload: t.procedure.query((): RelaxedUnion => ({
        id: 'x',
        payload: undefined,
      })),
      relaxedUnionInput: t.procedure
        .input(z.custom<RelaxedUnion>())
        .mutation(({ input }) => input.id),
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
    });
    await using client = await createHeyApiClient({ router });

    const output = await client.sdk.output();
    const input = await client.sdk.input({
      body: { id: '1', anything: 1, something: 'x' },
    });
    const wrapperOutput = await client.sdk.wrapperOutput();
    const wrapperInput = await client.sdk.wrapperInput({
      body: { shared: { id: '1', anything: null } },
    });
    const dollarRef = await client.sdk.dollarRef();
    const mutualOutput = await client.sdk.mutualOutput();
    const relaxedUnionOutput = await client.sdk.relaxedUnionOutput();
    const relaxedUnionWithPayload = await client.sdk.relaxedUnionWithPayload();
    const relaxedUnionInput = await client.sdk.relaxedUnionInput({
      body: { id: 'ok' },
    });
    const decoratedOutput = await client.sdk.decoratedOutput();
    const decoratedInput = await client.sdk.decoratedInput({
      body: { value: 'x' },
    });
    const decoratedUnionOutput = await client.sdk.decoratedUnionOutput();
    const decoratedUnionInput = await client.sdk.decoratedUnionInput({
      body: { value: 'x' },
    });
    const callableResultOutput = await client.sdk.callableResultOutput();
    const callableResultInput = await client.sdk.callableResultInput({
      body: { id: 'ok' },
    });
    const recursiveChoiceOutput = await client.sdk.recursiveChoiceOutput();
    const recursiveChoiceInput = await client.sdk.recursiveChoiceInput({
      body: { id: 'ok', choice: { id: 'ok' } },
    });
    const composedResultOutput = await client.sdk.composedResultOutput();
    const composedResultInput = await client.sdk.composedResultInput({
      body: { id: 'ok' },
    });
    const sameKindOutput = await client.sdk.sameKindOutput();
    const sameKindInput = await client.sdk.sameKindInput({
      body: { kind: 'ok', payload: null },
    });

    expect(output.data?.result.data).toEqual({ id: '1' });
    expect(input.data?.result.data).toBe('1');
    expect(wrapperOutput.data?.result.data).toEqual({ shared: { id: '1' } });
    expect(wrapperInput.data?.result.data).toBe('1');
    expect(dollarRef.data?.result.data).toEqual({ id: '1', $ref: 'schema' });
    expect(mutualOutput.data?.result.data).toEqual({ inner: {} });
    expect(relaxedUnionOutput.data?.result.data).toEqual({ id: 'ok' });
    expect(relaxedUnionWithPayload.data?.result.data).toEqual({ id: 'x' });
    expect(relaxedUnionInput.data?.result.data).toBe('ok');
    expect(decoratedOutput.data?.result.data).toEqual({ value: 'x' });
    expect(decoratedInput.data?.result.data).toBe('string');
    expect(decoratedUnionOutput.data?.result.data).toEqual({ value: 'x' });
    expect(decoratedUnionInput.data?.result.data).toBe(true);
    expect(callableResultOutput.data?.result.data).toEqual({ id: 'ok' });
    expect(callableResultInput.data?.result.data).toBe('ok');
    expect(recursiveChoiceOutput.data?.result.data).toEqual({
      id: 'root',
      choice: { id: 'ok', choice: { id: 'ok' } },
    });
    expect(recursiveChoiceInput.data?.result.data).toBe('ok');
    expect(composedResultOutput.data?.result.data).toEqual({ id: 'ok' });
    expect(composedResultInput.data?.result.data).toBe('ok');
    expect(sameKindOutput.data?.result.data).toEqual({ kind: 'ok' });
    expect(sameKindInput.data?.result.data).toBe('ok');
  });

  it('round-trips an overlapping union in an error shape and a response', async () => {
    const t = initTRPC.create();
    class SharedError extends Error {}
    type SharedLeaf = { id: string; payload: any } | { id: 'ok' };
    type Shared = { value: SharedLeaf };
    const withShared = t.procedure.errors((opts) => {
      if (opts.error.cause instanceof SharedError) {
        const shared: Shared = { value: { id: 'ok' } };
        return {
          ...opts.shape,
          data: {
            ...opts.shape.data,
            shared,
          },
        };
      }
      return undefined;
    });
    const errorFirstRouter = t.router({
      withError: withShared.input(z.object({})).mutation(() => ({ ok: true })),
      throwsShared: withShared.input(z.object({})).mutation(() => {
        throw new SharedError('shared');
      }),
      queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
    });
    const dataFirstRouter = t.router({
      queryShared: t.procedure.query((): Shared => ({ value: { id: 'ok' } })),
      withError: withShared.input(z.object({})).mutation(() => ({ ok: true })),
      throwsShared: withShared.input(z.object({})).mutation(() => {
        throw new SharedError('shared');
      }),
    });
    await using errorFirst = await createHeyApiClient({
      router: errorFirstRouter,
    });
    await using dataFirst = await createHeyApiClient({
      router: dataFirstRouter,
    });

    for (const client of [errorFirst, dataFirst]) {
      const queryShared = await client.sdk.queryShared();
      const withError = await client.sdk.withError({ body: {} });
      const throwsShared = await client.sdk.throwsShared({ body: {} });

      expect(queryShared.data?.result.data).toEqual({ value: { id: 'ok' } });
      expect(withError.data?.result.data).toEqual({ ok: true });
      expect(throwsShared.error).toMatchObject({
        error: { data: { shared: { value: { id: 'ok' } } } },
      });
    }
  });
});
