import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isBlock,
  isCallExpression,
  isIdentifier,
  isInterfaceDeclaration,
  isModuleBlock,
  isPropertyAccessExpression,
  isQualifiedName,
  isTypeQueryNode,
  isTypeReferenceNode,
  isExpressionWithTypeArguments,
  isSourceFile,
  isTypeAliasDeclaration,
  type CallExpression,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import { serverFS } from 'typescript/fs';
import {
  API,
  TypeFlags,
  TypeFormatFlags,
  type Checker,
  type Program,
  type RawCompilerOptions,
  type Type,
} from 'typescript/sync';
import { expect } from 'vitest';

const packageDir = path.resolve(import.meta.dirname, '..', '..');

const harnessDir = path.join(packageDir, 'test', 'harness');
const analyzedHarnessModules = new Set(
  ['trpc.ts', 'heyApiTypes.ts'].map((file) => path.join(harnessDir, file)),
);
const stubbedSourceModules = new Set(
  ['src/generate.ts', 'src/heyapi/index.ts'].map((file) =>
    path.join(packageDir, file),
  ),
);

function isToolingModule(fileName: string): boolean {
  const normalized = path.normalize(fileName);
  if (stubbedSourceModules.has(normalized)) {
    return true;
  }
  return (
    normalized.startsWith(harnessDir + path.sep) &&
    normalized.endsWith('.ts') &&
    !normalized.endsWith('.spec.ts') &&
    !analyzedHarnessModules.has(normalized)
  );
}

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
        isToolingModule(fileName) ? stubModule(fileName) : serverFS.useOS,
      realpath: serverFS.useOS,
      stat: serverFS.useOS,
      writeFile: serverFS.useOS,
      removeFile: serverFS.useOS,
    },
  });
}

export interface LoadedProgram {
  api: API;
  compilerOptions: RawCompilerOptions;
  checker: Checker;
  sourceFile: SourceFile;
}

const programs = new Map<string, LoadedProgram>();

export function loadProgram(filePath: string): LoadedProgram {
  const cached = programs.get(filePath);
  if (cached) {
    return cached;
  }

  const api = createAnalysisApi();
  const compilerOptions: RawCompilerOptions = {
    ...api.parseConfigFile(path.join(packageDir, 'tsconfig.json')).options,
    noEmit: true,
  };
  const program: Program = api.createProgram([filePath], compilerOptions);
  const sourceFile = program.getSourceFile(filePath);
  if (!sourceFile) {
    throw new Error(`Could not load ${filePath}`);
  }
  const loaded: LoadedProgram = {
    api,
    compilerOptions,
    checker: program.getProject().checker,
    sourceFile,
  };
  programs.set(filePath, loaded);
  return loaded;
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

export interface TypeCheckResult {
  diagnostics: string[];
  printTypeAlias: (name: string) => string;
}

export function checkTypeFile(
  owner: LoadedProgram,
  filePath: string,
): TypeCheckResult {
  const program = owner.api.createProgram([filePath], owner.compilerOptions);
  const { checker } = program.getProject();
  const sourceFile = program.getSourceFile(filePath);
  return {
    diagnostics: program
      .getSemanticDiagnostics(filePath)
      .map((diagnostic) => formatDiagnostic(diagnostic)),
    printTypeAlias(name) {
      const declaration = sourceFile?.statements.find(
        (statement) =>
          isTypeAliasDeclaration(statement) && statement.name.text === name,
      );
      if (!declaration) {
        return name;
      }
      return checker.typeToString(
        checker.getTypeAtLocation(declaration),
        undefined,
        TypeFormatFlags.NoTruncation |
          TypeFormatFlags.MultilineObjectLiterals |
          TypeFormatFlags.InTypeAlias,
      );
    },
  };
}

function visit(node: Node, fn: (node: Node) => void): void {
  fn(node);
  node.forEachChild((child) => {
    visit(child, fn);
  });
}

function calleeNameNode(call: CallExpression): Node | null {
  const callee = call.expression;
  if (isIdentifier(callee)) {
    return callee;
  }
  if (isPropertyAccessExpression(callee)) {
    return callee.name;
  }
  return null;
}

const FRAME = /\(?((?:file:\/\/)?\/[^():]+):(\d+):(\d+)\)?$/;

function findTestFileFrame(testPath: string) {
  const frames = new Error().stack?.split('\n') ?? [];
  for (const frame of frames) {
    const match = FRAME.exec(frame.trim());
    if (!match) {
      continue;
    }
    const [, file, line, column] = match;
    if (path.resolve(file!.replace(/^file:\/\//, '')) === testPath) {
      return { line: Number(line), column: Number(column) };
    }
  }
  return null;
}

function offsetOf(text: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    offset = text.indexOf('\n', offset) + 1;
  }
  return offset + column - 1;
}

export interface CallSite {
  program: LoadedProgram;
  call: CallExpression;
}

export function locateCallSite(callee: string): CallSite {
  const { testPath } = expect.getState();
  if (!testPath) {
    throw new Error(`${callee}() only works inside a running test`);
  }
  const specPath = path.resolve(testPath);
  const frame = findTestFileFrame(specPath);
  if (!frame) {
    throw new Error(`${callee}() must be called from ${specPath}`);
  }

  const program = loadProgram(specPath);
  const offset = offsetOf(program.sourceFile.text, frame.line, frame.column);
  let found: CallExpression | null = null;
  visit(program.sourceFile, (node) => {
    if (!isCallExpression(node)) {
      return;
    }
    const nameNode = calleeNameNode(node);
    if (
      nameNode?.getText() === callee &&
      nameNode.getStart() <= offset &&
      offset <= nameNode.end
    ) {
      found = node;
    }
  });
  if (!found) {
    throw new Error(
      `Could not find the ${callee}() call at ${specPath}:${frame.line}:${frame.column}`,
    );
  }
  return { program, call: found };
}

function scopeDeclarations(node: Node): Map<string, Node> {
  const declarations = new Map<string, Node>();
  for (let scope: Node | undefined = node; scope; scope = scope.parent) {
    if (!isBlock(scope) && !isSourceFile(scope) && !isModuleBlock(scope)) {
      continue;
    }
    for (const statement of scope.statements) {
      if (
        (isTypeAliasDeclaration(statement) ||
          isInterfaceDeclaration(statement)) &&
        !declarations.has(statement.name.text)
      ) {
        declarations.set(statement.name.text, statement);
      }
    }
  }
  return declarations;
}

function leftmostIdentifier(name: Node): string | null {
  let current = name;
  while (isQualifiedName(current)) {
    current = current.left;
  }
  return isIdentifier(current) ? current.text : null;
}

function referencedTypeNames(node: Node): string[] {
  const names: string[] = [];
  visit(node, (child) => {
    const reference = isTypeReferenceNode(child)
      ? child.typeName
      : isTypeQueryNode(child)
        ? child.exprName
        : isExpressionWithTypeArguments(child)
          ? child.expression
          : null;
    const name = reference ? leftmostIdentifier(reference) : null;
    if (name) {
      names.push(name);
    }
  });
  return names;
}

export function collectVisibleTypeDeclarations(
  scope: Node,
  type: Node,
): string[] {
  const declarations = scopeDeclarations(scope);
  const included: Node[] = [];
  const pending = [type];
  for (let node = pending.pop(); node; node = pending.pop()) {
    for (const name of referencedTypeNames(node)) {
      const declaration = declarations.get(name);
      if (declaration && !included.includes(declaration)) {
        included.push(declaration);
        pending.push(declaration);
      }
    }
  }
  return included.map((declaration) => declaration.getText());
}
