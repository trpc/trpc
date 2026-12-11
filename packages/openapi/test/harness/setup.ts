import { expect } from 'vitest';
import './matchers';
import { openApiSerializer } from './openApiSerializer';

expect.addSnapshotSerializer(openApiSerializer);
