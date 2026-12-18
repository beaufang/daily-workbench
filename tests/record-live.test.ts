import { describe,expect,it } from 'vitest';
import { marked } from 'marked';
import { recordLiveRuns,type LiveRun } from '../src/record-live';
import { editRecordMarkdown, type MarkdownAction } from '../src/record-markdown';

function styles(text:string,kind:string){
 return recordLiveRuns(text).filter(run=>run.style.split(' ').includes('wb-md-'+kind)).map(run=>text.slice(run.from,run.to));
}
const press=(text:string,action:MarkdownAction)=>editRecordMarkdown(text,{anchor:text.length,head:text.length},action)?.text;
describe('记录输入原位预览',()=>{
 it('保留原始 UTF-16 位置，区分格式、别名、标签和转义',()=>{
  const source='🎈 **重点** *说明* ==关注== [[路径/笔记|别名]] #读书/摘记 [网页](https://example.org) \\*原样\\*';
  expect(styles(source,'strong')).toEqual(['重点']);
  expect(styles(source,'em')).toEqual(['说明']);
  expect(styles(source,'highlight')).toEqual(['关注']);
  expect(styles(source,'link')).toEqual(['别名','网页']);
  expect(styles(source,'tag')).toEqual(['#读书/摘记']);
  expect(styles(source,'syntax')).toContain('[[路径/笔记|');
 });
 it('不解释代码或嵌入中的标记，未闭合的围栏保持代码样式',()=>{
  const source='`**原样**` ![[图片.png]]\n~~~ts\n**块**\n~~~\n**可见**\n```\n**未闭合**';
  expect(styles(source,'strong')).toEqual(['可见']);
  expect(styles(source,'link')).toEqual([]);
  expect(styles(source,'code')).toEqual(['**原样**']);
  expect(styles(source,'fence')).toContain('**未闭合**');
 });
 it('重叠样式仍按原文顺序切分，缓存跨行重用后同步位置',()=>{
  const cache=new Map<string,LiveRun[]>();
  const line='- [x] **完成**';
  recordLiveRuns(line,cache);
  const text='#### 小节\n'+line+'\n'+line;
  const runs=recordLiveRuns(text,cache);
  expect(runs.every((run,index)=>run.from<run.to&&(!index||runs[index-1].to<=run.from))).toBe(true);
  expect(runs.filter(run=>run.style.includes('strong')).every(run=>run.style.includes('checked'))).toBe(true);
  expect(runs.at(-1)?.source?.end).toBe(text.length);
  recordLiveRuns('新一行',cache);
  expect(cache.has(line)).toBe(false);
 });
 it('完整的标题、引用、任务和待办状态',()=>{
  const source='#### 总结\n> 摘录\n- [ ] 计划\n  - [x] 结果';
  expect(styles(source,'heading')).toEqual(['总结']);
  expect(styles(source,'quote')).toEqual(['摘录']);
  expect(styles('> **观察** 与 *分析*','quote-prefix')).toEqual(['> ']);
  expect(styles(source,'todo')).toEqual(['- [ ]']);
  expect(styles(source,'done')).toEqual(['- [x]']);
  expect(styles('1. [x] 已做','list')).toEqual(['1.']);
 });
});
describe('多级列表',()=>{
 it('按父项实际宽度缩进并还原，渲染后仍是子列表',()=>{
  const original='10. 父项\n- 乙\n- 丙';
  const result=editRecordMarkdown(original,{anchor:original.length,head:7},'indent')!;
  expect(result.text).toBe('10. 父项\n    - 乙\n    - 丙');
  expect(marked.parse(result.text)).toContain('父项<ul>');
  expect(editRecordMarkdown(result.text,result.selection,'outdent')!.text).toBe(original);
 });
 it('新的编号子列表从一开始，空行逐级返回并续写父项',()=>{
  const child=press('9. 甲\n10. ','indent')!;
  expect(child).toBe('9. 甲\n   1. ');
  expect(press(child,'enter')).toBe('9. 甲\n10. ');
  expect(press(child,'outdent')).toBe('9. 甲\n10. ');
  const mixed='- [x] 父\n  1. 甲\n     - ';
  expect(press(mixed,'enter')).toBe('- [x] 父\n  1. 甲\n  2. ');
  expect(press(press(mixed,'enter')!,'enter')).toBe('- [x] 父\n  1. 甲\n- [ ] ');
 });
});
