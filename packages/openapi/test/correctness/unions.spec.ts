import { z } from 'zod';
import type { SchemaObject } from '../../src/types';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type Size = 'small' | 'large' | (string & {});
type TextBlock = { type: 'text'; content: string };
type ImageBlock = { type: 'image'; url: string; width: number; height: number };
type VideoBlock = { type: 'video'; url: string; duration: number };

describe('unions', () => {
  it('adds a discriminator to a zod discriminated union input', async () => {
    const procedure = baseProcedure
      .input(
        z.discriminatedUnion('type', [
          z.object({ type: z.literal('text'), content: z.string() }),
          z.object({
            type: z.literal('image'),
            url: z.string(),
            width: z.number(),
            height: z.number(),
          }),
          z.object({
            type: z.literal('video'),
            url: z.string(),
            duration: z.number(),
          }),
        ]),
      )
      .mutation(({ input }) => input);
    const schema: SchemaObject = {
      oneOf: [
        {
          type: 'object',
          properties: {
            type: { type: 'string', const: 'text' },
            content: { type: 'string' },
          },
          required: ['type', 'content'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            type: { type: 'string', const: 'image' },
            url: { type: 'string' },
            width: { type: 'number' },
            height: { type: 'number' },
          },
          required: ['type', 'url', 'width', 'height'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            type: { type: 'string', const: 'video' },
            url: { type: 'string' },
            duration: { type: 'number' },
          },
          required: ['type', 'url', 'duration'],
          additionalProperties: false,
        },
      ],
      discriminator: { propertyName: 'type' },
    };
    const openapi = makeOpenApi({
      input: structuredClone(schema),
      output: structuredClone(schema),
    });
    const expectedCodegenType = makeCodegenType<{
      input: TextBlock | ImageBlock | VideoBlock;
      output: TextBlock | ImageBlock | VideoBlock;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('adds a discriminator to a zod discriminated union output', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          title: z.string(),
          body: z.string(),
          tags: z.array(z.string()).optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .output(
        z.discriminatedUnion('status', [
          z.object({
            status: z.literal('success'),
            id: z.number(),
            createdAt: z.string(),
          }),
          z.object({
            status: z.literal('error'),
            message: z.string(),
            code: z.number(),
          }),
        ]),
      )
      .mutation(({ input: _input }) => ({
        status: 'success' as const,
        id: 1,
        createdAt: new Date().toISOString(),
      }));
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          body: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          metadata: { type: 'object', additionalProperties: {} },
        },
        required: ['title', 'body'],
        additionalProperties: false,
      },
      output: {
        oneOf: [
          {
            type: 'object',
            properties: {
              status: { type: 'string', const: 'success' },
              id: { type: 'number' },
              createdAt: { type: 'string' },
            },
            required: ['status', 'id', 'createdAt'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              status: { type: 'string', const: 'error' },
              message: { type: 'string' },
              code: { type: 'number' },
            },
            required: ['status', 'message', 'code'],
            additionalProperties: false,
          },
        ],
        discriminator: { propertyName: 'status' },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: {
        title: string;
        body: string;
        tags?: Array<string>;
        metadata?: { [key: string]: unknown };
      };
      output:
        | { status: 'success'; id: number; createdAt: string }
        | { status: 'error'; message: string; code: number };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('adds a discriminator to an inferred discriminated union output', async () => {
    const procedure = baseProcedure.mutation(() => {
      const result =
        Math.random() > 0.5
          ? { type: 'success' as const, id: 1, createdAt: '2024-01-01' }
          : { type: 'error' as const, message: 'fail', code: 500 };
      return result;
    });
    const openapi = makeOpenApi({
      output: {
        oneOf: [
          {
            type: 'object',
            properties: {
              type: { type: 'string', const: 'success' },
              id: { type: 'number' },
              createdAt: { type: 'string' },
              message: {},
              code: {},
            },
            required: ['type', 'id', 'createdAt'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: {
              id: {},
              createdAt: {},
              type: { type: 'string', const: 'error' },
              message: { type: 'string' },
              code: { type: 'number' },
            },
            required: ['type', 'message', 'code'],
            additionalProperties: false,
          },
        ],
        discriminator: { propertyName: 'type' },
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output:
        | {
            type: 'success';
            id: number;
            createdAt: string;
            message?: unknown;
            code?: unknown;
          }
        | {
            id?: unknown;
            createdAt?: unknown;
            type: 'error';
            message: string;
            code: number;
          };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a zod union of primitives without a discriminator', async () => {
    const procedure = baseProcedure
      .input(
        z.object({
          value: z.union([z.string(), z.number(), z.boolean()]),
        }),
      )
      .query(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: { value: { type: ['string', 'number', 'boolean'] } },
        required: ['value'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { value: { type: ['string', 'number', 'boolean'] } },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { value: string | number | boolean };
      output: { value: string | number | boolean };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('infers a string | number | boolean property', async () => {
    const procedure = baseProcedure.query(() => {
      const val = 'hello' as string | number | boolean;
      return { value: val };
    });
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { value: { type: ['string', 'number', 'boolean'] } },
        required: ['value'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { value: string | number | boolean };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents Date | string as a plain string', async () => {
    const procedure = baseProcedure.query((): Date | string => new Date());
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents Date | string | null as a nullable string', async () => {
    const procedure = baseProcedure.query((): Date | string | null => null);
    const openapi = makeOpenApi({ output: { type: ['string', 'null'] } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string | null;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents string literals widened with string & {} as a string', async () => {
    const procedure = baseProcedure.query((): Size => 'small');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('keeps union members of different types in oneOf', async () => {
    const procedure = baseProcedure.query((): 'auto' | number => 'auto');
    const openapi = makeOpenApi({
      output: {
        oneOf: [{ type: 'number' }, { type: 'string', const: 'auto' }],
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: number | 'auto';
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
