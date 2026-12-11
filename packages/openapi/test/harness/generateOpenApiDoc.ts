import * as path from 'node:path';
import type { AnyTRPCRouter } from '@trpc/server';
import {
  generateOpenAPIDocumentFromType,
  type GenerateOptions,
} from '../../src/generate';
import type { Document } from '../../src/types';
import { emptyRouter } from './trpc';
import {
  getErrorShapeType,
  loadProgram,
  locateCallSite,
  type LoadedProgram,
} from './typescript';

function generate(opts: {
  program: LoadedProgram;
  routerType: Parameters<typeof getErrorShapeType>[1];
  router: AnyTRPCRouter;
  options?: GenerateOptions;
}): Document {
  const { program, routerType, router, options } = opts;
  return generateOpenAPIDocumentFromType({
    checker: program.checker,
    type: routerType,
    errorShapeType: getErrorShapeType(program.checker, routerType),
    router,
    options,
  });
}

export function generateOpenApiDoc(
  router: AnyTRPCRouter,
  options?: GenerateOptions,
): Document {
  const { program, call } = locateCallSite('generateOpenApiDoc');
  const [routerArgument] = call.arguments;
  if (!routerArgument) {
    throw new Error('generateOpenApiDoc() needs a router');
  }
  return generate({
    program,
    routerType: program.checker.getTypeAtLocation(routerArgument),
    router,
    options,
  });
}

let emptyRouterDoc: Document | null = null;

export function getEmptyRouterDoc(): Document {
  if (emptyRouterDoc) {
    return emptyRouterDoc;
  }
  const program = loadProgram(path.join(import.meta.dirname, 'trpc.ts'));
  const moduleSymbol = program.checker.getSymbolAtLocation(program.sourceFile);
  const symbol = moduleSymbol
    ? program.checker
        .getExportsOfModule(moduleSymbol)
        .find((candidate) => candidate.name === 'emptyRouter')
    : undefined;
  if (!symbol) {
    throw new Error('test/harness/trpc.ts must export emptyRouter');
  }
  emptyRouterDoc = generate({
    program,
    routerType: program.checker.getTypeOfSymbol(symbol),
    router: emptyRouter,
  });
  return emptyRouterDoc;
}
