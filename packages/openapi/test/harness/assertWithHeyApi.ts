import * as fs from 'node:fs';
import * as path from 'node:path';
import { createClient } from '@hey-api/openapi-ts';
import type { AnyTRPCProcedure, AnyTRPCRouter } from '@trpc/server';
import type { Type } from 'typescript/sync';
import { expect } from 'vitest';
import {
  generateOpenAPIDocumentFromType,
  type GenerateOptions,
} from '../../src/generate';
import { createTRPCHeyApiTypeResolvers } from '../../src/heyapi';
import type {
  Document,
  OperationObject,
  ReferenceObject,
  SchemaObject,
} from '../../src/types';
import {
  checkTypeScriptFile,
  collectLocalTypeDeclarations,
  findSingleCallIn,
  getErrorShapeType,
  getPropertyPath,
  locateCurrentTest,
  resolveArgumentSymbol,
  writeFileEnsuringDir,
  type CurrentTest,
} from './specSource';
import { t } from './trpc';
import { validateOpenApi } from './validateOpenApi';

const cacheRoot = path.resolve(import.meta.dirname, '..', '.cache', 'heyapi');
const heyApiTypesPath = path.resolve(import.meta.dirname, 'heyApiTypes');

export interface ExpectedOpenApi {
  input?: SchemaObject;
  inputOptional?: true;
  output?: SchemaObject;
  outputOptional?: true;
  components?: Record<string, SchemaObject>;
  description?: string;
}

export function makeOpenApi(expected: ExpectedOpenApi): ExpectedOpenApi {
  return expected;
}

declare const codegenType: unique symbol;

export interface ExpectedCodegenType<TShape> {
  readonly [codegenType]: TShape;
}

export function makeCodegenType<
  TShape extends { input: unknown; output: unknown },
>(): ExpectedCodegenType<TShape> {
  return {} as ExpectedCodegenType<TShape>;
}

export interface AssertWithHeyApiOptions {
  procedure: AnyTRPCProcedure;
  openapi: ExpectedOpenApi;
  expectedCodegenType?: ExpectedCodegenType<{
    input: unknown;
    output: unknown;
  }>;
}

function isRef(value: unknown): value is ReferenceObject {
  return typeof value === 'object' && value !== null && '$ref' in value;
}

function collectRefs(value: unknown, refs: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectRefs(item, refs);
    }
    return;
  }
  if (typeof value !== 'object' || value === null) {
    return;
  }
  if (isRef(value)) {
    refs.add(value.$ref.replace('#/components/schemas/', ''));
  }
  for (const item of Object.values(value)) {
    collectRefs(item, refs);
  }
}

function reachableComponents(
  doc: Document,
  roots: unknown[],
): Record<string, SchemaObject> | undefined {
  const schemas = doc.components?.schemas ?? {};
  const names = new Set<string>();
  collectRefs(roots, names);
  for (const name of names) {
    collectRefs(schemas[name], names);
  }
  if (names.size === 0) {
    return undefined;
  }
  return Object.fromEntries(
    [...names].sort().map((name) => [name, schemas[name]!]),
  );
}

function assertOperationTransport(
  doc: Document,
  name: string,
  procedureType: AnyTRPCProcedure['_def']['type'],
) {
  const pathItem = doc.paths?.[`/${name}`];
  const method = procedureType === 'query' ? 'get' : 'post';
  expect(Object.keys(pathItem ?? {})).toEqual([method]);

  const operation = getOperation(doc, name);
  expect(operation.responses?.['default']).toEqual({
    $ref: '#/components/responses/Error',
  });
  if (method === 'post') {
    expect(operation.parameters).toBeUndefined();
    return;
  }
  expect(operation.requestBody).toBeUndefined();
  for (const parameter of operation.parameters ?? []) {
    expect(parameter).toMatchObject({
      name: 'input',
      in: 'query',
      style: 'deepObject',
    });
  }
}

