import { describe, expect, it } from 'vitest';
import { recordCompletion } from '../src/record-completion';

describe('记录输入补全范围',()=>{
 it('快捷双链支持中文查询，只替换当前 @ 片段',()=>{
  expect(recordCompletion('前文 @关于',6)).toEqual({kind:'quick',start:3,end:6,query:'关于'});
  expect(recordCompletion('@',1)).toEqual({kind:'quick',start:0,end:1,query:''});
  expect(recordCompletion('(@常用',4)).toEqual({kind:'quick',start:1,end:4,query:'常用'});
 });
 it.each(['user@example.com','https://example.com/@name','\\@常用','`@常用','```\n@常用','[[笔记@常用','[[笔记| @常用','[[笔记#章节 @常用'])('非快捷双链语法不触发 @：%s',text=>expect(recordCompletion(text,text.length)?.kind).not.toBe('quick'));
 it('链接只替换光标所在片段，保留前后正文与已有闭合括号',()=>{
  const text='前文 [[示例笔记]] 后文';const cursor=text.indexOf('例');
  const token=recordCompletion(text,cursor)!;expect(token).toEqual({kind:'link',start:3,end:11,query:'示'});
  expect(text.slice(0,token.start)+'[[Notes/A]]'+text.slice(token.end)).toBe('前文 [[Notes/A]] 后文');
 });
 it('未闭合链接与嵌入只替换双括号片段',()=>{
  expect(recordCompletion('想到 [[工作 笔记',10)).toMatchObject({kind:'link',query:'工作 笔记'});
  expect(recordCompletion('![[A',4)).toEqual({kind:'link',start:1,end:4,query:'A'});
 });
 it('中文层级标签在中间插入时保留前后正文',()=>{
  const text='前文 #工作/回顾 后文';const cursor=text.indexOf('回');
  const token=recordCompletion(text,cursor)!;expect(token).toEqual({kind:'tag',start:3,end:9,query:'工作/'});
  expect(text.slice(0,token.start)+'#学习'+text.slice(token.end)).toBe('前文 #学习 后文');
 });
 it.each(['[[A#章节','[[A^block','[[A|显示文字','\\[[A','[[[A','https://example.com/#a','正文#tag','# 标题','[[A]]'])('不在非目标语法中触发：%s',text=>expect(recordCompletion(text,text.length)).toBeNull());
 it.each(['`[[A','``code ` [[A','```ts\n[[A','~~~\n#tag','```[[A'])('代码内不触发：%s',text=>expect(recordCompletion(text,text.length)).toBeNull());
 it('代码围栏关闭后恢复补全',()=>{const text='```ts\nconst x = 1\n```\n[[A';expect(recordCompletion(text,text.length)?.kind).toBe('link');});
 it('选中正文时不建议，不将相邻行接成查询',()=>{expect(recordCompletion('[[A',0,3)).toBeNull();expect(recordCompletion('[[A\nB',5)).toBeNull();});
});
