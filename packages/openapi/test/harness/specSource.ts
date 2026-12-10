import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isCallExpression,
  isIdentifier,
  isInterfaceDeclaration,
  isNoSubstitutionTemplateLiteral,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isPropertyAccessExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  type CallExpression,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import { serverFS } from 'typescript/fs';
import {
  API,
  SymbolFlags,
  TypeFlags,
  type Checker,
  type Program,
  type RawCompilerOptions,
  type Symbol as TsSymbol,
  type Type,
} from 'typescript/sync';
import { expect } from 'vitest';

const packageDir = path.resolve(import.meta.dirname, '..', '..');

const toolingModules = new Set(
  [
    'test/harness/assertWithHeyApi.ts',
    'test/harness/heyApiClient.ts',
    'src/generate.ts',
    'src/heyapi/index.ts',
  ].map((file) => path.join(packageDir, file)),
);

const EXPORTED_VALUE = /^export (?:async )?(?:function|const|class) (\w+)/gm;
const EXPORTED_TYPE = /^export (?:interface|type) (\w+)/gm;

function stubModule(fileName: string): string {
  const source = fs.readFileSync(fileName, 'utf8');
  return [
    ...[...source.matchAll(EXPORTED_VALUE)].map(
      ([, name]) => `export declare const ${name}: any;`,
    ),
    ...[...source.matchAll(EXPORTED_TYPE)].map(
      ([, name]) => `export type ${name} = any;`,
    ),
  ].join('\n');
}

function createAnalysisApi(): API {
  return new API({
    cwd: packageDir,
    fs: {
      directoryExists: serverFS.useOS,
      fileExists: serverFS.useOS,
      getAccessibleEntries: serverFS.useOS,
      readFile: (fileName) =>
        toolingModules.has(path.normalize(fileName))
          ? stubModule(fileName)
          : serverFS.useOS,
      realpath: serverFS.useOS,
      stat: serverFS.useOS,
      writeFile: serverFS.useOS,
      removeFile: serverFS.useOS,
    },
  });
}

interface SpecProgram {
  api: API;
  compilerOptions: RawCompilerOptions;
  program: Program;
  checker: Checker;
  sourceFile: SourceFile;
}

const programs = new Map<string, SpecProgram>();

export function loadSpecProgram(specPath: string): SpecProgram {
  const cached = programs.get(specPath);
  if (cached) {
    return cached;
  }

  const api = createAnalysisApi();
  const compilerOptions: RawCompilerOptions = {
    ...api.parseConfigFile(path.join(packageDir, 'tsconfig.json')).options,
    noEmit: true,
  };
  const program = api.createProgram([specPath], compilerOptions);
  const sourceFile = program.getSourceFile(specPath);
  if (!sourceFile) {
    throw new Error(`Could not load ${specPath}`);
  }
  const loaded: SpecProgram = {
    api,
    compilerOptions,
    program,
    checker: program.getProject().checker,
    sourceFile,
  };
  programs.set(specPath, loaded);
  return loaded;
}

export function checkTypeScriptFile(
  specPath: string,
  filePath: string,
): string[] {
  const { api, compilerOptions } = loadSpecProgram(specPath);
  const program = api.createProgram([filePath], compilerOptions);
  return program
    .getSemanticDiagnostics(filePath)
    .map((diagnostic) => formatDiagnostic(diagnostic));
}

interface DiagnosticChain {
  text: string;
  messageChain?: DiagnosticChain[] | undefined;
}

function formatDiagnostic(diagnostic: DiagnosticChain, depth = 0): string {
  return [
    '  '.repeat(depth) + diagnostic.text,
    ...(diagnostic.messageChain ?? []).map((child) =>
      formatDiagnostic(child, depth + 1),
    ),
  ].join('\n');
}

function visit(node: Node, fn: (node: Node) => void): void {
  fn(node);
  node.forEachChild((child) => {
    visit(child, fn);
  });
}

function calleeName(call: CallExpression): string | null {
  const callee = call.expression;
  if (isIdentifier(callee)) {
    return callee.text;
  }
  if (isPropertyAccessExpression(callee) && isIdentifier(callee.expression)) {
    return callee.expression.text;
  }
  return null;
}

function blockName(call: CallExpression): string | null {
  const [first] = call.arguments;
  return first &&
    (isStringLiteral(first) || isNoSubstitutionTemplateLiteral(first))
    ? first.text
    : null;
}

const TEST_CALLEES = new Set(['it', 'test']);
const SUITE_CALLEES = new Set(['describe']);

function suiteChain(call: CallExpression): string[] {
  const chain: string[] = [];
  for (let node = call.parent; node; node = node.parent) {
    if (isCallExpression(node)) {
      const name = calleeName(node);
      const title = blockName(node);
      if (name && SUITE_CALLEES.has(name) && title !== null) {
        chain.unshift(title);
      }
    }
  }
  return chain;
}

