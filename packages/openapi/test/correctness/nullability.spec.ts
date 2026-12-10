import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

describe('nullability', () => {
  it('documents nullable and optional zod unions', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          value: z.union([z.string(), z.number()]).nullable(),
          optionalValue: z.union([z.string(), z.number()]).optional(),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          value: { type: ['string', 'number', 'null'] },
          optionalValue: { type: ['string', 'number'] },
        },
        required: ['value'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          value: { type: ['string', 'number', 'null'] },
          optionalValue: { type: ['string', 'number'] },
        },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { value: string | number | null; optionalValue?: string | number };
      output: {
        value: string | number | null;
        optionalValue?: string | number;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a string | null property', async () => {
    const procedure = baseProcedure.query(() => {
      const val = null as string | null;
      return { value: val };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { value: { type: ['string', 'null'] } },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { value: string | null };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers nested nullable and optional properties', async () => {
    const procedure = baseProcedure.query(() => {
      const result: {
        outer: {
          inner: string | null;
          maybeNum?: number;
        } | null;
      } = { outer: { inner: null } };
      return result;
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          outer: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  inner: { type: ['string', 'null'] },
                  maybeNum: { type: 'number' },
                },
                required: ['inner'],
                additionalProperties: false,
              },
              { type: 'null' },
            ],
          },
        },
        required: ['outer'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: {
        outer: {
          inner: string | null;
          maybeNum?: number;
        } | null;
      };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('leaves optional properties out of required', async () => {
    const procedure = baseProcedure.query(() => {
      const result: { name: string; age?: number; email?: string } = {
        name: 'Alice',
      };
      return result;
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'number' },
          email: { type: 'string' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { name: string; age?: number; email?: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents boolean | null as a type array', async () => {
    const procedure = baseProcedure.query(() => {
      const val = true as boolean | null;
      return { flag: val };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { flag: { type: ['boolean', 'null'] } },
        required: ['flag'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { flag: boolean | null };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a nullable object output', async () => {
    const procedure = baseProcedure.query(() => {
      const val = null as { id: number; name: string } | null;
      return val;
    });
    const openapi = makeOpenApi({
      output: {
        oneOf: [
          {
            type: 'object',
            properties: { id: { type: 'number' }, name: { type: 'string' } },
            required: ['id', 'name'],
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { id: number; name: string } | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents string | number | null', async () => {
    const procedure = baseProcedure.query(() => {
      const val = null as string | number | null;
      return { value: val };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { value: { type: ['string', 'number', 'null'] } },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { value: string | number | null };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('lists null in the enum of a nullable string literal union', async () => {
    type Status = 'active' | 'archived';
    const procedure = baseProcedure.query((): Status | null => null);
    const openapi = makeOpenApi({
      output: { type: ['string', 'null'], enum: ['active', 'archived', null] },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: 'active' | 'archived' | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('lists null in the enum of a nullable number literal union', async () => {
    const procedure = baseProcedure.query((): 1 | 2 | 3 | null => null);
    const openapi = makeOpenApi({
      output: { type: ['number', 'null'], enum: [1, 2, 3, null] },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: 1 | 2 | 3 | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('lists null in the enum of a nullable zod enum input', async () => {
    const procedure = baseProcedure
      .input(z.object({ status: z.enum(['active', 'archived']).nullable() }))
      .query(({ input }) => input.status);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          status: {
            type: ['string', 'null'],
            enum: ['active', 'archived', null],
          },
        },
        required: ['status'],
        additionalProperties: false,
      },
      output: { type: ['string', 'null'], enum: ['active', 'archived', null] },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { status: 'active' | 'archived' | null };
      output: 'active' | 'archived' | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the query input of a procedure whose input is optional', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string().optional() }).optional())
      .output(z.object({ name: z.string().optional() }).optional())
      .query((opts) => opts.input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { name: { type: 'string' } },
        additionalProperties: false,
      },
      inputOptional: true,
      output: {
        type: 'object',
        properties: { name: { type: 'string' } },
        additionalProperties: false,
      },
      outputOptional: true,
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name?: string } | undefined;
      output: { name?: string } | undefined;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the query input of a procedure whose input is nullish', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string().nullish() }).nullish())
      .output(z.object({ name: z.string().nullish() }).nullish())
      .query((opts) => opts.input);
    const openapi = makeOpenApi({
      input: {
        oneOf: [
          {
            type: 'object',
            properties: { name: { type: ['string', 'null'] } },
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
      inputOptional: true,
      output: {
        oneOf: [
          {
            type: 'object',
            properties: { name: { type: ['string', 'null'] } },
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
      outputOptional: true,
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name?: string | null } | null | undefined;
      output: { name?: string | null } | null | undefined;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('requires the query input of a procedure whose input is only nullable', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string().nullable() }).nullable())
      .output(z.object({ name: z.string().nullable() }).nullable())
      .query((opts) => opts.input);
    const openapi = makeOpenApi({
      input: {
        oneOf: [
          {
            type: 'object',
            properties: { name: { type: ['string', 'null'] } },
            required: ['name'],
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
      output: {
        oneOf: [
          {
            type: 'object',
            properties: { name: { type: ['string', 'null'] } },
            required: ['name'],
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name: string | null } | null;
      output: { name: string | null } | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the body of a mutation whose input is optional', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string() }).optional())
      .mutation(({ input }) => input?.name ?? 'anonymous');
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
        additionalProperties: false,
      },
      inputOptional: true,
      output: { type: 'string' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name: string } | undefined;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the body of a mutation whose input is nullish', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string() }).nullish())
      .mutation(({ input }) => input?.name ?? 'anonymous');
    const openapi = makeOpenApi({
      input: {
        oneOf: [
          {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
      inputOptional: true,
      output: { type: 'string' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name: string } | null | undefined;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the body of a mutation whose input is any', async () => {
    type ProcedureInput = unknown;
    const procedure = baseProcedure
      .input(z.any())
      .mutation(({ input }) => String(input));
    const openapi = makeOpenApi({
      input: { $ref: '#/components/schemas/ProcedureInput' },
      inputOptional: true,
      output: { type: 'string' },
      components: { ProcedureInput: {} },
    });
    const expectedCodegenType = makeCodegenType<{
      input: ProcedureInput;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the body of a mutation whose input is unknown', async () => {
    type ProcedureInput = unknown;
    const procedure = baseProcedure
      .input(z.unknown())
      .mutation(({ input }) => String(input));
    const openapi = makeOpenApi({
      input: { $ref: '#/components/schemas/ProcedureInput' },
      inputOptional: true,
      output: { type: 'string' },
      components: { ProcedureInput: {} },
    });
    const expectedCodegenType = makeCodegenType<{
      input: ProcedureInput;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('still requires the body of a mutation whose input is not optional', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string() }))
      .mutation(({ input }) => input.name);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
        additionalProperties: false,
      },
      output: { type: 'string' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name: string };
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require the body of a mutation whose input is a union with void', async () => {
    const procedure = baseProcedure
      .input(z.string().or(z.void()))
      .mutation(({ input }) => input ?? 'anonymous');
    const openapi = makeOpenApi({
      input: { type: 'string' },
      inputOptional: true,
      output: { type: 'string' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: string | undefined;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('still requires the body of a mutation whose input only accepts null', async () => {
    const procedure = baseProcedure
      .input(z.object({ name: z.string() }).nullable())
      .mutation(({ input }) => input?.name ?? 'anonymous');
    const openapi = makeOpenApi({
      input: {
        oneOf: [
          {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
            additionalProperties: false,
          },
          { type: 'null' },
        ],
      },
      output: { type: 'string' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { name: string } | null;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require result.data when the output is optional', async () => {
    const procedure = baseProcedure
      .output(z.string().optional())
      .query(() => undefined);
    const openapi = makeOpenApi({
      output: { type: 'string' },
      outputOptional: true,
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string | undefined;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require result.data when the output is nullish', async () => {
    const procedure = baseProcedure
      .output(z.string().nullish())
      .query(() => undefined);
    const openapi = makeOpenApi({
      output: { type: ['string', 'null'] },
      outputOptional: true,
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string | null | undefined;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('requires result.data when the output is not optional', async () => {
    const procedure = baseProcedure.output(z.string()).query(() => 'name');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('requires result.data when the output is only nullable', async () => {
    const procedure = baseProcedure
      .output(z.string().nullable())
      .query(() => 'name');
    const openapi = makeOpenApi({ output: { type: ['string', 'null'] } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require a property whose type includes undefined', async () => {
    type UserWithUndefinedNickname = {
      id: string;
      nickname: string | undefined;
    };
    type ExpectedUser = { id: string; nickname?: string };
    const procedure = baseProcedure.query((): UserWithUndefinedNickname => ({
      id: '1',
      nickname: undefined,
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/UserWithUndefinedNickname' },
      components: {
        UserWithUndefinedNickname: {
          type: 'object',
          properties: { id: { type: 'string' }, nickname: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: ExpectedUser;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not require an optional property', async () => {
    type UserWithOptionalNickname = {
      id: string;
      nickname?: string;
    };
    const procedure = baseProcedure.query((): UserWithOptionalNickname => ({
      id: '1',
    }));
    const openapi = makeOpenApi({
      output: { $ref: '#/components/schemas/UserWithOptionalNickname' },
      components: {
        UserWithOptionalNickname: {
          type: 'object',
          properties: { id: { type: 'string' }, nickname: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: UserWithOptionalNickname;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('allows null for an array element that may be undefined', async () => {
    const procedure = baseProcedure.query((): Array<string | undefined> => [
      'a',
      undefined,
    ]);
    const openapi = makeOpenApi({
      output: { type: 'array', items: { type: ['string', 'null'] } },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<string | null>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('adds null to the enum of a literal union array element', async () => {
    type Status = 'active' | 'archived';
    const procedure = baseProcedure.query((): Array<Status | undefined> => [
      'active',
      undefined,
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: {
          type: ['string', 'null'],
          enum: ['active', 'archived', null],
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<'active' | 'archived' | null>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('allows null beside a referenced object array element', async () => {
    type Item = { id: string };
    const procedure = baseProcedure.query((): Array<Item | undefined> => [
      { id: '1' },
      undefined,
    ]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: {
          anyOf: [{ $ref: '#/components/schemas/Item' }, { type: 'null' }],
        },
      },
      components: {
        Item: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
          additionalProperties: false,
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<Item | null>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('uses anyOf for null beside a referenced element that already accepts null', async () => {
    type Value = string | null | Value[] | undefined;
    type ExpectedValue = string | Array<ExpectedValue | null> | null;
    const procedure = baseProcedure.query((): Value[] => ['a', null, ['b']]);
    const openapi = makeOpenApi({
      output: {
        type: 'array',
        items: {
          anyOf: [{ $ref: '#/components/schemas/Value' }, { type: 'null' }],
        },
      },
      components: {
        Value: {
          oneOf: [
            { type: 'string' },
            {
              type: 'array',
              items: {
                anyOf: [
                  { $ref: '#/components/schemas/Value' },
                  { type: 'null' },
                ],
              },
            },
            { type: 'null' },
          ],
        },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: Array<ExpectedValue | null>;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('does not allow null for an input array element that may be undefined', async () => {
    const procedure = baseProcedure
      .input(z.array(z.string().optional()))
      .mutation(({ input }) => input.length);
    const openapi = makeOpenApi({
      input: { type: 'array', items: { type: 'string' } },
      output: { type: 'number' },
    });
    const expectedCodegenType = makeCodegenType<{
      input: Array<string>;
      output: number;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
