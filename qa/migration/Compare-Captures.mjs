import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import pngjs from 'pngjs';

export function decodePng(buffer) {
  const { width, height, data } = pngjs.PNG.sync.read(buffer, { checkCRC: true });
  return { width, height, channels: 4, pixels: data };
}

export function encodePng({width, height, pixels}) {
  return pngjs.PNG.sync.write({width, height, data: pixels});
}

export function diffPixels(a, b, tolerance = 0) {
  if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: true, count: -1 };
  const pa = a.pixels;
  const pb = b.pixels;
  const mask = new Uint8Array(a.width * a.height);
  let count = 0;
  let maxDelta = 0;
  let x0 = a.width;
  let y0 = a.height;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0, p = 0; i < pa.length; i += 4, p++) {
    const delta = Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]) + Math.abs(pa[i + 3] - pb[i + 3]);
    if (delta <= tolerance) continue;
    mask[p] = 1;
    count++;
    if (delta > maxDelta) maxDelta = delta;
    const x = p % a.width;
    const y = (p - x) / a.width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { sizeMismatch: false, count, maxDelta, mask, bbox: count ? { x0, y0, x1, y1 } : null, width: a.width, height: a.height };
}

export function renderDiffImage(a, b, mask, bbox, pad = 12, scale = 3) {
  const pa = a.pixels;
  const pb = b.pixels;
  const cx0 = Math.max(0, bbox.x0 - pad);
  const cy0 = Math.max(0, bbox.y0 - pad);
  const cx1 = Math.min(a.width - 1, bbox.x1 + pad);
  const cy1 = Math.min(a.height - 1, bbox.y1 + pad);
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;
  scale = Math.max(1, Math.min(scale, Math.floor(1800 / Math.max(cw, ch))));
  const width = cw * scale * 2 + 10;
  const out = Buffer.alloc(width * ch * scale * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 255;
    out[i + 1] = 165;
    out[i + 2] = 0;
    out[i + 3] = 255;
  }
  for (let y = 0; y < ch * scale; y++) {
    for (let x = 0; x < cw * scale; x++) {
      const sx = cx0 + Math.floor(x / scale);
      const sy = cy0 + Math.floor(y / scale);
      const p = sy * a.width + sx;
      const left = (y * width + x) * 4;
      const right = (y * width + cw * scale + 10 + x) * 4;
      pa.copy(out, left, p * 4, p * 4 + 4);
      if (mask[p]) {
        out[right] = 0;
        out[right + 1] = 255;
        out[right + 2] = 255;
        out[right + 3] = 255;
      } else pb.copy(out, right, p * 4, p * 4 + 4);
    }
  }
  return encodePng({ width, height: ch * scale, pixels: out });
}

const normalizeText = (text, pattern) => (pattern && typeof text === 'string' ? text.replace(pattern, '<x>') : text);
const normalizeTree = (nodes, pattern) => (nodes || []).flatMap(node => {
  if (node.tag === undefined) return node.text ? [{ t: '#text', v: normalizeText(node.text, pattern) }] : [];
  const attrs = {};
  for (const key of Object.keys(node.attrs || {}).sort()) {
    const value = node.attrs[key];
    if (key === 'class' && !value) continue;
    attrs[key] = normalizeText(value, pattern);
  }
  return [{ t: node.tag, a: attrs, v: normalizeText(node.text || undefined, pattern), children: normalizeTree(node.children, pattern) }];
});

const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;

function diffMetrics(a, b, prefix, out, pattern, tolerance) {
  if (typeof a === 'string' || typeof b === 'string' || a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    const x = normalizeText(a, pattern);
    const y = normalizeText(b, pattern);
    if (typeof x === 'number' && typeof y === 'number') {
      if (!near(x, y, tolerance)) out.push(`${prefix}: ${x} -> ${y}`);
    } else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${prefix}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (a.length !== b.length) {
      out.push(`${prefix}.length: ${a.length} -> ${b.length}`);
      return;
    }
    a.forEach((item, index) => diffMetrics(item, b[index], `${prefix}[${index}]`, out, pattern, tolerance));
    return;
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) diffMetrics(a[key], b[key], `${prefix}.${key}`, out, pattern, tolerance);
}

