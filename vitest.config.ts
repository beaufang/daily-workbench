import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 20000,
    exclude: [...configDefaults.exclude, '.tmp/**'],
  },
});
