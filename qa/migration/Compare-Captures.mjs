import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inflateSync, deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = buffer => {
  let c = -1;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw Error('Not a PNG file');
  let width = 0;
  let height = 0;
  let depth = 0;
  let color = 0;
  let interlace = 0;
  const idat = [];
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      color = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (depth !== 8 || interlace !== 0 || (color !== 6 && color !== 2)) throw Error(`Unsupported PNG: depth ${depth} color ${color} interlace ${interlace}`);
  const channels = color === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  const previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const target = pixels.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? target[i - channels] : 0;
      const b = previous[i];
      const c = i >= channels ? previous[i - channels] : 0;
      const value = line[i];
      target[i] = filter === 0 ? value : filter === 1 ? value + a : filter === 2 ? value + b : filter === 3 ? value + ((a + b) >> 1) : filter === 4 ? value + paeth(a, b, c) : (() => { throw Error(`Unknown PNG filter ${filter}`); })();
    }
    target.copy(previous);
  }
  return { width, height, channels, pixels };
}

export function encodePng({ width, height, pixels }) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

export function toRgba(image) {
  if ((image.channels ?? 4) === 4) return image.pixels;
  const out = Buffer.alloc(image.width * image.height * 4);
  for (let i = 0, j = 0; i < image.pixels.length; i += 3, j += 4) {
    out[j] = image.pixels[i];
    out[j + 1] = image.pixels[i + 1];
    out[j + 2] = image.pixels[i + 2];
    out[j + 3] = 255;
  }
  return out;
}

export function diffPixels(a, b, tolerance = 0) {
  if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: true, count: -1 };
  const pa = toRgba(a);
  const pb = toRgba(b);
  const mask = new Uint8Array(a.width * a.height);
  let count = 0;
  let maxDelta = 0;
  let x0 = a.width;
  let y0 = a.height;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0, p = 0; i < pa.length; i += 4, p++) {
    const delta = Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]);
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
  const pa = toRgba(a);
  const pb = toRgba(b);
  const cx0 = Math.max(0, bbox.x0 - pad);
  const cy0 = Math.max(0, bbox.y0 - pad);
  const cx1 = Math.min(a.width - 1, bbox.x1 + pad);
  const cy1 = Math.min(a.height - 1, bbox.y1 + pad);
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;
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
const normalizeTree = (nodes, pattern, parentTag = '') => (nodes || []).flatMap(node => {
  if (node.tag === undefined) return node.text ? [{ t: '#text', v: normalizeText(node.text, pattern) }] : [];
  const attrs = {};
  for (const key of Object.keys(node.attrs || {}).sort()) {
    const value = node.attrs[key];
    if (key === 'class' && !value) continue;
    attrs[key] = normalizeText(value, pattern);
  }
  return [{ t: node.tag, a: attrs }, ...normalizeTree(node.children, pattern, node.tag)];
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

export function diffGeometry(old, candidate, { textPattern, tolerance = 0.011 } = {}) {
  const pattern = textPattern ? new RegExp(textPattern, 'g') : null;
  const report = { states: { old: Object.keys(old.states).length, candidate: Object.keys(candidate.states).length, onlyInOld: [], onlyInCandidate: [] }, treeDiff: {}, metricDiff: {}, boxDiff: {} };
  for (const name of Object.keys(old.states)) if (!candidate.states[name]) report.states.onlyInOld.push(name);
  for (const name of Object.keys(candidate.states)) if (!old.states[name]) report.states.onlyInCandidate.push(name);
  for (const [name, state] of Object.entries(old.states)) {
    const other = candidate.states[name];
    if (!other) continue;
    if (!state.tree || !state.measure) {
      if (JSON.stringify(state) !== JSON.stringify(other)) report.treeDiff[name] = 'metadata differs';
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
    diffMetrics(state.measure, other.measure, 'measure', metrics, pattern, tolerance);
    if (metrics.length) report.metricDiff[name] = metrics;
    if (['x', 'y', 'width', 'height'].some(key => !near(state.box[key], other.box[key], tolerance))) report.boxDiff[name] = { old: state.box, new: other.box };
  }
  report.summary = { treeDiff: Object.keys(report.treeDiff).length, metricDiff: Object.keys(report.metricDiff).length, boxDiff: Object.keys(report.boxDiff).length };
  return report;
}

export function comparePngDirs(oldDir, newDir, outDir, { tolerance = 0 } = {}) {
  const rows = [];
  for (const name of readdirSync(oldDir).filter(file => file.endsWith('.png')).sort()) {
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
  mkdirSync(outDir, { recursive: true });
  const geometry = existsSync(join(oldDir, 'geometry.json')) && existsSync(join(newDir, 'geometry.json')) ? diffGeometry(JSON.parse(readFileSync(join(oldDir, 'geometry.json'), 'utf8')), JSON.parse(readFileSync(join(newDir, 'geometry.json'), 'utf8')), options) : null;
  const pixels = comparePngDirs(oldDir, newDir, outDir, options);
  const summary = {
    geometry: geometry?.summary ?? null,
    states: geometry?.states ?? null,
    png: { identical: pixels.filter(row => row.result === 'IDENTICAL').length, different: pixels.filter(row => row.result.startsWith('DIFF')).length, other: pixels.filter(row => !row.result.startsWith('DIFF') && row.result !== 'IDENTICAL').length, total: pixels.length },
  };
  const report = { oldDir: resolve(oldDir), newDir: resolve(newDir), tolerance: options.tolerance ?? 0, textPattern: options.textPattern ?? null, summary, geometry, pixels };
  writeFileSync(join(outDir, 'compare.json'), JSON.stringify(report, null, 1));
  return report;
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
  const clean = report.summary.geometry && !report.summary.geometry.treeDiff && !report.summary.geometry.metricDiff && !report.summary.geometry.boxDiff && !report.summary.png.different && !report.summary.png.other;
  process.exit(clean ? 0 : 1);
}
