import * as path from 'node:path';
import { expect } from 'vitest';
import { generateOpenAPIDocument } from '../../src/generate';
import './matchers';
import { createOpenApiSerializer } from './openApiSerializer';

const emptyRouterDoc = await generateOpenAPIDocument(
  path.join(import.meta.dirname, 'trpc.ts'),
  { exportName: 'emptyRouter' },
);
expect.addSnapshotSerializer(createOpenApiSerializer(emptyRouterDoc));
