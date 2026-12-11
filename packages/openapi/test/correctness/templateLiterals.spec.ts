import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

type UserId = `user_${string}`;
type EventName = `a_${string}` | `b_${number}`;
declare const brand: unique symbol;
type BrandedUserId = UserId & { readonly [brand]: 'UserId' };

describe('template literals', () => {
  it('documents a template literal output as a string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): UserId => 'user_42'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it('documents a union of template literals as a string', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query((): EventName => 'a_x'),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });

  it('strips a unique-symbol brand from a template literal', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure.query(
          (): BrandedUserId => 'user_42' as BrandedUserId,
        ),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(
      `{ "GET /procedure": { "output": { "type": "string" } } }`,
    );
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: string;
      };
    }>();
  });
});
