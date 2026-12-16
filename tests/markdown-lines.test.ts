import { describe, it, expect } from 'vitest';
import { markdownLines, stripProseNoise } from '../src/markdown';
import { markdownProse, markdownTags, recordProseTokens, wikiLinks } from '../src/markdown-tokens';
import { scanWorkbench } from '../src/workbench/parse';

const body=(tag:string)=>'---\ntags: [daily]\n---\n## 记录\n- 09:00 记录 '+tag+'\n\n```md\n# 不算标题 '+tag+'\n```\n\n## 工作台\n\n### 工作\n- [ ] 任务 '+tag+' <!-- wb:id=wb-'+tag+' -->\n  > 备注 '+tag+'\n  - [ ] 子任务 '+tag+' <!-- wb:id=wb-step-'+tag+' -->\n';
const read=(tag:string)=>markdownLines(body(tag)).map(line=>[line.line,line.text,line.start,line.end,line.active,line.heading?.level,line.heading?.text]);

describe('正文行解析复用契约',()=>{
 it('换一段正文后不返回上一段的行位置，回到原正文仍与首次一致',()=>{
  read('a');read('b');const again=read('a');
  expect(again).toEqual(read('a'));
  expect(again).not.toEqual(read('b'));
 });
 it('重复解析同一段正文得到同一份行位置',()=>{
  const text=body('c');
  expect(markdownLines(text)).toBe(markdownLines(text));
  expect(markdownLines(text)).not.toBe(markdownLines(body('d')));
 });
 it('frontmatter、围栏与注释里的伪标题不被当作标题',()=>{
  const rows=markdownLines(body('e')).filter(line=>line.heading);
  expect(rows.map(line=>line.heading!.text)).toEqual(['记录','工作台','工作']);
 });
 it('连续扫描不同正文时清单解析不串味',()=>{
  const one=scanWorkbench(body('f'),'Daily/2026-10-17.md');scanWorkbench(body('g'),'Daily/2026-10-17.md');const again=scanWorkbench(body('f'),'Daily/2026-10-17.md');
  expect(again.items.map(row=>[row.id,row.text])).toEqual(one.items.map(row=>[row.id,row.text]));
  expect(again.items[0].children.map(step=>step.id)).toEqual(['wb-step-f']);
 });
 it('markdownProse 快路径与完整行扫描语义一致，recordProseTokens 单次提取标签与双链',()=>{
  const slow=(text:string)=>stripProseNoise(markdownLines(text).map(line=>line.active?line.text:'').join('\n'));
  const samples=[
   'plain note [[Page|Alias]] #topic',
   'trailing newline #tag\n',
   'two lines\nsecond line [[B]]\n\n',
   '   three spaces #ok',
   '    indented #skip',
   '\u3000\u3000\u3000\u3000fullwidth indent #skip',
   '---\ntitle: fm\n---\nbody #yes',
   'inline `code #no [[Nope]]` #yes [[Yes]]',
   '<!-- hidden #no [[Nope]] --> visible #ok',
   '%% obsidian #no %% visible [[A]]',
   'crlf line #a\r\nsecond [[B]]\r\n'
  ];
  for(const s of samples)expect(markdownProse(s)).toBe(slow(s));
  for(const s of samples){
   expect(recordProseTokens(s)).toEqual({tags:markdownTags(s),links:wikiLinks(s)});
  }
 });
 it('wikiLinks 零正则扫描处理嵌套括号、转义、多竖线、嵌入与换行边界',()=>{
  expect(wikiLinks('[[[a]]')).toEqual([{target:'a',label:'',heading:undefined}]);
  expect(wikiLinks('[[foo [[bar]]')).toEqual([{target:'bar',label:'',heading:undefined}]);
  expect(wikiLinks('[[a|b|c]]')).toEqual([{target:'a',label:'b',heading:undefined}]);
  expect(wikiLinks('![[img.png]] \\[[esc]] [[a\nb]] [[ok#H|L]]')).toEqual([{target:'ok#H',label:'L',heading:'H'}]);
 });
});
