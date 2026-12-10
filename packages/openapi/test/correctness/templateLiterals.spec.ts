import {
  assertWithHeyApi,
  makeCodegenType,
  makeOpenApi,
} from '../harness/assertWithHeyApi';
import { baseProcedure } from '../harness/trpc';

type UserId = `user_${string}`;
type EventName = `a_${string}` | `b_${number}`;
declare const brand: unique symbol;
type BrandedUserId = UserId & { readonly [brand]: 'UserId' };

describe('template literals', () => {
  it('documents a template literal output as a string', async () => {
    const procedure = baseProcedure.query((): UserId => 'user_42');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('documents a union of template literals as a string', async () => {
    const procedure = baseProcedure.query((): EventName => 'a_x');
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });

  it('strips a unique-symbol brand from a template literal', async () => {
    const procedure = baseProcedure.query(
      (): BrandedUserId => 'user_42' as BrandedUserId,
    );
    const openapi = makeOpenApi({ output: { type: 'string' } });
    const expectedCodegenType = makeCodegenType<{
      input: void;
      output: string;
    }>();

    await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
  });
});
