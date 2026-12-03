// The headless-browser test of the built page (npm run build && npm run test:ui).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test-ui/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});
