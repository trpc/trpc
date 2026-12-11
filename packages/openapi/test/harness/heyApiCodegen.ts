import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { createClient, type UserConfig } from '@hey-api/openapi-ts';
import type { Document } from '../../src/types';

const require = createRequire(import.meta.url);
const heyApiPackage = require('@hey-api/openapi-ts/package.json') as {
  version: string;
};
const generatorFingerprint = [
  heyApiPackage.version,
  fs.readFileSync(
    path.resolve(import.meta.dirname, '..', '..', 'src', 'heyapi', 'index.ts'),
    'utf8',
  ),
].join('\n');

export async function generateHeyApiOutput(opts: {
  cacheRoot: string;
  doc: Document;
  plugins: UserConfig['plugins'];
}): Promise<string> {
  const json = JSON.stringify(opts.doc, null, 2) + '\n';
  const outputDir = path.join(
    opts.cacheRoot,
    createHash('sha256')
      .update(generatorFingerprint)
      .update(json)
      .digest('hex')
      .slice(0, 16),
  );
  if (fs.existsSync(outputDir)) {
    return outputDir;
  }

  const stagingDir = `${outputDir}.${randomUUID()}`;
  await createClient({
    input: opts.doc as unknown as Record<string, unknown>,
    output: stagingDir,
    plugins: opts.plugins,
    logs: { level: 'silent' },
  });
  fs.writeFileSync(path.join(stagingDir, 'openapi.json'), json);
  try {
    fs.renameSync(stagingDir, outputDir);
  } catch (error) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    if (!fs.existsSync(outputDir)) {
      throw error;
    }
  }
  return outputDir;
}
