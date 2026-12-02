import { describe, it, expect } from 'vitest';
import { demoteEmbeds, extractImageEmbeds, internalLinkLabel, recordLinkTarget } from '../src/record-render';

describe('记录 Markdown 渲染准备',()=>{
 it('媒体嵌入降级为普通链接',()=>{
  expect(demoteEmbeds('看 ![[Notes/A]] 与 ![封面](https://example.com/x.png)')).toBe('看 [[Notes/A]] 与 [封面](https://example.com/x.png)');
  expect(demoteEmbeds('![[Notes/A|别名]]')).toBe('[[Notes/A|别名]]');
  expect(demoteEmbeds('普通文本 !没有嵌入')).toBe('普通文本 !没有嵌入');
 });
 it('围栏代码内的字面文本保持原样',()=>{
  expect(demoteEmbeds('```\n![[Notes/A]]\n![封面](https://example.com/x.png)\n```')).toBe('```\n![[Notes/A]]\n![封面](https://example.com/x.png)\n```');
  expect(demoteEmbeds('~~~md\n![[备注]]\n~~~')).toBe('~~~md\n![[备注]]\n~~~');
  expect(demoteEmbeds('````\n```\n![[inside]]\n```\n````')).toBe('````\n```\n![[inside]]\n```\n````');
 });
 it('判断不清的围栏不算代码：info 含反引号、缩进过深时仍降级',()=>{
  expect(demoteEmbeds('```a`b\n![[Notes/A]]\n```')).toBe('```a`b\n[[Notes/A]]\n```');
  expect(demoteEmbeds('    ```\n    ![[Notes/A]]\n    ```')).toBe('    ```\n    [[Notes/A]]\n    ```');
 });
 it('链接分类：http(s) 可点、带凭据或非网址不可点、内部链接交给范围校验',()=>{
  expect(recordLinkTarget('https://example.com/a',false,()=>null)).toEqual({kind:'url',path:'https://example.com/a'});
  expect(recordLinkTarget('http://example.com/',false,()=>null)).toEqual({kind:'url',path:'http://example.com/'});
  expect(recordLinkTarget('https://user:pass@example.com/',false,()=>null)).toBeNull();
  expect(recordLinkTarget('mailto:a@b.c',false,()=>null)).toBeNull();
  expect(recordLinkTarget('file:///etc/hosts',false,()=>null)).toBeNull();
  expect(recordLinkTarget('javascript:alert(1)',false,()=>null)).toBeNull();
  expect(recordLinkTarget('Notes/A',false,()=>null)).toBeNull();
  expect(recordLinkTarget('Notes%20A',true,raw=>raw==='Notes A'?{kind:'note',path:'Notes A.md'}:null)).toEqual({kind:'note',path:'Notes A.md'});
  expect(recordLinkTarget('Notes/A',true,()=>null)).toBeNull();
  expect(recordLinkTarget('',true,()=>null)).toBeNull();
 });
 it('无别名双链显示主名、带别名保持别名，与 Obsidian 阅读视图一致',()=>{
  expect(internalLinkLabel('Daily/2026-10-02','Daily/2026-10-02','Daily/2026-10-02.md')).toBe('2026-10-02');
  expect(internalLinkLabel('Daily/2026-10-02#记录','Daily/2026-10-02#记录','Daily/2026-10-02.md','记录')).toBe('2026-10-02 > 记录');
  expect(internalLinkLabel('2026-10-02','2026-10-02','Daily/2026-10-02.md')).toBe('2026-10-02');
  expect(internalLinkLabel('Daily/2026-10-02','昨天','Daily/2026-10-02.md')).toBe('昨天');
  expect(internalLinkLabel('Notes/Workbench/示例笔记','Notes/Workbench/示例笔记','Notes/Workbench/示例笔记.md')).toBe('示例笔记');
 });
 it('图片嵌入替换为令牌并按序收集：wikilink、别名与本地 Markdown 图片，外链与笔记嵌入不动',()=>{
  const result=extractImageEmbeds('报错 ![[Attachments/a.png]] 与 ![[b.jpg|截图]] 以及 ![本地](Attachments/c.webp) 还有 ![外链](https://example.com/x.png) 和 ![[Notes/A]]');
  expect(result.images).toEqual(['Attachments/a.png','b.jpg','Attachments/c.webp']);
  expect(result.text).toContain('\uE0000\uE001');
  expect(result.text).toContain('\uE0001\uE001');
  expect(result.text).toContain('\uE0002\uE001');
  expect(result.text).toContain('![外链](https://example.com/x.png)');
  expect(result.text).toContain('![[Notes/A]]');
 });
 it('代码块内的图片嵌入不提取',()=>{
  const result=extractImageEmbeds('```\n![[Attachments/a.png]]\n```');
  expect(result.images).toEqual([]);
  expect(result.text).toContain('![[Attachments/a.png]]');
 });
 it('Markdown 图片的 URL 编码路径解码后识别',()=>{
  const result=extractImageEmbeds('![会 议](Attachments/%E4%BC%9A%E8%AE%AE.png)');
  expect(result.images).toEqual(['Attachments/会议.png']);
 });
});
