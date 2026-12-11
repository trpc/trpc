import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('brands', () => {
  it('strips a zod brand to its base type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ userId: z.string().brand<'UserId'>() }))
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": { "userId": { "type": "string" } },
            "required": ["userId"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": { "userId": { "type": "string" } },
            "required": ["userId"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { userId: string };
        output: { userId: string };
      };
    }>();
  });

  it('strips intersection brands from inferred string, number and boolean outputs', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          type UserId = string & { __brand: 'UserId' };
          type Score = number & { __brand: 'Score' };
          type Active = boolean & { __brand: 'Active' };
          return {
            userId: 'abc' as UserId,
            score: 99 as Score,
            active: true as Active,
          };
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": {
            "type": "object",
            "properties": {
              "userId": { "type": "string" },
              "score": { "type": "number" },
              "active": { "type": "boolean" },
            },
            "required": ["userId", "score", "active"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { userId: string; score: number; active: boolean };
      };
    }>();
  });
});