function isTestCall(node: Node): node is CallExpression {
  if (!isCallExpression(node)) {
    return false;
  }
  const name = calleeName(node);
  return !!name && TEST_CALLEES.has(name) && blockName(node) !== null;
}

export interface CurrentTest {
  specPath: string;
  program: SpecProgram;
  testCall: CallExpression;
}

export function locateCurrentTest(): CurrentTest {
  const { testPath, currentTestName } = expect.getState();
  if (!testPath || !currentTestName) {
    throw new Error('The harness only works inside a running test');
  }
  const specPath = path.resolve(testPath);
  const program = loadSpecProgram(specPath);

  const matches: CallExpression[] = [];
  visit(program.sourceFile, (node) => {
    if (
      isTestCall(node) &&
      [...suiteChain(node), blockName(node)].join(' > ') === currentTestName
    ) {
      matches.push(node);
    }
  });

  const [testCall] = matches;
  if (!testCall || matches.length > 1) {
    throw new Error(
      `Expected exactly one test named "${currentTestName}" in ${specPath}, found ${matches.length}. ` +
        'Test names must be unique string literals.',
    );
  }
  return { specPath, program, testCall };
}

export function findCallsIn(node: Node, callee: string): CallExpression[] {
  const calls: CallExpression[] = [];
  visit(node, (child) => {
    if (isCallExpression(child) && calleeName(child) === callee) {
      calls.push(child);
    }
  });
  return calls;
}

export function findSingleCallIn(node: Node, callee: string): CallExpression {
  const calls = findCallsIn(node, callee);
  const [call] = calls;
  if (!call || calls.length > 1) {
    throw new Error(
      `Expected exactly one ${callee}() call in the current test, found ${calls.length}`,
    );
  }
  return call;
}

function getArgumentProperty(call: CallExpression, name: string) {
  const [argument] = call.arguments;
  if (!argument || !isObjectLiteralExpression(argument)) {
    throw new Error(`${calleeName(call)}() takes an object literal`);
  }
  for (const property of argument.properties) {
    if (
      (isPropertyAssignment(property) ||
        isShorthandPropertyAssignment(property)) &&
      isIdentifier(property.name) &&
      property.name.text === name
    ) {
      return property;
    }
  }
  throw new Error(`${calleeName(call)}() is missing the "${name}" property`);
}

export function resolveArgumentSymbol(
  test: CurrentTest,
  callee: string,
  propertyName: string,
): TsSymbol {
  const { checker } = test.program;
  const call = findSingleCallIn(test.testCall, callee);
  const property = getArgumentProperty(call, propertyName);
  const symbol = isShorthandPropertyAssignment(property)
    ? checker.resolveName(propertyName, SymbolFlags.Value, property)
    : checker.getSymbolAtLocation(property.name);
  if (!symbol) {
    throw new Error(`Could not resolve "${propertyName}" in ${callee}()`);
  }
  return symbol;
}

export function getErrorShapeType(
  checker: Checker,
  type: Type,
  keys: string[],
): Type | null {
  const errorShape = getPropertyPath(checker, type, keys);
  return errorShape && (errorShape.flags & TypeFlags.Any) === 0
    ? errorShape
    : null;
}

export function getPropertyPath(
  checker: Checker,
  type: Type,
  keys: string[],
): Type | null {
  let current = type;
  for (const key of keys) {
    const property = current.getProperty(key);
    if (!property) {
      return null;
    }
    current = checker.getTypeOfSymbol(property);
  }
  return current;
}

const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

export function collectLocalTypeDeclarations(
  test: CurrentTest,
  typeText: string,
): string[] {
  const declarations = new Map<string, string>();
  const collect = (node: Node): void => {
    if (isTestCall(node) && node !== test.testCall) {
      return;
    }
    if (isTypeAliasDeclaration(node) || isInterfaceDeclaration(node)) {
      const name = node.name.text;
      if (declarations.has(name)) {
        throw new Error(
          `The type "${name}" is declared twice where the current test can see it. Rename one so the expected codegen type is unambiguous.`,
        );
      }
      declarations.set(name, node.getText());
    }
    node.forEachChild((child) => {
      collect(child);
    });
  };
  collect(test.program.sourceFile);

  const included: string[] = [];
  const seen = new Set<string>();
  const pending = [typeText];
  for (let text = pending.pop(); text !== undefined; text = pending.pop()) {
    for (const [name] of text.matchAll(IDENTIFIER)) {
      const declaration = declarations.get(name);
      if (declaration && !seen.has(name)) {
        seen.add(name);
        included.push(declaration);
        pending.push(declaration);
      }
    }
  }
  return included;
}

export function writeFileEnsuringDir(filePath: string, content: string) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}