export function diffGeometry(old, candidate, { textPattern, geometryTolerance = 0.011 } = {}) {
  if (!Number.isFinite(geometryTolerance) || geometryTolerance < 0) throw Error('Invalid geometry tolerance');
  const pattern = textPattern ? new RegExp(textPattern, 'g') : null;
  const report = { states: { old: Object.keys(old.states).length, candidate: Object.keys(candidate.states).length, onlyInOld: [], onlyInCandidate: [] }, treeDiff: {}, metricDiff: {}, boxDiff: {} };
  for (const name of Object.keys(old.states)) if (!candidate.states[name]) report.states.onlyInOld.push(name);
  for (const name of Object.keys(candidate.states)) if (!old.states[name]) report.states.onlyInCandidate.push(name);
  for (const [name, state] of Object.entries(old.states)) {
    const other = candidate.states[name];
    if (!other) continue;
    if (!state.tree || !state.measure || !other.tree || !other.measure) {
      if (!isDeepStrictEqual(state, other)) report.treeDiff[name] = 'metadata differs';
      continue;
    }
    const oldTree = JSON.stringify(normalizeTree(state.tree, pattern));
    const newTree = JSON.stringify(normalizeTree(other.tree, pattern));
    if (oldTree !== newTree) {
      let i = 0;
      while (i < oldTree.length && oldTree[i] === newTree[i]) i++;
      report.treeDiff[name] = `old …${oldTree.slice(Math.max(0, i - 60), i + 80)} | new …${newTree.slice(Math.max(0, i - 60), i + 80)}`;
    }
    const metrics = [];
    const { tree, measure, box, ...meta } = state;
    const { tree: nextTree, measure: nextMeasure, box: nextBox, ...nextMeta } = other;
    diffMetrics(meta, nextMeta, name, metrics, pattern, 0);
    diffMetrics(state.measure, other.measure, 'measure', metrics, pattern, geometryTolerance);
    if (metrics.length) report.metricDiff[name] = metrics;
    if (['x', 'y', 'width', 'height'].some(key => !near(state.box[key], other.box[key], geometryTolerance))) report.boxDiff[name] = { old: state.box, new: other.box };
  }
  report.summary = { treeDiff: Object.keys(report.treeDiff).length, metricDiff: Object.keys(report.metricDiff).length, boxDiff: Object.keys(report.boxDiff).length };
  return report;
}

export function comparePngDirs(oldDir, newDir, outDir, { tolerance = 0 } = {}) {
  const rows = [];
  const names = new Set([...readdirSync(oldDir), ...readdirSync(newDir)].filter(file => file.endsWith('.png')));
  for (const name of [...names].sort()) {
    if (!existsSync(join(oldDir, name))) {
      rows.push({ name, result: 'EXTRA' });
      continue;
    }
    const newPath = join(newDir, name);
    if (!existsSync(newPath)) {
      rows.push({ name, result: 'MISSING' });
      continue;
    }
    const a = decodePng(readFileSync(join(oldDir, name)));
    const b = decodePng(readFileSync(newPath));
    const diff = diffPixels(a, b, tolerance);
    if (diff.sizeMismatch) {
      rows.push({ name, result: `SIZE ${a.width}x${a.height} vs ${b.width}x${b.height}` });
      continue;
    }
    if (!diff.count) {
      rows.push({ name, result: 'IDENTICAL' });
      continue;
    }
    const diffName = name.replace(/\.png$/, '.diff.png');
    writeFileSync(join(outDir, diffName), renderDiffImage(a, b, diff.mask, diff.bbox));
    rows.push({ name, result: `DIFF ${diff.count} bbox ${diff.bbox.x0},${diff.bbox.y0}-${diff.bbox.x1},${diff.bbox.y1} of ${diff.width}x${diff.height} maxDelta ${diff.maxDelta}`, diff: diff.count, bbox: [diff.bbox.x0, diff.bbox.y0, diff.bbox.x1, diff.bbox.y1], maxDelta: diff.maxDelta, image: diffName });
  }
  return rows;
}

