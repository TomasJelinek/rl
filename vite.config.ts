import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the built game runs from any folder (GitHub Pages serves it under /rl/).
  base: './',
  server: { port: 5173, strictPort: true },
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Some tests play out weeks of family life; on a busy machine that takes a while.
    testTimeout: 60000,
  },
});
