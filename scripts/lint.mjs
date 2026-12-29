import { existsSync, readFileSync } from 'node:fs';
import { checkReadme, metadataErrors } from './plugin-metadata.mjs';

const read = name => readFileSync(name, 'utf8');
const json = name => JSON.parse(read(name));
const errors = [];
const warnings = [];
for (const file of ['README.md', 'README.en.md']) {
  if (!existsSync(file)) { errors.push(`${file}: file is missing.`); continue; }
  const result = checkReadme(read(file), file);
  errors.push(...result.errors);
  warnings.push(...result.warnings);
}
if (!process.argv.includes('--readme')) {
  errors.push(...metadataErrors(json('manifest.json'), json('versions.json'), json('package.json'), json('package-lock.json')));
  if (!read('node_modules/obsidian/obsidian.d.ts').includes('@since')) {
    throw Error('Obsidian API version annotations are missing. Run npm ci.');
  }
  const { ESLint } = await import('eslint');
  const { default: stylelint } = await import('stylelint');
  const eslint = new ESLint();
  const results = await eslint.lintFiles(['src/**/*.{ts,tsx}', 'qa/**/*.tsx', 'manifest.json', 'package.json']);
  const css = await stylelint.lint({ files: 'styles/**/*.css', formatter: 'string' });
  const summary = process.argv.includes('--summary');
  const report = summary ? ESLint.getErrorResults(results) : results;
  if (report.length) {
    const output = (await eslint.loadFormatter('stylish')).format(report);
    if (output) console.log(output);
  }
  if (css.report && (!summary || css.errored)) console.log(css.report);
  const failures = results.reduce((n, file) => n + file.errorCount, 0);
  const notices = results.reduce((n, file) => n + file.warningCount, 0);
  const cssWarnings = css.results.reduce((n, file) => n + file.warnings.filter(w => w.severity === 'warning').length, 0);
  const sources = results.filter(file => /\.tsx?$/.test(file.filePath)).length;
  console.log(`[lint] ${sources} TS, ${results.length - sources} JSON, ${css.results.length} CSS. Warnings: ESLint ${notices}, Stylelint ${cssWarnings}.`);
  if (summary && (notices || cssWarnings)) console.log('[lint] See npm run lint for details.');
  if (failures || css.errored) process.exitCode = 1;
}
for (const message of warnings) console.warn('[lint] Warning:', message);
for (const message of errors) console.error('[lint] Error:', message);
if (errors.length) process.exitCode = 1;
