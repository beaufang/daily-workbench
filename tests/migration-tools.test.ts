import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error
import { compareCaptureDirs, decodePng, diffGeometry, diffPixels, encodePng, renderDiffImage } from '../qa/migration/Compare-Captures.mjs';
// @ts-expect-error
import { parseCliJson, readResult } from '../qa/migration/Show-Result.mjs';

function image(width:number, height:number, pixel:(x:number, y:number)=>[number, number, number, number]) {
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) Buffer.from(pixel(x, y)).copy(pixels, (y * width + x) * 4);
  return { width, height, pixels };
}
const solid = (r:number, g:number, b:number, w = 4, h = 3) => image(w, h, () => [r, g, b, 255]);

describe('迁移对比工具', () => {
  it('PNG 编码后能按字节解回，差异定位到像素并生成差异图', () => {
    const original = image(3, 2, (x, y) => [x * 40, y * 80, 120, 255]);
    expect(diffPixels(solid(1,2,3), image(4,3,()=>[1,2,3,0])).count).toBe(12);
    const decoded = decodePng(encodePng(original));
    expect([decoded.width, decoded.height, decoded.channels]).toEqual([3, 2, 4]);
    expect(Buffer.from(decoded.pixels).equals(original.pixels)).toBe(true);
    expect(diffPixels(decoded, original).count).toBe(0);
    const changed = image(3, 2, (x, y) => (x === 2 && y === 1 ? [0, 0, 0, 255] : [x * 40, y * 80, 120, 255]));
    const diff = diffPixels(original, changed);
    expect(diff.count).toBe(1);
    expect(diff.bbox).toEqual({ x0: 2, y0: 1, x1: 2, y1: 1 });
    expect(diffPixels(solid(1, 2, 3, 2, 2), solid(1, 2, 3, 3, 2)).sizeMismatch).toBe(true);
    expect(diffPixels(solid(10, 10, 10), solid(13, 10, 10), 5).count).toBe(0);
    const rendered = decodePng(renderDiffImage(original, changed, diff.mask, diff.bbox, 1, 2));
    expect([rendered.width, rendered.height]).toEqual([2 * 2 * 2 + 10, 2 * 2]);
    const marked = (2 * rendered.width + 16) * 4;
    expect([rendered.pixels[marked], rendered.pixels[marked + 1], rendered.pixels[marked + 2]]).toEqual([0, 255, 255]);
    const left = (2 * rendered.width + 2) * 4;
    expect([rendered.pixels[left], rendered.pixels[left + 1], rendered.pixels[left + 2]]).toEqual([80, 80, 120]);
  });

  it('拒绝非 PNG 与不支持的位深', () => {
    expect(() => decodePng(Buffer.from('not a png'))).toThrow();
    const depth16 = Buffer.from(encodePng(solid(0, 0, 0, 1, 1)));
    depth16[24] = 16;
    expect(() => decodePng(depth16)).toThrow();
  });

  it('几何对比归一化空 class 与空文本，按容差比较数值并支持文本归一', () => {
    const leaf = (attrs:Record<string, unknown>, text?:string) => ({ tag: 'span', attrs, text });
    const base = { box: { x: 1, y: 2, width: 10, height: 20 }, tree: [leaf({ class: '' }, '写入位置'), leaf({ class: 'wb-icon' })], measure: { shell: { rect: { x: 1, y: 2, w: 660, h: 507.001 }, classes: 'modal wb-modal-host' }, metrics: { '.wb-hint': [{ rect: { x: 1, y: 2, w: 100, h: 15.6 }, text: 'QA批添采集abc123' }] }, status: { childNodes: 0, display: 'none' } } };
    const same = JSON.parse(JSON.stringify(base));
    same.tree = [leaf({}, '写入位置'), { tag: 'span', attrs: { class: 'wb-icon' }, text: '' }];
    same.measure.shell.rect.h = 507.01;
    same.measure.metrics['.wb-hint'][0].text = 'QA批添采集zzz999';
    const report = diffGeometry({ states: { 'a-empty': base } }, { states: { 'a-empty': same } }, { textPattern: 'QA批添采集[a-z0-9]+' });
    expect(report.summary).toEqual({ treeDiff: 0, metricDiff: 0, boxDiff: 0 });
    expect(report.states).toEqual({ old: 1, candidate: 1, onlyInOld: [], onlyInCandidate: [] });
    const drifted = JSON.parse(JSON.stringify(same));
    drifted.tree[1].attrs.class = 'wb-icon is-doing';
    drifted.measure.status.childNodes = 1;
    drifted.box.height = 20.5;
    const report2 = diffGeometry({ states: { 'a-empty': base } }, { states: { 'a-empty': drifted, 'extra': base } });
    expect(report2.summary).toEqual({ treeDiff: 1, metricDiff: 1, boxDiff: 1 });
    expect(report2.states.onlyInCandidate).toEqual(['extra']);
    expect(report2.treeDiff['a-empty']).toContain('is-doing');
    const meta = diffGeometry({ states: { note: { submitHeight: 34 } } }, { states: { note: { submitHeight: 34 }, note2: { submitHeight: 35 } } });
    expect(meta.summary.treeDiff).toBe(0);
    expect(diffGeometry({ states: { note: { submitHeight: 34 } } }, { states: { note: { submitHeight: 35 } } }).treeDiff.note).toBe('metadata differs');
    expect(report2.metricDiff['a-empty']).toContain('measure.status.childNodes: 0 -> 1');
  });

  it('对两个采集目录写出 compare.json 与差异图，并汇总像素结论', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-compare-'));
    const oldDir = join(root, 'old');
    const newDir = join(root, 'new');
    const out = join(root, 'out');
    for (const dir of [oldDir, newDir]) {
      mkdirSync(dir);
      writeFileSync(join(dir, 'geometry.json'), JSON.stringify({ states: { 'x-ready': { box: { x: 0, y: 0, width: 2, height: 2 }, tree: [], measure: {} } } }));
    }
    writeFileSync(join(oldDir, 'x-ready.png'), encodePng(solid(0, 0, 0)));
    writeFileSync(join(newDir, 'x-ready.png'), encodePng(image(4, 3, (x, y) => (x === 1 && y === 1 ? [255, 0, 0, 255] : [0, 0, 0, 255]))));
    writeFileSync(join(newDir, 'z-new.png'), encodePng(solid(0, 0, 0)));
    writeFileSync(join(oldDir, 'only-old.png'), encodePng(solid(9, 9, 9)));
    const report = compareCaptureDirs(oldDir, newDir, out);
    expect(existsSync(join(out, 'compare.json'))).toBe(true);
    expect(existsSync(join(out, 'x-ready.diff.png'))).toBe(true);
    expect(report.summary.png).toEqual({ identical: 0, different: 1, other: 2, total: 3, review: 0, reviewDifferent: 0 });
    expect(report.summary.geometry).toEqual({ treeDiff: 0, metricDiff: 0, boxDiff: 0 });
    const saved = JSON.parse(readFileSync(join(out, 'compare.json'), 'utf8'));
    expect(saved.pixels.map((row: { name: string; result: string }) => [row.name, row.result])).toEqual([['only-old.png', 'MISSING'], ['x-ready.png', expect.stringContaining('DIFF 1 bbox 1,1-1,1')], ['z-new.png','EXTRA']]);
  });

  it('即使 PNG 相同，缺状态、空采集、层级或叶文本变化也不能通过', () => {
    const root = mkdtempSync(join(tmpdir(), 'wb-states-'));
    const a = join(root,'a'), b = join(root,'b'), out = join(root,'out');
    const capture = { box:{x:0,y:0,width:4,height:3}, tree:[{tag:'span',text:'添加'}], measure:{} };
    const save = (dir:string,states:object) => writeFileSync(join(dir,'geometry.json'),JSON.stringify({states}));
    let last: ReturnType<typeof compareCaptureDirs> | undefined;
    const compare = () => {
      last = compareCaptureDirs(a,b,out);
      return readResult(join(out,'compare.json')).ok;
    };
    for (const dir of [a,b]) { mkdirSync(dir); save(dir,{}); }
    expect(compare()).toBe(false);
    for (const dir of [a,b]) save(dir,{open:capture});
    expect(compare()).toBe(false);
    for (const dir of [a,b]) writeFileSync(join(dir,'open.png'),encodePng(solid(1,2,3)));
    expect(compare()).toBe(true);
    writeFileSync(join(a,'open-full.png'),encodePng(solid(1,2,3)));
    writeFileSync(join(b,'open-full.png'),encodePng(solid(9,9,9)));
    expect(compare()).toBe(true);
    expect(last?.summary.png).toMatchObject({ identical: 1, different: 0, other: 0, total: 1, review: 1, reviewDifferent: 1 });
    save(b,{open:capture,scroll:{needed:true}});
    expect(compare()).toBe(false);
    save(b,{open:{...capture,box:{...capture.box,y:1}}});
    expect(compare()).toBe(false);
    save(b,{open:{...capture,tree:[{tag:'span',text:'提交'}]}});
    expect(compare()).toBe(false);
    save(a,{open:{...capture,tree:[{tag:'div',children:capture.tree}]}});
    save(b,{open:{...capture,tree:[{tag:'div'},...capture.tree]}});
    expect(compare()).toBe(false);
  });

  it('结果打印器解析 CLI 原始输出、套件与失败文件', () => {
    expect(parseCliJson('noise\n=> {\n  "passed": 3,\n  "results": ["甲"]\n}\n')).toEqual({ passed: 3, results: ['甲'] });
    expect(() => parseCliJson('nothing here')).toThrow('没有 JSON');
    const root = mkdtempSync(join(tmpdir(), 'wb-show-'));
    writeFileSync(join(root, 'a.js.result.txt'), '\n=> {\n  "passed": 16,\n  "results": ["甲", "乙"],\n  "access": { "calls": 3, "sourceReads": 1, "blocked": 0, "broadEnumeration": 0, "renders": 2 }\n}\n');
    writeFileSync(join(root, 'b.js.result.txt'), '\n=> {\n  "error": "Timeout: tap",\n  "stack": "Error: Timeout\\n    at x"\n}\n');
    writeFileSync(join(root, 'suite.json'), JSON.stringify({ status: 'passed', releaseReady: true, assertions: 10, skipped: [], results: [{ script: 'a.js', status: 'passed' }, { script: 'b.js', status: 'failed' }], build: { commit: '0123456789abcdef' } }));
    const ok = readResult(join(root, 'a.js.result.txt'));
    expect(ok.ok).toBe(true);
    expect(ok.summary).toContain('passed: 16');
    expect(ok.labels).toEqual(['甲', '乙']);
    const bad = readResult(join(root, 'b.js.result.txt'));
    expect(bad.ok).toBe(false);
    expect(bad.summary).toContain('Timeout: tap');
    const suite = readResult(join(root, 'suite.json'));
    expect(suite.ok).toBe(false);
    expect(suite.summary).toContain('commit: 0123456');
    expect(suite.summary).toContain('failed: b.js');
    expect(readResult(join(root, 'missing.result.txt')).ok).toBe(false);
  });
});