function getOperation(doc: Document, name: string): OperationObject {
  const pathItem = doc.paths?.[`/${name}`];
  const operation = pathItem?.get ?? pathItem?.post;
  if (!operation) {
    throw new Error(`The document has no operation for "${name}"`);
  }
  return operation;
}

function extractOpenApi(doc: Document, name: string): ExpectedOpenApi {
  const operation = getOperation(doc, name);
  const actual: ExpectedOpenApi = {};

  const [parameter] = operation.parameters ?? [];
  const inputCarrier =
    operation.requestBody ??
    (parameter && !isRef(parameter) ? parameter : undefined);
  if (inputCarrier && !isRef(inputCarrier)) {
    actual.input = inputCarrier.content?.['application/json']?.schema;
    if (!inputCarrier.required) {
      actual.inputOptional = true;
    }
  }

  const success = operation.responses?.['200'];
  const envelope =
    success && !isRef(success)
      ? (success.content?.['application/json']?.schema as SchemaObject)
      : undefined;
  const result = envelope?.properties?.['result'];
  const data = result?.properties?.['data'];
  if (data) {
    actual.output = data;
    if (!result?.required?.includes('data')) {
      actual.outputOptional = true;
    }
  }

  const components = reachableComponents(doc, [actual.input, actual.output]);
  if (components) {
    actual.components = components;
  }
  if (operation.description) {
    actual.description = operation.description;
  }
  return actual;
}

