import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    coverage: {
      provider: 'v8',
      all: true,
      reporter: ['text-summary', 'lcov', 'cobertura'],
      reportsDirectory: 'coverage/integration',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.int-test.ts', 'src/test/**', 'src/**/*.d.ts'],
    },
    environment: 'node',
    include: ['src/**/*.int-test.ts'],
    globalSetup: ['src/test/int-global-setup.ts'],
    setupFiles: ['src/test/int-setup.ts'],
    globals: false,
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
