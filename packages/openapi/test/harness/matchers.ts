import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isPropertySignatureDeclaration,
  isTypeLiteralNode,
  type TypeNode,
} from 'typescript/ast';
import { expect } from 'vitest';
import { createTRPCHeyApiTypeResolvers } from '../../src/heyapi';
import type { Document, OperationObject, SchemaObject } from '../../src/types';
import { generateHeyApiOutput } from './heyApiCodegen';
import {
  collectVisibleTypeDeclarations,
  checkTypeFile,
  locateCallSite,
} from './typescript';
import { validateOpenApi } from './validateOpenApi';

const cacheRoot = path.resolve(import.meta.dirname, '..', '.cache', 'heyapi');
const heyApiTypesPath = path.resolve(import.meta.dirname, 'heyApiTypes');

interface HeyApiProcedureShape {
  input: unknown;
  output: unknown;
}

declare module 'vitest' {
  interface Matchers<R extends void | Promise<void>, T = unknown> {
    toBeValidOpenApiDoc(): Promise<void>;
    toGenerateHeyApiTypes<
      TExpected extends Record<string, HeyApiProcedureShape>,
    >(): Promise<void>;
    toGenerateHeyApiNamedTypes<
      TExpected extends Record<string, unknown>,
    >(): Promise<void>;
  }
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function streamLineSchemas(doc: Document): Record<string, SchemaObject> {
  const lines: Record<string, SchemaObject> = {};
  for (const pathItem of Object.values(doc.paths ?? {})) {
    for (const operation of Object.values(pathItem ?? {})) {
      const { operationId, responses } = operation as OperationObject;
      const success = responses?.['200'];
      const line =
        success && 'content' in success
          ? success.content?.['application/jsonl']?.itemSchema
          : undefined;
      if (operationId && line) {
        lines[`${pascalCase(operationId)}Line`] = line;
      }
    }
  }
  return lines;
}

function generateHeyApiTypes(doc: Document): Promise<string> {
  return generateHeyApiOutput({
    cacheRoot,
    doc: {
      ...doc,
      components: {
        ...doc.components,
        schemas: { ...doc.components?.schemas, ...streamLineSchemas(doc) },
      },
    },
    plugins: [
      {
        name: '@hey-api/typescript',
        '~resolvers': createTRPCHeyApiTypeResolvers(),
      },
    ],
  });
}

function pascalCase(name: string): string {
  return name
    .split(/[^A-Za-z0-9]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function successMediaType(operation: OperationObject): string | undefined {
  const success = operation.responses?.['200'];
  return success && 'content' in success
    ? Object.keys(success.content ?? {})[0]
    : undefined;
}

function heyApiProcedureType(operation: OperationObject, name: string): string {
  switch (successMediaType(operation)) {
    case 'text/event-stream':
      return `HeyApiSubscription<Gen.${name}Data, Gen.${name}Responses>`;
    case 'application/jsonl':
      return `HeyApiStream<Gen.${name}Data, Gen.${name}Line>`;
    default:
      return `HeyApiProcedure<Gen.${name}Data, Gen.${name}Responses>`;
  }
}

function procedureTypes(doc: Document): string {
  const entries = Object.values(doc.paths ?? {}).flatMap((pathItem) =>
    Object.values(pathItem ?? {}).flatMap((operation) => {
      const { operationId } = operation as OperationObject;
      if (!operationId) {
        return [];
      }
      const type = heyApiProcedureType(
        operation as OperationObject,
        pascalCase(operationId),
      );
      return `${JSON.stringify(operationId)}: ${type}`;
    }),
  );
  return `{ ${entries.join('; ')} }`;
}

function namedTypes(expected: TypeNode): string {
  if (!isTypeLiteralNode(expected)) {
    throw new Error(
      'toGenerateHeyApiNamedTypes() needs an object type literal argument',
    );
  }
  const names = expected.members
    .filter(isPropertySignatureDeclaration)
    .map((member) => member.name.getText());
  return `{ ${names.map((name) => `${name}: Gen.${name}`).join('; ')} }`;
}

async function checkHeyApiTypes(opts: {
  matcher: string;
  doc: Document;
  buildActual: (expected: TypeNode) => string;
}) {
  const { program, call } = locateCallSite(opts.matcher);
  const [typeArgument] = call.typeArguments ?? [];
  if (!typeArgument) {
    throw new Error(
      `${opts.matcher}() needs the expected types as a type argument`,
    );
  }
  const expectedText = typeArgument.getText();
  const outputDir = await generateHeyApiTypes(opts.doc);
  const helperImport = path
    .relative(outputDir, heyApiTypesPath)
    .replace(/\\/g, '/');
  const source = [
    `import type { Equal, HeyApiProcedure, HeyApiStream, HeyApiSubscription } from '${helperImport}';`,
    `import type * as Gen from './types.gen';`,
    ...collectVisibleTypeDeclarations(call, typeArgument),
    `type Expected = ${expectedText};`,
    `type Actual = ${opts.buildActual(typeArgument)};`,
    `type Shown<T> = { [K in keyof T]: { [P in keyof T[K]]: T[K][P] } };`,
    `type ShownExpected = Shown<Expected>;`,
    `type ShownActual = Shown<Actual>;`,
    `export const expectedIsActual: Expected = null! as Actual;`,
    `export const actualIsExpected: Actual = null! as Expected;`,
    `export const identical: Equal<Expected, Actual> = true;`,
    '',
  ].join('\n');
  const checkPath = path.join(outputDir, `check-${hash(source)}.ts`);
  fs.writeFileSync(checkPath, source);

  const { diagnostics, printTypeAlias } = checkTypeFile(program, checkPath);
  const typesPath = path.join(outputDir, 'types.gen.ts');
  const explanation =
    diagnostics.length === 1
      ? 'They are assignable to each other but not identical: they differ in optional properties, `any`, or readonly modifiers.'
      : diagnostics
          .filter((text) => !text.startsWith("Type 'true' is not assignable"))
          .join('\n\n');
  const pass = diagnostics.length === 0;
  return {
    pass,
    message: () =>
      [
        `expected the document ${pass ? 'not ' : ''}to generate these hey-api types`,
        '',
        explanation,
        '',
        `Generated types: ${typesPath}`,
        `Type check: ${checkPath}`,
      ].join('\n'),
    expected: pass ? undefined : printTypeAlias('ShownExpected'),
    actual: pass ? undefined : printTypeAlias('ShownActual'),
  };
}

const INPUT_QUERY_PARAMETER = /^\{\s*"name": "input",\s*"in": "query",/;

const ACCEPTED_PROBLEMS = [
  {
    code: 7070100,
    at: INPUT_QUERY_PARAMETER,
    reason:
      'The query input parameter keeps `style: deepObject` next to `content`, because hey-api needs it to serialise the query (see the FIXME in src/generate.ts).',
  },
];

function isAcceptedProblem(
  problem: { code?: string | number | undefined; line: number },
  lines: string[],
): boolean {
  const following = lines
    .slice(problem.line - 1, problem.line + 2)
    .map((line) => line.trim())
    .join(' ');
  return ACCEPTED_PROBLEMS.some(
    (accepted) => accepted.code === problem.code && accepted.at.test(following),
  );
}

expect.extend({
  async toBeValidOpenApiDoc(received: Document) {
    const json = JSON.stringify(received, null, 2);
    const lines = json.split('\n');
    const problems = (await validateOpenApi(json)).filter(
      (problem) => !isAcceptedProblem(problem, lines),
    );
    return {
      pass: problems.length === 0,
      message: () =>
        problems.length === 0
          ? 'expected the document not to be a valid OpenAPI document'
          : [
              'expected a valid OpenAPI document:',
              ...problems.map(
                (problem) =>
                  `  ${problem.message} (line ${problem.line}: ${lines[problem.line - 1]?.trim()})`,
              ),
            ].join('\n'),
    };
  },

  toGenerateHeyApiTypes(received: Document) {
    return checkHeyApiTypes({
      matcher: 'toGenerateHeyApiTypes',
      doc: received,
      buildActual: () => procedureTypes(received),
    });
  },

  toGenerateHeyApiNamedTypes(received: Document) {
    return checkHeyApiTypes({
      matcher: 'toGenerateHeyApiNamedTypes',
      doc: received,
      buildActual: namedTypes,
    });
  },
});