export function compareCaptureDirs(oldDir, newDir, outDir, options = {}) {
  if (options.tolerance !== undefined && (!Number.isFinite(options.tolerance) || options.tolerance < 0)) throw Error('Invalid pixel tolerance');
  if (resolve(oldDir) === resolve(newDir) || [resolve(oldDir),resolve(newDir)].includes(resolve(outDir))) throw Error('对比目录必须彼此独立');
  mkdirSync(outDir, { recursive: true });
  const load = dir => existsSync(join(dir, 'geometry.json')) ? JSON.parse(readFileSync(join(dir, 'geometry.json'), 'utf8')) : null;
  const before = load(oldDir), after = load(newDir);
  const geometry = before && after ? diffGeometry(before, after, options) : null;
  const issues = [];
  if (!geometry) issues.push('missing geometry.json');
  if (geometry) {
    for (const key of ['devicePixelRatio', 'variants', 'mobile', 'environment']) {
      if (!isDeepStrictEqual(before[key], after[key])) issues.push('environment mismatch: ' + key);
    }
    for (const [dir, data] of [[oldDir, before], [newDir, after]]) {
      let count = 0;
      for (const [name,state] of Object.entries(data.states)) {
        if (!('tree' in state || 'measure' in state || 'box' in state)) continue;
        count++;
        if (!Array.isArray(state.tree) || !state.measure || !state.box || !existsSync(join(dir, name + '.png'))) issues.push(dir + ': incomplete ' + name);
      }
      if (!count) issues.push(dir + ': no captured states');
    }
  }
  const pixels = comparePngDirs(oldDir, newDir, outDir, options);
  const gated = pixels.filter(row => !row.name.endsWith('-full.png'));
  const review = pixels.filter(row => row.name.endsWith('-full.png'));
  const summary = {
    issues,
    geometry: geometry?.summary ?? null,
    states: geometry?.states ?? null,
    png: { identical: gated.filter(row => row.result === 'IDENTICAL').length, different: gated.filter(row => row.result.startsWith('DIFF')).length, other: gated.filter(row => !row.result.startsWith('DIFF') && row.result !== 'IDENTICAL').length, total: gated.length, review: review.length, reviewDifferent: review.filter(row => row.result !== 'IDENTICAL').length },
  };
  const report = { oldDir: resolve(oldDir), newDir: resolve(newDir), tolerance: options.tolerance ?? 0, textPattern: options.textPattern ?? null, summary, geometry, pixels };
  writeFileSync(join(outDir, 'compare.json'), JSON.stringify(report, null, 1));
  return report;
}

export function comparisonPassed({summary:s}) {
  return s?.issues?.length === 0 && s.states.old > 0 && s.states.old === s.states.candidate &&
    !s.states.onlyInOld.length && !s.states.onlyInCandidate.length &&
    s.geometry.treeDiff === 0 && s.geometry.metricDiff === 0 && s.geometry.boxDiff === 0 &&
    s.png.total > 0 && s.png.identical === s.png.total && !s.png.different && !s.png.other;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [oldDir, newDir, outDir, ...flags] = process.argv.slice(2);
  const flag = name => (flags.includes(name) ? flags[flags.indexOf(name) + 1] : undefined);
  if (!oldDir || !newDir || !outDir) {
    console.error('用法：Compare-Captures.mjs <旧采集目录> <新采集目录> <输出目录> [--tolerance N] [--text-pattern 正则]');
    process.exit(2);
  }
  const report = compareCaptureDirs(oldDir, newDir, outDir, { tolerance: Number(flag('--tolerance') ?? 0), textPattern: flag('--text-pattern') });
  for (const [name, diff] of Object.entries(report.geometry?.treeDiff ?? {})) console.log(`TREE ${name}: ${diff}`);
  for (const [name, diff] of Object.entries(report.geometry?.metricDiff ?? {})) console.log(`MEAS ${name}: ${JSON.stringify(diff).slice(0, 400)}`);
  for (const row of report.pixels) if (row.result !== 'IDENTICAL') console.log(`PNG  ${row.name}: ${row.result}`);
  console.log(`states ${JSON.stringify(report.summary.states)} | geometry ${JSON.stringify(report.summary.geometry)} | png ${JSON.stringify(report.summary.png)}`);
  for (const issue of report.summary.issues) console.error(issue);
  process.exitCode = comparisonPassed(report) ? 0 : 1;
}
