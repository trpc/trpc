import { octetInputParser } from '@trpc/server/http';
import { z } from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

describe('content types', () => {
  it('documents a FormData input as multipart/form-data', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.instanceof(FormData))
          .mutation(({ input }) => ({ keys: [...input.keys()] })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "output": {
            "type": "object",
            "properties": { "keys": { "type": "array", "items": { "type": "string" } } },
            "required": ["keys"],
            "additionalProperties": false,
          },
          "requestBody": {
            "required": true,
            "content": { "multipart/form-data": { "schema": { "type": "object" } } },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { [key: string]: unknown };
        output: { keys: string[] };
      };
    }>();
  });

  it('documents octetInputParser as application/octet-stream', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(octetInputParser)
          .mutation(async ({ input }) => ({
            size: (await new Response(input).arrayBuffer()).byteLength,
          })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "output": {
            "type": "object",
            "properties": { "size": { "type": "number" } },
            "required": ["size"],
            "additionalProperties": false,
          },
          "requestBody": {
            "required": true,
            "content": {
              "application/octet-stream": { "schema": { "type": "string", "format": "binary" } },
            },
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: Blob | File;
        output: { size: number };
      };
    }>();
  });

  it('keeps a JSON input as application/json', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.object({ name: z.string() }))
          .mutation(({ input }) => ({ name: input.name })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
          "output": {
            "type": "object",
            "properties": { "name": { "type": "string" } },
            "required": ["name"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { name: string };
        output: { name: string };
      };
    }>();
  });

  it('keeps a user type named File as application/json', async () => {
    interface File {
      id: string;
      path: string;
    }
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(z.custom<File>())
          .mutation(({ input }) => ({ id: input.id })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "POST /procedure": {
          "input": { "$ref": "#/components/schemas/File" },
          "output": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "File": {
            "type": "object",
            "properties": { "id": { "type": "string" }, "path": { "type": "string" } },
            "required": ["id", "path"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: { id: string; path: string };
        output: { id: string };
      };
    }>();
  });
});
