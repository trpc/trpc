import type { AnyTRPCRouter } from '@trpc/server';
import {
  generateOpenAPIDocument,
  type GenerateOptions,
} from '../../src/generate';
import type { Document } from '../../src/types';
import { ROUTER_EXPORT, writeRouterModule } from './routerModule';
import { locateCallSite } from './typescript';

export async function generateOpenApiDoc(
  _router: AnyTRPCRouter,
  options?: Omit<GenerateOptions, 'exportName'>,
): Promise<Document> {
  const { program, call } = locateCallSite('generateOpenApiDoc');
  const [routerArgument] = call.arguments;
  if (!routerArgument) {
    throw new Error('generateOpenApiDoc() needs a router');
  }
  const routerPath = await writeRouterModule(program, routerArgument);
  return generateOpenAPIDocument(routerPath, {
    ...options,
    exportName: ROUTER_EXPORT,
  });
}
