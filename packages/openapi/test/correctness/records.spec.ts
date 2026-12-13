import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('records', () => {
  it('documents zod records with typed additionalProperties and types them as index signatures', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(
            z.object({
              metadata: z.record(z.string(), z.string()),
              scores: z.record(z.string(), z.number()),
            }),
          )
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": {
            "type": "object",
            "properties": {
              "metadata": {
                "type": "object",
                "additionalProperties": { "type": "string" },
              },
              "scores": {
                "type": "object",
                "additionalProperties": { "type": "number" },
              },
            },
            "required": ["metadata", "scores"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": {
              "metadata": {
                "type": "object",
                "additionalProperties": { "type": "string" },
              },
              "scores": {
                "type": "object",
                "additionalProperties": { "type": "number" },
              },
            },
            "required": ["metadata", "scores"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: {
          metadata: {
            [key: string]: string;
          };
          scores: {
            [key: string]: number;
          };
        };
        output: {
          metadata: {
            [key: string]: string;
          };
          scores: {
            [key: string]: number;
          };
        };
      };
    }>();
  });

  it('infers a Record<string, number> output as an object with additionalProperties', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(() => {
          const map: Record<string, number> = { a: 1, b: 2 };
          return map;
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "output": { "type": "object", "additionalProperties": { "type": "number" } },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: {
          [key: string]: number;
        };
      };
    }>();
  });
});
