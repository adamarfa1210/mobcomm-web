import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e-spec.ts'],
    environment: 'node',
    globals: false,
    fileParallelism: false,
    testTimeout: 20000,
  },
});
