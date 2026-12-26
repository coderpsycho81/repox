import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Tests run against the sources, so a stale build cannot hide a failure.
    alias: [{ find: /^@repox\/(core|graph|doctor|report|i18n|server)$/, replacement: fileURLToPath(new URL('./packages/$1/src/index.ts', import.meta.url)) }],
  },
  test: { include: ['test/**/*.test.ts'], exclude: ['test/fixtures/**'], testTimeout: 30_000 },
});
