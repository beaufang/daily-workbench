import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';
import local from './scripts/obsidian-rules.mjs';

const required = 'error';

export default [{
  files: ['src/**/*.ts'],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname },
  },
  plugins: { obsidianmd, local },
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
    'obsidianmd/prefer-create-el': 'warn',
  },
}];
