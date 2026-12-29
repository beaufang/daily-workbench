import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';
import local from './scripts/obsidian-rules.mjs';

const required = 'error';

export default [
  ...obsidianmd.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'qa/**/*.tsx'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname },
    },
    plugins: { obsidianmd, local, '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-control-regex': required,
      'obsidianmd/no-unsupported-api': required,
      'obsidianmd/no-static-styles-assignment': required,
      'obsidianmd/regex-lookbehind': required,
      'obsidianmd/detach-leaves': required,
      'obsidianmd/settings-tab/no-manual-html-headings': required,
      'obsidianmd/prefer-file-manager-trash-file': required,
      'local/no-conditional-static-style': required,
      'local/no-nested-detach': required,
      'obsidianmd/prefer-instanceof': 'warn',
      'obsidianmd/prefer-window-timers': 'warn',
      'obsidianmd/no-global-this': 'warn',
      'obsidianmd/prefer-create-el': required,
      'no-useless-escape': required,
      'no-regex-spaces': required,
      '@typescript-eslint/no-unnecessary-type-assertion': required,
      '@typescript-eslint/no-deprecated': required,
      '@typescript-eslint/no-unused-vars': [required, { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/no-unsafe-argument': required,
      '@typescript-eslint/no-unsafe-assignment': required,
      '@typescript-eslint/no-unsafe-call': required,
      '@typescript-eslint/no-unsafe-member-access': required,
      '@typescript-eslint/no-unsafe-return': required,
      '@typescript-eslint/no-floating-promises': required,
      '@typescript-eslint/no-misused-promises': 'warn',
      'no-restricted-syntax': [required, {
        selector: 'CallExpression[callee.type="MemberExpression"][callee.property.name=/^(createElement|createDocumentFragment)$/]',
        message: 'Use Obsidian createEl or createFragment in the target window.',
      }, {
        selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
        message: 'Use the existing Markdown renderer for note content.',
      }],
    },
  },
];
