import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../vitest.shared.ts';

const config = mergeConfig(
  base,
  defineConfig({
    test: {
      environment: 'node',
      setupFiles: ['./test/harness/setup.ts'],
    },
  }),
);

config.test.snapshotFormat = {
  ...config.test.snapshotFormat,
  printBasicPrototype: false,
  compareKeys: null,
};

export default config;
