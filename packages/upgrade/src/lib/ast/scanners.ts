import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as p from '@clack/prompts';
import {
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isImportDeclaration,
  isImportSpecifier,
  isInterfaceDeclaration,
  isNamedImports,
  isPropertyAccessExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  isTypeReferenceNode,
  isVariableDeclaration,
  isVariableStatement,
  type CallExpression,
  type Node,
  type SourceFile,
} from 'typescript/ast';
import { API, type Program } from 'typescript/sync';

function findConfigFile(startDir: string): string | null {
  let dir = startDir;
  for (;;) {
    const candidate = join(dir, 'tsconfig.json');
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

const DECLARATION_FILE = /\.d\.[cm]?ts$/;

/**
 * Reads the project around `cwd`, then stops the TypeScript compiler process
 * it started.
 */
export function scanProject(cwd: string) {
  const configFile = findConfigFile(cwd);
  if (!configFile) {
    p.log.error('No tsconfig found');
    process.exit(1);
  }

  if (process.env['VERBOSE']) {
    p.log.info(`Using tsconfig: ${configFile}`);
  }

  using api = new API({ cwd });
  const parsedConfig = api.parseConfigFile(configFile);
  const program = api.createProgram(
    parsedConfig.fileNames,
    parsedConfig.options,
  );

  const fileNames = program.getSourceFileNames();
  const sourceFiles = fileNames
    .filter((fileName) => !DECLARATION_FILE.test(fileName))
    .map((fileName) => program.getSourceFile(fileName))
    .filter(
      (sourceFile): sourceFile is SourceFile =>
        !!sourceFile && !sourceFile.isDeclarationFile,
    );

  return {
    fileNames,
    references: findTRPCImportReferences(program, sourceFiles),
    routerType: findRouterType(program, sourceFiles),
    infiniteQueryUse: findInfiniteQueryUse(sourceFiles),
  };
}

/**
 * The procedures, such as `post.list`, that the project uses as an infinite
 * query, and whether it uses them as a plain query too. `utils.a.invalidate(input)`
 * matched both kinds, and a file can't tell which ones the other files use.
 */
export type InfiniteQueryUse = Record<string, 'both' | 'infinite'>;

const INFINITE_METHODS = new Set([
  'useInfiniteQuery',
  'useSuspenseInfiniteQuery',
  'usePrefetchInfiniteQuery',
  'fetchInfinite',
  'prefetchInfinite',
  'getInfiniteData',
  'setInfiniteData',
]);
const PLAIN_METHODS = new Set([
  'useQuery',
  'useSuspenseQuery',
  'usePrefetchQuery',
  'fetch',
  'prefetch',
  'ensureData',
  'getData',
  'setData',
  'queryOptions',
]);

function findInfiniteQueryUse(sourceFiles: SourceFile[]): InfiniteQueryUse {
  const infinite = new Set<string>();
  const plain = new Set<string>();

  const visit = (node: Node, inUseQueries: boolean) => {
    let isUseQueries = inUseQueries;
    if (isCallExpression(node)) {
      const names = accessedNames(node.expression);
      const path = names.slice(0, -1).join('.');
      const method = names.at(-1) ?? '';
      if (INFINITE_METHODS.has(method)) {
        infinite.add(path);
      } else if (PLAIN_METHODS.has(method)) {
        plain.add(path);
      }
      if (inUseQueries) {
        // `trpc.useQueries((t) => [t.post.list(input)])`, and a procedure can
        // have the name of a method
        plain.add(names.join('.'));
      }
      const [procedure, , type] = node.arguments;
      if (
        isIdentifier(node.expression) &&
        node.expression.text === 'getQueryKey' &&
        procedure &&
        type &&
        isStringLiteral(type) &&
        type.text === 'query'
      ) {
        // `useQuery({ queryKey: getQueryKey(trpc.post.list, input, 'query') })`
        plain.add(accessedNames(procedure).join('.'));
      }
      isUseQueries ||=
        method === 'useQueries' || method === 'useSuspenseQueries';
    }
    node.forEachChild((child) => {
      visit(child, isUseQueries);
    });
  };
  for (const sourceFile of sourceFiles) {
    visit(sourceFile, false);
  }

  // `const post = trpc.post; post.list.useQuery()` is a plain use of `list`
  const isPlain = (path: string) =>
    [...plain].some((name) => `.${path}`.endsWith(`.${name}`));
  return Object.fromEntries(
    [...infinite].map((path) => [path, isPlain(path) ? 'both' : 'infinite']),
  );
}

/** `['a', 'b']` for `x.a.b` or `x['a'].b` */
function accessedNames(node: Node): string[] {
  if (isPropertyAccessExpression(node)) {
    return [...accessedNames(node.expression), node.name.text];
  }
  if (
    isElementAccessExpression(node) &&
    isStringLiteral(node.argumentExpression)
  ) {
    return [...accessedNames(node.expression), node.argumentExpression.text];
  }
  return [];
}

/**
 * The router type `createTRPCReact<AppRouter>()` or `createTRPCNext` was
 * given, and the file that exports it, so files that only import the hooks
 * can still type `createTRPCClient<AppRouter>()`.
 */
export type RouterTypeSource =
  | {
      /** The name the module exports it under */
      name: string;
      /** A package or path alias, which any file can import as it is */
      specifier: string;
    }
  | {
      name: string;
      /** A project file, which each file imports by its own relative path */
      file: string;
      /** `.js`, `.mjs` or `.cjs` if the project imports files with one, else `''` */
      extension: string;
    };

function findRouterType(
  program: Program,
  sourceFiles: SourceFile[],
): RouterTypeSource | null {
  // With more than one setup, files can't tell which one they belong to
  const found: RouterTypeSource[] = [];
  // A setup whose router type we can't follow could be the one a file uses
  let unresolved = false;
  for (const sourceFile of sourceFiles) {
    const names = factoryNames(sourceFile);
    for (const node of sourceFile.statements) {
      if (!isVariableStatement(node)) {
        continue;
      }
      for (const declaration of node.declarationList.declarations) {
        const init = declaration.initializer;
        if (!init || !isTRPCFactoryCall(init, { sourceFile, names })) {
          continue;
        }
        const [typeArgument] = init.typeArguments ?? [];
        const source =
          typeArgument &&
          isTypeReferenceNode(typeArgument) &&
          isIdentifier(typeArgument.typeName)
            ? findTypeSource(program, sourceFile, typeArgument.typeName.text)
            : null;
        if (source) {
          found.push(source);
        } else {
          unresolved = true;
        }
      }
    }
  }
  const key = (source: RouterTypeSource) =>
    'specifier' in source
      ? `${source.name} ${source.specifier}`
      : `${source.name} ${source.file}`;
  const distinct = new Set(found.map(key));
  return !unresolved && distinct.size === 1 ? (found[0] ?? null) : null;
}

const FACTORY_NAMES = ['createTRPCReact', 'createTRPCNext'];

/**
 * The names `sourceFile` calls the setup factories by: their own, or an
 * alias such as `import { createTRPCReact as createReact }`.
 */
function factoryNames(sourceFile: SourceFile): Set<string> {
  const names = new Set(FACTORY_NAMES);
  for (const node of sourceFile.statements) {
    if (
      !isImportDeclaration(node) ||
      !isStringLiteral(node.moduleSpecifier) ||
      !/^@trpc\/(react-query|next)$/.test(node.moduleSpecifier.text) ||
      !node.importClause?.namedBindings ||
      !isNamedImports(node.importClause.namedBindings)
    ) {
      continue;
    }
    for (const element of node.importClause.namedBindings.elements) {
      const imported = (element.propertyName ?? element.name).getText(
        sourceFile,
      );
      if (FACTORY_NAMES.includes(imported)) {
        names.add(element.name.text);
      }
    }
  }
  return names;
}

function isTRPCFactoryCall(
  node: unknown,
  opts: { readonly sourceFile: SourceFile; readonly names: Set<string> },
): node is CallExpression {
  return (
    isCallExpression(node as never) &&
    isIdentifier((node as CallExpression).expression) &&
    opts.names.has((node as CallExpression).expression.getText(opts.sourceFile))
  );
}

/** Where `local`, a type name in `sourceFile`, comes from */
function findTypeSource(
  program: Program,
  sourceFile: SourceFile,
  local: string,
): RouterTypeSource | null {
  for (const node of sourceFile.statements) {
    if (
      (isTypeAliasDeclaration(node) || isInterfaceDeclaration(node)) &&
      node.name.text === local &&
      node.modifiers?.some((mod) => mod.getText(sourceFile) === 'export')
    ) {
      return { name: local, file: sourceFile.fileName, extension: '' };
    }
    if (
      !isImportDeclaration(node) ||
      !isStringLiteral(node.moduleSpecifier) ||
      !node.importClause?.namedBindings ||
      !isNamedImports(node.importClause.namedBindings)
    ) {
      continue;
    }
    for (const element of node.importClause.namedBindings.elements) {
      if (!isImportSpecifier(element) || element.name.text !== local) {
        continue;
      }
      const name = (element.propertyName ?? element.name).getText(sourceFile);
      const specifier = node.moduleSpecifier.text;
      if (!specifier.startsWith('.')) {
        return { name, specifier };
      }
      const resolved = program.getResolvedModuleFromModuleSpecifier(
        node.moduleSpecifier,
        sourceFile.fileName,
      );
      if (!resolved) {
        return null;
      }
      return {
        name,
        file: resolved.resolvedFileName,
        extension: /\.[cm]?js$/.exec(specifier)?.[0] ?? '',
      };
    }
  }
  return null;
}

function findSourceAndImportName(sourceFiles: SourceFile[]) {
  const files = sourceFiles.filter((sourceFile) =>
    sourceFile.statements.some(
      (node) =>
        isImportDeclaration(node) &&
        isStringLiteral(node.moduleSpecifier) &&
        (node.moduleSpecifier.text.includes('@trpc/react-query') ||
          node.moduleSpecifier.text === '@trpc/next'),
    ),
  );

  let importName = 'trpc';
  files.forEach((sourceFile) => {
    // `createTRPCReact`, or an alias such as `createReact`
    const names = factoryNames(sourceFile);
    sourceFile.statements.forEach((node) => {
      if (
        isVariableStatement(node) &&
        node.modifiers?.some((mod) => mod.getText(sourceFile) === 'export')
      ) {
        node.declarationList.declarations.forEach((declaration) => {
          if (
            isVariableDeclaration(declaration) &&
            declaration.initializer &&
            isTRPCFactoryCall(declaration.initializer, { sourceFile, names })
          ) {
            importName = declaration.name.getText(sourceFile);
          }
        });
      }
    });
  });

  return {
    files: files.map((d) => d.fileName as string),
    importName,
  };
}

function findTRPCImportReferences(program: Program, sourceFiles: SourceFile[]) {
  const { files: filesImportingTRPC, importName } =
    findSourceAndImportName(sourceFiles);
  const trpcReferenceSpecifiers = new Map<string, string>();

  sourceFiles.forEach((sourceFile) => {
    sourceFile.statements.forEach((node) => {
      if (isImportDeclaration(node) && isStringLiteral(node.moduleSpecifier)) {
        const resolved = program.getResolvedModuleFromModuleSpecifier(
          node.moduleSpecifier,
          sourceFile.fileName,
        );
        if (
          resolved &&
          filesImportingTRPC.includes(resolved.resolvedFileName)
        ) {
          trpcReferenceSpecifiers.set(
            resolved.resolvedFileName,
            node.moduleSpecifier.text,
          );
        }
      }
    });
  });

  const counts: Record<string, number> = {};
  let currentMax = 0;
  const mostUsed = { file: '' };

  [...trpcReferenceSpecifiers.values()].forEach((specifier) => {
    counts[specifier] = (counts[specifier] ?? 0) + 1;
    if (counts[specifier] > currentMax) {
      currentMax = counts[specifier];
      mostUsed.file = specifier;
    }
  });

  return {
    importName,
    mostUsed,
    all: Object.fromEntries(trpcReferenceSpecifiers.entries()),
  };
}
