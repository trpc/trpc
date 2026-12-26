# @trpc/openapi tests

## Layout

- `test/correctness/<concept>.spec.ts`: one test per case. Each test builds a router, snapshots the OpenAPI document it produces, and checks the hey-api types generated from it. Name the file after the TypeScript concept (`unions`, `tuples`, `recursive`). Use `errors`, `document`, `descriptions` and `naming` for cases that are not about one type.
- `test/transformers/<transformer>.spec.ts`: round trips through a generated hey-api client for each data transformer, plus `clientConfig.spec.ts` for the client config helpers.
- `test/harness/`: the helpers, matchers and snapshot serializer, with their own self-tests in `harness.spec.ts`. `test/fixtures/`: router files for tests that call `generateOpenAPIDocument` or the CLI on a path.

Nothing generated is committed. The harness writes router modules and hey-api output to `test/.cache/` (gitignored). Each file is keyed by a hash of its content, the hey-api version and `src/heyapi`. A failing type check prints the paths of `types.gen.ts` and the check file it wrote. `openapi.json` is in the same directory.

## A correctness test

```ts
it('infers a number output', async () => {
  const doc = await generateOpenApiDoc(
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

- `generateOpenApiDoc(router, options?)` goes through the public API, the same way a user does. It finds its call site in the spec and writes the router expression, together with every import and declaration that the expression references, to a real module in `test/.cache/routers/`. It then calls `generateOpenAPIDocument` on that file, which type-checks the file and also imports it at runtime. Pass the router inline (`t.router({ ... })`) or as a variable declared in an enclosing scope. Declare procedures as properties of the router literal, because input-type recovery and JSDoc descriptions read those declarations. The router cannot depend on callback parameters such as `it.each` rows.
- Write `toMatchInlineSnapshot()` empty and run `vitest -u` to fill it, then read the result. The serializer prints each operation as `"METHOD /path"` and folds the standard parts into `input`, `input?`, `output`, `output?` and `events`. `events` stands for a subscription's `text/event-stream` response in its standard form: an `itemSchema` with one value event and one control event. It is the `contentSchema` of the value event's `data`, or `{}` when there is none. `lines` stands for a streamed query or mutation in its standard form: the `batch=1` and `trpc-accept` parameters, the input under `"0"`, and the `application/jsonl` response with its `itemSchema`. It lists the schemas of the values a line can carry, without the `result`, `data` and `error` envelopes. It leaves out the default `openapi`, `info`, `jsonSchemaDialect`, derived `operationId` and `tags`, and the shared error response. Anything non-standard prints in full.
- `toGenerateHeyApiTypes<{ ... }>()` takes every procedure of the router, keyed by its path (`'user.get'`). Each one has the shape `{ input; output }`. For a query or a mutation, `output` is `result.data`. For a subscription, `output` is the type of one event's `data`. For a streamed query or mutation, `input` is the input under `"0"` and `output` is the union of the values a line can carry (`0` is the placeholder for a promise or an async iterable). hey-api types an `application/jsonl` response as `unknown`, so the matcher reads `output` from the `itemSchema`, which it hands to hey-api as a component. Use `void` when there is no input or no `result.data`, and `X | undefined` when it is optional. The match must be exact, so an extra `any` or a missing optional property fails and shows a diff.
- `toGenerateHeyApiNamedTypes<{ Name: ... }>()` checks the named types you list (`Gen.Name`) and ignores the rest.
- `patches/@hey-api__shared@*.patch` at the repo root teaches the pinned hey-api to read `itemSchema` on `text/event-stream` responses. It puts the code from the `feat/sse-item-schema` branch for hey-api/hey-api#2921 into the snapshot's 3.1 parser, which is the parser the snapshot uses for 3.2 documents. On that branch the code is in a 3.2 parser. Remove it, and the caution in `www/v11/docs/openapi.md`, once the catalog is on a hey-api release that has the change.
- Expected types can use globals, types declared at the top level of the spec file and types declared in an enclosing scope of the call. The innermost scope wins. Imported types cannot be used.
- `generateOpenApiDoc` and the matchers that check types or validity are async, so `await` them.

## Harness rules

- `toBeValidOpenApiDoc` runs the apidom OpenAPI 3.2 linter. One known deviation is accepted in `test/harness/matchers.ts` (`ACCEPTED_PROBLEMS`), with a reason. Add one there only with a reason, and match it to the exact line.
- `createHeyApiClient({ router, ... })` in transformer specs finds its router the same way. Pass `router` in an object literal.
- Mark a known, unfixed bug with `it.fails` and name the symptom. Do not assert the wrong result.
