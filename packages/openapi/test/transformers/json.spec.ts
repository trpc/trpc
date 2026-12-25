import { initTRPC, tracked, TRPCError } from '@trpc/server';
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

async function collect<T>(stream: AsyncIterable<T>): Promise<T[]> {
  const values: T[] = [];
  for await (const value of stream) {
    values.push(value);
  }
  return values;
}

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

  it('round-trips an optional-input mutation without a body', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.object({ name: z.string() }).optional())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.response.status).toBe(200);
    expect(result.data?.result.data).toBe('anonymous');
  });

  it('round-trips a nullish-input mutation without a body', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.object({ name: z.string() }).nullish())
        .mutation(({ input }) => input?.name ?? 'anonymous'),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.response.status).toBe(200);
    expect(result.data?.result.data).toBe('anonymous');
  });

  it('round-trips a void-union-input mutation without a body', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.string().or(z.void()))
        .mutation(({ input }) => input ?? 'anonymous'),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.response.status).toBe(200);
    expect(result.data?.result.data).toBe('anonymous');
  });

  it('round-trips an any-input mutation without a body', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.any())
        .mutation(({ input }) => String(input)),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.response.status).toBe(200);
    expect(result.data?.result.data).toBe('undefined');
  });

  it('round-trips an unknown-input mutation without a body', async () => {
    const t = initTRPC.create();
    const router = t.router({
      procedure: t.procedure
        .input(z.unknown())
        .mutation(({ input }) => String(input)),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.response.status).toBe(200);
    expect(result.data?.result.data).toBe('undefined');
  });

  it('omits undefined any and unknown output properties on the wire', async () => {
    const t = initTRPC.create();
    type AnyAndUnknown = { id: string; anything: any; something: unknown };
    const router = t.router({
      procedure: t.procedure.query((): AnyAndUnknown => ({
        id: '1',
        anything: undefined,
        something: undefined,
      })),
    });
    await using client = await createHeyApiClient({ router });

    const result = await client.sdk.procedure();

    expect(result.data?.result.data).toStrictEqual({ id: '1' });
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
});

describe('json subscriptions', () => {
  it('yields the values of a subscription and nothing else', async () => {
    const t = initTRPC.create();
    const router = t.router({
      ticks: t.procedure
        .input(z.object({ to: z.number() }))
        .subscription(async function* ({ input }) {
          for (let n = 1; n <= input.to; n++) {
            yield { n };
          }
        }),
    });
    await using client = await createHeyApiClient({ router });

    const { stream } = await client.sdk.ticks({ query: { input: { to: 3 } } });

    expect(await collect(stream)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
  });

  it('reports ids and control events to onSseEvent', async () => {
    const t = initTRPC.create();
    const router = t.router({
      feed: t.procedure.subscription(async function* () {
        yield tracked('a', { text: 'one' });
        yield { text: 'two' };
      }),
    });
    await using client = await createHeyApiClient({ router });
    const events: unknown[] = [];

    const { stream } = await client.sdk.feed({
      onSseEvent: (event) =>
        events.push([event.event ?? 'message', event.id, event.data]),
    });

    expect(await collect(stream)).toEqual([{ text: 'one' }, { text: 'two' }]);
    expect(events).toMatchInlineSnapshot(`
      [
        [
          "connected",
          undefined,
          undefined,
        ],
        [
          "message",
          "a",
          {
            "text": "one",
          },
        ],
        [
          "message",
          "",
          {
            "text": "two",
          },
        ],
        [
          "restore-id",
          "a",
          undefined,
        ],
        [
          "return",
          "a",
          undefined,
        ],
      ]
    `);
  });

  it('keeps undefined, null and a value that looks like the internal envelope', async () => {
    const t = initTRPC.create();
    const router = t.router({
      values: t.procedure.subscription(async function* () {
        yield 1;
        yield undefined;
        yield null;
        yield { '~trpc-sse-value': ['inner'] };
      }),
    });
    await using client = await createHeyApiClient({ router });

    const { stream } = await client.sdk.values();

    expect(await collect(stream)).toStrictEqual([
      1,
      undefined,
      null,
      { '~trpc-sse-value': ['inner'] },
    ]);
  });

  it('passes an error of the procedure to onSseError', async () => {
    const t = initTRPC.create();
    const router = t.router({
      fails: t.procedure.subscription(async function* () {
        yield 1;
        throw new TRPCError({ code: 'FORBIDDEN', message: 'nope' });
      }),
      rejects: t.procedure
        .input(z.object({ channel: z.string() }))
        .subscription(async function* () {
          yield 1;
        }),
    });
    await using client = await createHeyApiClient({ router });
    const errors: unknown[] = [];
    const options = {
      onSseError: (error: unknown) => errors.push(error),
      sseMaxRetryAttempts: 1,
    };

    const fails = await client.sdk.fails(options);
    const rejects = await client.sdk.rejects({
      ...options,
      query: { input: { channel: 1 } },
    });

    expect(await collect(fails.stream)).toEqual([1]);
    expect(await collect(rejects.stream)).toEqual([]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBeInstanceOf(Error);
    expect(errors[0]).toMatchObject({
      message: 'nope',
      cause: { error: { data: { code: 'FORBIDDEN', httpStatus: 403 } } },
    });
    expect(errors[1]).toMatchObject({
      cause: { error: { data: { code: 'BAD_REQUEST', httpStatus: 400 } } },
    });
  });

  it('reconnects after an error with the last tracked id', async () => {
    const t = initTRPC.create();
    const resumable = t.procedure.input(
      z.object({ lastEventId: z.string().nullish() }).optional(),
    );
    const router = t.router({
      tracked: resumable.subscription(async function* ({ input }) {
        if (input?.lastEventId) {
          yield `resumed after ${input.lastEventId}`;
          return;
        }
        yield tracked('1', 'first');
        throw new Error('dropped');
      }),
      plainAfterTracked: resumable.subscription(async function* ({ input }) {
        if (input?.lastEventId) {
          yield `resumed after ${input.lastEventId}`;
          return;
        }
        yield tracked('1', 'first');
        yield 'plain';
        throw new Error('dropped');
      }),
    });
    await using client = await createHeyApiClient({ router });
    const options = { sseDefaultRetryDelay: 1, sseMaxRetryAttempts: 2 };

    const trackedOnly = await client.sdk.tracked(options);
    const plainAfterTracked = await client.sdk.plainAfterTracked(options);

    expect(await collect(trackedOnly.stream)).toEqual([
      'first',
      'resumed after 1',
    ]);
    expect(await collect(plainAfterTracked.stream)).toEqual([
      'first',
      'plain',
      'resumed after 1',
    ]);
  });

  it('stops reconnecting once the caller aborts in onSseError', async () => {
    const t = initTRPC.create();
    let calls = 0;
    const router = t.router({
      fails: t.procedure.subscription(async function* () {
        calls++;
        yield calls;
        throw new Error('dropped');
      }),
    });
    await using client = await createHeyApiClient({ router });
    const controller = new AbortController();

    const { stream } = await client.sdk.fails({
      signal: controller.signal,
      onSseError: () => controller.abort(),
      sseDefaultRetryDelay: 1,
    });

    expect(await collect(stream)).toEqual([1]);
    expect(calls).toBe(1);
  });

  it('ends the subscription on the server when the caller aborts', async () => {
    const t = initTRPC.create();
    const onClosed = vi.fn();
    const router = t.router({
      forever: t.procedure.subscription(async function* ({ signal }) {
        try {
          yield 1;
          await new Promise((resolve) =>
            signal?.addEventListener('abort', resolve),
          );
        } finally {
          onClosed();
        }
      }),
    });
    await using client = await createHeyApiClient({ router });
    const controller = new AbortController();
    const values: unknown[] = [];

    const { stream } = await client.sdk.forever({
      signal: controller.signal,
      sseDefaultRetryDelay: 1,
    });
    for await (const value of stream) {
      values.push(value);
      controller.abort();
    }

    expect(values).toEqual([1]);
    await vi.waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
  });

  it('sends the request through a fetch the caller passes', async () => {
    const t = initTRPC.create();
    const router = t.router({
      ticks: t.procedure.subscription(async function* () {
        yield 1;
      }),
    });
    const urls: string[] = [];
    await using client = await createHeyApiClient({
      router,
      fetch: (input, init) => {
        urls.push(
          new URL(input instanceof Request ? input.url : input).pathname,
        );
        return fetch(input, init);
      },
    });

    const { stream } = await client.sdk.ticks();

    expect(await collect(stream)).toEqual([1]);
    expect(urls).toEqual(['/ticks']);
  });
});
