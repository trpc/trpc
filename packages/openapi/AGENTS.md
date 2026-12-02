# @trpc/openapi tests

## Routers

- `test/routers/<name>.router.ts` exports `<Name>` (stem, first letter upper case). Codegen skips any other filename.
- Codegen writes `<name>.openapi.json` and `<name>-heyapi/`. Commit both, never edit them. CI fails if they're stale.
- One small router per feature: one procedure per case, plus a control case.
- It's preferable to extend an existing router with new relevant cases rather than create a new one

## Each test checks three things

1. **Document**: `memoize(() => generateOpenAPIDocument(...))`, `validateOpenApi` returns `[]`, whole schema matched with `toEqual` via `test/types.ts` helpers.
2. **Generated types**: `expectTypeOf` on `<name>-heyapi/types.gen`. Only `pnpm -C packages/openapi typecheck` runs these.
3. **Round trip**:

   ```ts
   await using _server = await heyApiServerResource({ router: FooRouter, client });
   const sdk = new Sdk({ client });
   expect((await sdk.bar()).data?.result.data).toEqual(expected);
   ```

## Edge cases

- If hey-api generates a wrong type from a correct schema (it ignores `minItems`), skip the type check but keep the round trip.
- Mark a known, unfixed bug with `it.fails` and name the symptom. Don't assert the wrong result.
