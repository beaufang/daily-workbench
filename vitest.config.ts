import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    alias: { obsidian: fileURLToPath(new URL('./tests/obsidian-dom.ts', import.meta.url)) },
    testTimeout: 20000,
    exclude: [...configDefaults.exclude, '.tmp/**'],
  },
});
