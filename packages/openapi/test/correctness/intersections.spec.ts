import { z } from 'zod';
import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type DisjointIntersection = { name: string } & { age: number };
type ConflictingIntersection = { id: string; label: string } & {
  id: number;
  extra: boolean;
};

describe('intersections', () => {
  it('documents a zod intersection of objects', async () => {
    const procedure = baseProcedure
      .input(
        z.intersection(
          z.object({ id: z.number() }),
          z.object({ name: z.string(), email: z.string() }),
        ),
      )
      .mutation(({ input }) => input);
    const openapi = makeOpenApi({
      input: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          name: { type: 'string' },
          email: { type: 'string' },
        },
        required: ['id', 'name', 'email'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          name: { type: 'string' },
          email: { type: 'string' },
        },
        required: ['id', 'name', 'email'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: { id: number; name: string; email: string };
      output: { id: number; name: string; email: string };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('merges a disjoint intersection into one object', async () => {
    const procedure = baseProcedure.query((): DisjointIntersection => ({
      name: 'Alice',
      age: 30,
    }));
    const openapi = makeOpenApi({
      output: {
        type: 'object',
        properties: { name: { type: 'string' }, age: { type: 'number' } },
        required: ['name', 'age'],
        additionalProperties: false,
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { name: string; age: number };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('uses allOf for an intersection with conflicting property types', async () => {
    const procedure = baseProcedure.query(
      () =>
        ({
          id: 1,
          label: 'test',
          extra: true,
        }) as ConflictingIntersection,
    );
    const openapi = makeOpenApi({
      output: {
        allOf: [
          {
            type: 'object',
            properties: { id: { type: 'string' }, label: { type: 'string' } },
            required: ['id', 'label'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: { id: { type: 'number' }, extra: { type: 'boolean' } },
            required: ['id', 'extra'],
            additionalProperties: false,
          },
        ],
      },
    });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: { id: string; label: string } & { id: number; extra: boolean };
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
