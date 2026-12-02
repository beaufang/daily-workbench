import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';
import { transformSync } from 'esbuild';
import { sourceFiles } from './source-files.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const rootDefault = fileURLToPath(new URL('../', import.meta.url));
const functional = text => /^(?:\/\/\/?\s*@(?:ts-|vitest-|jest-)|\/\/\/\s*<|\/\*\s*[@!]|\/\/\s*eslint\b|\/\*\s*eslint\b|#requires\b|#!)/i.test(text) || /(?:prettier|istanbul|c8|v8) ignore/.test(text);

export function javascriptComments(text, file = 'source.ts') {
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX
    : /\.jsx$/.test(file) ? ts.ScriptKind.JSX
    : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  if (source.parseDiagnostics.length) throw Error(`${file}: ${ts.flattenDiagnosticMessageText(source.parseDiagnostics[0].messageText, '\n')}`);
  const spans = [];
  const visit = node => {
    if ([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral, ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.RegularExpressionLiteral, ts.SyntaxKind.JsxText].includes(node.kind)) spans.push([node.getStart(source), node.end]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const ranges = [];
  for (let start = text.indexOf('/'); start !== -1; start = text.indexOf('/', start + 1)) {
    if (!['//', '/*'].includes(text.slice(start, start + 2)) || spans.some(([a, b]) => a <= start && start < b) || ranges.some(r => r.start <= start && start < r.end)) continue;
    const range = [...(ts.getLeadingCommentRanges(text, start) || []), ...(ts.getTrailingCommentRanges(text, start) || [])].find(r => r.pos === start);
    if (range) ranges.push({ start, end: range.end });
  }
  return ranges;
}

export function cssComments(text) {
  const ranges = [];
  for (let i = 0; i < text.length;) {
    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i++];
      while (i < text.length && text[i] !== quote) { if (text[i] === '\\') i++; i++; }
      i++;
    } else if (text.slice(i, i + 4).toLowerCase() === 'url(') {
      i += 4;
      let quote = null;
      while (i < text.length) {
        if (text[i] === '\\') i++;
        else if (quote) { if (text[i] === quote) quote = null; }
        else if (text[i] === '"' || text[i] === "'") quote = text[i];
        else if (text[i] === ')') break;
        i++;
      }
      i++;
    } else if (text.slice(i, i + 2) === '/*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) throw Error('CSS 注释未闭合');
      ranges.push({ start: i, end: end + 2 }); i = end + 2;
    } else i++;
  }
  return ranges;
}

export function inspectPowerShell(files) {
  if (!files.length) return [];
  const result = spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', fileURLToPath(new URL('./inspect-powershell.ps1', import.meta.url))], { input: JSON.stringify(files), encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (result.error || result.status !== 0) throw Error(`PowerShell 7.3+ 解析失败：${result.error?.message || result.stderr}`);
  return JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
}

export function commentPlan(root = rootDefault) {
  root = realpathSync(root);
  const files = sourceFiles(root);
  const ps = new Map(inspectPowerShell(files.filter(f => f.endsWith('.ps1'))).map(item => [item.file, item.ranges]));
  return { version: 1, root, files: files.map(file => {
    const text = readFileSync(file, 'utf8');
    const ranges = extname(file) === '.ps1' ? ps.get(file) : extname(file) === '.css' ? cssComments(text) : javascriptComments(text, file);
    return { path: relative(root, file).replaceAll('\\', '/'), sha256: hash(text), edits: ranges.filter(r => !functional(text.slice(r.start, r.end))) };
  }) };
}

export function applyCommentPlan(plan, root = rootDefault) {
  root = realpathSync(root);
  if (plan.version !== 1 || plan.root !== root || !Array.isArray(plan.files)) throw Error('注释计划版本或根目录不匹配');
  const current = commentPlan(root);
  if (JSON.stringify(plan) !== JSON.stringify(current)) throw Error('源文件或计划已变化，请重新生成计划');
  const changes = current.files.filter(f => f.edits.length).map(item => {
    const file = resolve(root, item.path);
    let text = readFileSync(file, 'utf8');
    const css = extname(file) === '.css';
    const cssMeaning = css ? transformSync(text, { loader: 'css', minify: true }).code : null;
    for (const edit of [...item.edits].reverse()) {
      const before = text.slice(0, edit.start), after = text.slice(edit.end);
      if (css) {
        const candidates = [before + after, before + ' ' + after];
        const replacement = candidates.find(candidate => transformSync(candidate, { loader: 'css', minify: true }).code === cssMeaning);
        if (replacement === undefined) throw Error(`CSS 注释无法安全移除：${item.path}:${edit.start}`);
        text = replacement;
      } else text = before + text.slice(edit.start, edit.end).replace(/[^\r\n]/g, ' ') + after;
    }
    return { file, text };
  });
  for (const change of changes) writeFileSync(change.file, change.text);
  const remaining = commentPlan(root).files.filter(f => f.edits.length);
  if (remaining.length) throw Error(`仍有注释：${remaining.map(f => f.path).join(', ')}`);
  return current.files.filter(f => f.edits.length).length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--apply' && process.argv[3]) {
      console.log(`已处理 ${applyCommentPlan(JSON.parse(readFileSync(process.argv[3], 'utf8')))} 个文件`);
    } else {
      const plan = commentPlan();
      if (process.argv[2] === '--plan' && process.argv[3]) {
        writeFileSync(process.argv[3], JSON.stringify(plan, null, 2));
        console.log(`计划包含 ${plan.files.length} 个文件，${plan.files.reduce((n, f) => n + f.edits.length, 0)} 条注释`);
      } else if (process.argv.length === 2 || process.argv[2] === '--check') {
        const remaining = plan.files.filter(f => f.edits.length);
        if (remaining.length) throw Error(`存在解释性注释：${remaining.map(f => `${f.path} (${f.edits.length})`).join(', ')}`);
        console.log(`注释检查通过：${plan.files.length} 个文件（含归档与 PowerShell）`);
      } else throw Error('用法：comments.mjs [--check | --plan <JSON> | --apply <JSON>]');
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
