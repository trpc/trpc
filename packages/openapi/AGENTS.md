# @trpc/openapi tests

## Layout

- `test/correctness/<concept>.spec.ts`: one test per case. Each test declares a procedure, the OpenAPI it must produce, and the hey-api type it must generate. Name the file after the TypeScript concept (`unions`, `tuples`, `recursive`). Use `errors`, `document`, `descriptions` and `naming` for cases that are not about one type.
- `test/transformers/<transformer>.spec.ts`: round trips through a generated hey-api client for each data transformer, plus `clientConfig.spec.ts` for the client config helpers.
- `test/harness/`: the helpers. `test/fixtures/`: router files for tests that call `generateOpenAPIDocument` or the CLI on a path.

Nothing generated is committed. The harness writes hey-api output to `test/.cache/` (gitignored). Open `test/.cache/heyapi/<spec>/<test>/` to see the document, `types.gen.ts` and the type check of a test.

## A correctness test

```ts
it('infers a number output', async () => {
  const procedure = baseProcedure.query(() => 1);
  const openapi = makeOpenApi({
    output: { type: 'number' },
  });
  const expectedCodegenType = makeCodegenType<{
    input: void;
    output: number;
  }>();

  await assertWithHeyApi({ procedure, openapi, expectedCodegenType });
});
```

- `makeOpenApi` takes `input`, `inputOptional`, `output`, `outputOptional`, `components` and `description`. Leave out what the procedure does not have. `components` holds only the schemas that the input and output reference.
- `makeCodegenType` takes `{ input; output }`. Use `void` when there is no input or no `result.data`, and `X | undefined` when it is optional. The harness requires an exact type match, so an extra `any` or a missing optional property fails.
- The expected type can use globals, top-level types of the spec file and types declared inside the same test, but not imported types or types from other tests.
- For cases that need several procedures, a custom `initTRPC` config or document options, use `assertRouterWithHeyApi({ router, options, expectedCodegenType })`. It returns the document, so assert the fragments with `toEqual`. Its type check compares only the procedures and types you list. Use `makeRouterCodegenType<{ procedures?: { 'a.b': { input; output } }; types?: { SomeHeyApiName: ... } }>()`.

## Harness rules

- The harness finds the current test in the spec source by its full name. Test names must be unique string literals, and there is no `it.each`.
- Use one harness call and at most one `makeCodegenType` call per test. Name the variable `procedure`: hey-api names the types after it (`ProcedureData`).
- Every harness call also validates the whole document, so do not add separate validity tests. `assertWithHeyApi` also checks that a query is a GET with a `deepObject` `input` parameter, a mutation is a POST with a body, and the error response is the shared one.
- Mark a known, unfixed bug with `it.fails` and name the symptom. Do not assert the wrong result.
