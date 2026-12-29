import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  isBlock,
  isIdentifier,
  isImportDeclaration,
  isModuleBlock,
  isShorthandPropertyAssignment,
  isSourceFile,
  isStringLiteral,
  isVariableDeclaration,
  type Node,
} from 'typescript/ast';
import type { LoadedProgram } from './typescript';

const routersDir = path.resolve(import.meta.dirname, '..', '.cache', 'routers');

export const ROUTER_EXPORT = 'AppRouter';

function isStatementContainer(node: Node): boolean {
  return isSourceFile(node) || isBlock(node) || isModuleBlock(node);
}

function containingStatement(declaration: Node): Node {
  let node = declaration;
  while (node.parent && !isStatementContainer(node.parent)) {
    node = node.parent;
  }
  if (!node.parent) {
    throw new Error(`Cannot hoist ${declaration.getText()} into a module`);
  }
  return node;
}

function contains(outer: Node, inner: Node): boolean {
  return outer.pos <= inner.pos && inner.end <= outer.end;
}

function forEachIdentifier(node: Node, fn: (identifier: Node) => void) {
  if (isIdentifier(node)) {
    fn(node);
  }
  node.forEachChild((child) => {
    forEachIdentifier(child, fn);
  });
}

function collectStatements(program: LoadedProgram, root: Node): Node[] {
  const { checker, sourceFile } = program;
  const included = new Map<number, Node>();
  const declaredNames = new Map<string, Node>();
  const pending: Node[] = [root];

  for (let scan = pending.pop(); scan; scan = pending.pop()) {
    forEachIdentifier(scan, (identifier) => {
      const symbol =
        identifier.parent && isShorthandPropertyAssignment(identifier.parent)
          ? checker.getShorthandAssignmentValueSymbol(identifier.parent)
          : checker.getSymbolAtLocation(identifier);
      if (!symbol) {
        return;
      }
      for (const handle of symbol.declarations) {
        const declaration = handle.resolve();
        if (
          !declaration ||
          declaration.getSourceFile() !== sourceFile ||
          contains(root, declaration)
        ) {
          continue;
        }
        const statement = containingStatement(declaration);
        if (contains(statement, root)) {
          throw new Error(
            `The router uses ${symbol.name}, which an enclosing statement declares (a callback parameter?). Declare it in the test body or at the top level`,
          );
        }
        if (
          !contains(statement.parent, root) ||
          [...included.values()].some((existing) =>
            contains(existing, statement),
          )
        ) {
          continue;
        }
        const isBinding =
          declaration === statement ||
          (isVariableDeclaration(declaration) &&
            declaration.parent?.parent === statement) ||
          isImportDeclaration(statement);
        const clash = isBinding ? declaredNames.get(symbol.name) : undefined;
        if (clash && clash !== statement) {
          throw new Error(
            `Two declarations named ${symbol.name} are visible to this router; rename one`,
          );
        }
        if (isBinding) {
          declaredNames.set(symbol.name, statement);
        }
        included.set(statement.pos, statement);
        if (!isImportDeclaration(statement)) {
          pending.push(statement);
        }
      }
    });
  }
  return [...included.values()].sort((a, b) => a.pos - b.pos);
}

function statementText(statement: Node, specDir: string): string {
  const text = statement
    .getSourceFile()
    .text.slice(statement.pos, statement.end);
  if (
    !isImportDeclaration(statement) ||
    !isStringLiteral(statement.moduleSpecifier)
  ) {
    return text;
  }
  const specifier = statement.moduleSpecifier.text;
  if (!specifier.startsWith('.')) {
    return text;
  }
  // An import specifier uses `/`. On Windows `path.relative` gives `\`, which
  // the string literal reads as escapes (`..\harness\trpc` has a tab).
  const target = path
    .relative(routersDir, path.resolve(specDir, specifier))
    .split(path.sep)
    .join('/');
  const start = statement.moduleSpecifier.getStart() - statement.pos;
  const end = statement.moduleSpecifier.end - statement.pos;
  return `${text.slice(0, start)}'${target.startsWith('.') ? target : `./${target}`}'${text.slice(end)}`;
}

export async function writeRouterModule(
  program: LoadedProgram,
  router: Node,
): Promise<string> {
  const specDir = path.dirname(program.sourceFile.fileName);
  const source = [
    ...collectStatements(program, router).map((statement) =>
      statementText(statement, specDir),
    ),
    '',
    `export const ${ROUTER_EXPORT} = ${router.getText()};`,
    '',
  ].join('\n');
  const filePath = path.join(
    routersDir,
    `${createHash('sha256').update(source).digest('hex').slice(0, 16)}.ts`,
  );
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(routersDir, { recursive: true });
    const stagingPath = `${filePath}.${randomUUID()}`;
    fs.writeFileSync(stagingPath, source);
    fs.renameSync(stagingPath, filePath);
  }
  const module = (await import(pathToFileURL(filePath).href)) as Record<
    string,
    unknown
  >;
  if (!module[ROUTER_EXPORT]) {
    throw new Error(`${filePath} did not export ${ROUTER_EXPORT}`);
  }
  return filePath;
}
