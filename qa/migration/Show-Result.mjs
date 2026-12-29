import { comparisonPassed } from './Compare-Captures.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const CLI_PREFIX = '=>';

export function parseCliJson(text) {
  const start = text.indexOf(CLI_PREFIX);
  const body = start === -1 ? text : text.slice(start + CLI_PREFIX.length);
  const first = body.indexOf('{');
  const last = body.lastIndexOf('}');
  if (first === -1 || last === -1) throw Error('结果里没有 JSON 对象');
  return JSON.parse(body.slice(first, last + 1));
}

export function readResult(path) {
  if (!existsSync(path)) return { file: path, kind: 'missing', ok: false, summary: '文件不存在' };
  const text = readFileSync(path, 'utf8');
  const name = path.replaceAll('\\', '/').split('/').pop();
  if (name.endsWith('.result.txt')) {
    let value;
    try {
      value = parseCliJson(text);
    } catch (error) {
      return { file: path, kind: 'unparsable', ok: false, summary: error.message };
    }
    if (value.error !== undefined) return { file: path, kind: 'script', ok: false, summary: `error: ${value.error}`, stack: value.stack, value };
    return { file: path, kind: 'script', ok: true, summary: `passed: ${value.passed ?? value.captured ?? '?'}${value.access ? ` | access ${JSON.stringify(value.access)}` : ''}${Array.isArray(value.pictures) ? ` | pictures ${value.pictures.length}` : ''}`, labels: value.results ?? value.checks, value };
  }
  if (name.endsWith('.failure.json')) {
    const value = JSON.parse(text);
    return { file: path, kind: 'failure', ok: false, summary: `failure: ${value.error}`, value };
  }
  if (name.endsWith('.result.json')) {
    const value = JSON.parse(text);
    return { file: path, kind: 'script', ok: value.error === undefined, summary: `passed: ${value.passed ?? '?'} | access ${JSON.stringify(value.access ?? null)}`, labels: value.results ?? value.checks, value };
  }
  if (name === 'suite.json') {
    const value = JSON.parse(text);
    const results = value.results ?? [];
    const bad = results.filter(row => row.status !== 'passed');
    const summary = `status: ${value.status} | releaseReady: ${value.releaseReady} | scripts: ${results.length} | assertions: ${value.assertions ?? '?'} | skipped: ${(value.skipped ?? []).length} | commit: ${(value.build ?? value.acceptance ?? {}).commit?.slice(0, 7) ?? '?'}`;
    return { file: path, kind: 'suite', ok: value.status === 'passed' && bad.length === 0 && !(value.skipped?.length) && (results.length > 0 || value.journeys?.passed === true), summary: bad.length ? `${summary} | failed: ${bad.map(row => row.script ?? row.file).join(', ')}` : summary, value };
  }
  if (name === 'journeys.json') {
    const value = JSON.parse(text);
    const results = value.results ?? [];
    const bad = results.filter(row => !row.passed);
    const summary = `passed: ${value.passed} | assertions: ${value.assertions} | journeys: ${results.map(row => `${row.id}${row.passed ? '' : '(FAIL)'}`).join(', ')}`;
    return { file: path, kind: 'android', ok: value.passed === true && !bad.length && !value.errors?.length, summary: value.failure ? `${summary} | failure: ${value.failure.split('\n')[0]}` : summary, value };
  }
  if (name === 'compare.json') {
    const value = JSON.parse(text);
    return { file: path, kind: 'compare', ok: comparisonPassed(value), summary: `states ${JSON.stringify(value.summary.states)} | geometry ${JSON.stringify(value.summary.geometry)} | png ${JSON.stringify(value.summary.png)}`, value };
  }
  return { file: path, kind: 'unknown', ok: false, summary: '不认识的文件类型' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('用法：Show-Result.mjs <suite.json|journeys.json|compare.json|*.result.txt|*.result.json|*.failure.json> [...] [--labels]');
    process.exit(2);
  }
  const showLabels = files.includes('--labels');
  let ok = true;
  for (const file of files.filter(item => !item.startsWith('--'))) {
    let result;
    try {
      result = readResult(file);
    } catch (error) {
      result = { file, ok: false, summary: `无法解析：${error.message}` };
    }
    ok = ok && result.ok;
    console.log(`${result.ok ? 'OK  ' : 'FAIL'} ${file}\n     ${result.summary}`);
    if (showLabels && result.labels) for (const label of result.labels) console.log(`     - ${typeof label === 'string' ? label : JSON.stringify(label)}`);
    if (result.stack) console.log(String(result.stack).split('\n').slice(0, 3).join('\n'));
  }
  process.exit(ok ? 0 : 1);
}
