import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Sources only, so compiled copies in dist never run a second time.
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts'],
  },
});
