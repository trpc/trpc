# @trpc/openapi tests

## Layout

- `test/correctness/<concept>.spec.ts`: one test per case. Each test builds a router, snapshots the OpenAPI document it produces, and checks the hey-api types generated from it. Name the file after the TypeScript concept (`unions`, `tuples`, `recursive`). Use `errors`, `document`, `descriptions` and `naming` for cases that are not about one type.
- `test/transformers/<transformer>.spec.ts`: round trips through a generated hey-api client for each data transformer, plus `clientConfig.spec.ts` for the client config helpers.
- `test/harness/`: the helpers, matchers and snapshot serializer, with their own self-tests in `harness.spec.ts`. `test/fixtures/`: router files for tests that call `generateOpenAPIDocument` or the CLI on a path.

Nothing generated is committed. The harness writes hey-api output to `test/.cache/` (gitignored), keyed by a hash of the document. A failing type check prints the paths of `types.gen.ts` and the check file it wrote. `openapi.json` is in the same directory.

## A correctness test

```ts
it('infers a number output', async () => {
  const doc = generateOpenApiDoc(
    t.router({ procedure: baseProcedure.query(() => 1) }),
  );
  await expect(doc).toBeValidOpenApiDoc();
  expect(doc).toMatchInlineSnapshot(`
    { "GET /procedure": { "output": { "type": "number" } } }
  `);
  await expect(doc).toGenerateHeyApiTypes<{
    procedure: { input: void; output: number };
  }>();
});
```

- `generateOpenApiDoc(router, options?)` reads the router type from the source at its call site, so pass the `t.router({ ... })` expression inline. Declare procedures as properties of that literal: input-type recovery and JSDoc descriptions need it.
- Write `toMatchInlineSnapshot()` empty and run `vitest -u` to fill it, then read the result. The serializer prints each operation as `"METHOD /path"` and folds the standard parts into `input`, `input?`, `output` and `output?`. It leaves out the default `openapi`, `info`, `jsonSchemaDialect`, derived `operationId` and `tags`, and the shared error response. Anything non-standard prints in full.
- `toGenerateHeyApiTypes<{ ... }>()` takes every procedure of the router, keyed by its path (`'user.get'`). Each one has the shape `{ input; output }`. Use `void` when there is no input or no `result.data`, and `X | undefined` when it is optional. The match must be exact, so an extra `any` or a missing optional property fails and shows a diff.
- `toGenerateHeyApiNamedTypes<{ Name: ... }>()` checks the named types you list (`Gen.Name`) and ignores the rest.
- Expected types can use globals, types declared at the top level of the spec file and types declared in an enclosing scope of the call. The innermost scope wins. Imported types cannot be used.
- Matchers that check types or validity are async, so `await` them.

## Harness rules

- `toBeValidOpenApiDoc` runs the apidom OpenAPI 3.1 linter. Three known deviations are accepted in `test/harness/matchers.ts` (`ACCEPTED_PROBLEMS`), each with a reason. Add one there only with a reason, and match it to the exact line.
- `createHeyApiClient({ router, ... })` in transformer specs finds its router the same way. Pass `router` in an object literal.
- Mark a known, unfixed bug with `it.fails` and name the symptom. Do not assert the wrong result.
