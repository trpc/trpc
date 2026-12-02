# @trpc/openapi tests

## Routers

- `test/routers/<name>.router.ts` exports `<Name>` (stem, first letter upper case). Codegen skips any other filename.
- Codegen writes `<name>.openapi.json` and `<name>-heyapi/`. Commit both, never edit them. CI fails if they're stale.
- Add cases to the closest existing router, not a new one. Type-conversion fixes go in `edgeCaseRouter` as a sub-router named after the feature, such as `nullableEnum: t.router({...})`.
- Add a router only if it needs its own `initTRPC` config, as `pathSeparatorRouter` does.
- Use one procedure per case, plus a control case.
- Tests can stay in their own `<feature>.test.ts` file and use the shared router.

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