function pascalCase(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function heyApiProcedureType(path: string): string {
  const operation = pascalCase(path);
  return `HeyApiProcedure<Gen.${operation}Data, Gen.${operation}Responses>`;
}

function propertyNames(type: Type): string[] {
  return type.getProperties().map((property) => property.name);
}

function buildActualRouterType(test: CurrentTest, expected: Type): string {
  const { checker } = test.program;
  const members: string[] = [];
  const procedures = getPropertyPath(checker, expected, ['procedures']);
  if (procedures) {
    const entries = propertyNames(procedures).map(
      (path) => `${JSON.stringify(path)}: ${heyApiProcedureType(path)}`,
    );
    members.push(`procedures: { ${entries.join('; ')} }`);
  }
  const types = getPropertyPath(checker, expected, ['types']);
  if (types) {
    const entries = propertyNames(types).map((name) => `${name}: Gen.${name}`);
    members.push(`types: { ${entries.join('; ')} }`);
  }
  return `{ ${members.join('; ')} }`;
}

function getCacheDir(test: CurrentTest): string {
  const outputDir = path.join(
    cacheRoot,
    path.basename(test.specPath, '.spec.ts'),
    slugify(expect.getState().currentTestName ?? 'test'),
  );
  fs.rmSync(outputDir, { recursive: true, force: true });
  return outputDir;
}

async function assertHeyApiTypes(opts: {
  test: CurrentTest;
  doc: Document;
  makeCallee: string;
  buildActual: (expected: Type) => string;
}) {
  const { test, doc, makeCallee, buildActual } = opts;
  const outputDir = getCacheDir(test);
  writeFileEnsuringDir(
    path.join(outputDir, 'openapi.json'),
    JSON.stringify(doc, null, 2) + '\n',
  );

  await createClient({
    input: doc as unknown as Record<string, unknown>,
    output: outputDir,
    plugins: [
      {
        name: '@hey-api/typescript',
        '~resolvers': createTRPCHeyApiTypeResolvers(),
      },
    ],
    logs: { level: 'silent' },
  });

  const call = findSingleCallIn(test.testCall, makeCallee);
  const [typeArgument] = call.typeArguments ?? [];
  if (!typeArgument) {
    throw new Error(`${makeCallee}() needs a type argument`);
  }
  const expectedText = typeArgument.getText();
  const actualText = buildActual(
    test.program.checker.getTypeAtLocation(typeArgument),
  );
  const checkPath = path.join(outputDir, 'check.ts');
  const helperImport = path
    .relative(outputDir, heyApiTypesPath)
    .replace(/\\/g, '/');
  writeFileEnsuringDir(
    checkPath,
    [
      `import type { Equal, HeyApiProcedure } from '${helperImport}';`,
      `import type * as Gen from './types.gen';`,
      ...collectLocalTypeDeclarations(test, expectedText),
      `type Expected = ${expectedText};`,
      `type Actual = ${actualText};`,
      `export const expectedIsActual: Expected = null! as Actual;`,
      `export const actualIsExpected: Actual = null! as Expected;`,
      `export const identical: Equal<Expected, Actual> = true;`,
      '',
    ].join('\n'),
  );

  const diagnostics = checkTypeScriptFile(test.specPath, checkPath);
  if (diagnostics.length > 0) {
    const generated = fs
      .readFileSync(path.join(outputDir, 'types.gen.ts'), 'utf8')
      .split(/\n(?=export type )/)
      .filter((block) =>
        /^export type (?!ClientOptions\b|DefaultError|\w+Errors?\b)/.test(
          block,
        ),
      )
      .join('\n');
    throw new Error(
      [
        'The hey-api types do not match the expected codegen type.',
        ...(diagnostics.length === 1
          ? [
              'Expected and Actual are assignable to each other but not identical: they differ in optional properties, `any`, or readonly modifiers.',
            ]
          : diagnostics),
        `Expected: ${expectedText}`,
        `Generated (${path.join(outputDir, 'types.gen.ts')}):`,
        generated,
      ].join('\n\n'),
    );
  }
}

export async function assertWithHeyApi(opts: AssertWithHeyApiOptions) {
  const test = locateCurrentTest();
  const symbol = resolveArgumentSymbol(test, 'assertWithHeyApi', 'procedure');
  const { checker } = test.program;
  const name = symbol.name;
  const type = checker.getTypeOfSymbol(symbol);

  const doc = generateOpenAPIDocumentFromType({
    checker,
    type,
    symbol,
    errorShapeType: getErrorShapeType(checker, type, [
      '_def',
      '$types',
      'errorShape',
    ]),
    router: t.router({ [name]: opts.procedure }),
  });

  assertOperationTransport(doc, name, opts.procedure._def.type);
  expect(extractOpenApi(doc, name)).toEqual(opts.openapi);

  const problems = await validateOpenApi(JSON.stringify(doc, null, 2));
  expect(problems).toEqual([]);

  if (opts.expectedCodegenType) {
    await assertHeyApiTypes({
      test,
      doc,
      makeCallee: 'makeCodegenType',
      buildActual: () => heyApiProcedureType(name),
    });
  }
}

export interface ExpectedRouterCodegenShape {
  procedures?: Record<string, { input: unknown; output: unknown }>;
  types?: Record<string, unknown>;
}

export function makeRouterCodegenType<
  TShape extends ExpectedRouterCodegenShape,
>(): ExpectedCodegenType<TShape> {
  return {} as ExpectedCodegenType<TShape>;
}

export async function assertRouterWithHeyApi(opts: {
  router: AnyTRPCRouter;
  options?: GenerateOptions;
  expectedCodegenType?: ExpectedCodegenType<ExpectedRouterCodegenShape>;
}): Promise<Document> {
  const test = locateCurrentTest();
  const symbol = resolveArgumentSymbol(
    test,
    'assertRouterWithHeyApi',
    'router',
  );
  const { checker } = test.program;
  const type = checker.getTypeOfSymbol(symbol);

  const doc = generateOpenAPIDocumentFromType({
    checker,
    type,
    errorShapeType: getErrorShapeType(checker, type, [
      '_def',
      '_config',
      '$types',
      'errorShape',
    ]),
    router: opts.router,
    options: opts.options,
  });

  const problems = await validateOpenApi(JSON.stringify(doc, null, 2));
  expect(problems).toEqual([]);

  if (opts.expectedCodegenType) {
    await assertHeyApiTypes({
      test,
      doc,
      makeCallee: 'makeRouterCodegenType',
      buildActual: (expected) => buildActualRouterType(test, expected),
    });
  }
  return doc;
}
