import { describe, expect, it } from 'vitest';
import { normalizeRecordStudioState, normalizeStudioTopic, recordMetrics, recordStudioTitle, topicPrefix } from '../src/record-studio-state';

describe('独立写作标签页纯状态模块',()=>{
 it('状态归一化保留合法草稿、话题、模式、绑定条目与会话记录，过滤越界路径与损坏数据',()=>{
  expect(normalizeRecordStudioState(null)).toEqual({text:'',attachments:[],mode:'continuous'});
  const entry={path:'Daily/2026-10-15.md',date:'2026-10-15',time:'14:20:00',heading:'14:20:00',text:'原文',line:1,lastLine:2,version:'### 14:20:00\n原文'};
  const restored=normalizeRecordStudioState({
   text:'草稿 ![[Attachments/a.png]]',
   attachments:['Attachments/a.png','Attachments/unused.png'],
   mode:'stream',
   topic:'  #项目复盘 \n ',
   entry,
   preview:true,
   sessionLog:[
    {path:'Daily/2026-10-15.md',date:'2026-10-15',time:'14:20',heading:'14:20',excerpt:'摘要一条',line:1,lastLine:2},
    {path:'Private/secret.md',date:'2026-10-15',time:'14:25',heading:'14:25',excerpt:'越权'},
   ],
  },path=>!path.startsWith('Private/'));
  expect(restored).toEqual({
   text:'草稿 ![[Attachments/a.png]]',
   attachments:['Attachments/a.png'],
   mode:'stream',
   topic:'#项目复盘',
   entry,
   preview:true,
   sessionLog:[{path:'Daily/2026-10-15.md',date:'2026-10-15',time:'14:20',heading:'14:20',excerpt:'摘要一条',line:1,lastLine:2}],
  });
  const blocked=normalizeRecordStudioState({text:'草稿',entry:{...entry,path:'Private/2026-10-15.md'}},path=>!path.startsWith('Private/'));
  expect(blocked.entry).toBeUndefined();
 });
 it('标签页标题在隐私模式下强制脱敏，非隐私下按话题、首行、时间戳依次推导',()=>{
  expect(recordStudioTitle({text:'私密想法',topic:'#私密项目'},true)).toBe('专注记录');
  expect(recordStudioTitle({text:'正文',topic:'[[系统架构设计文档|架构评审]]'},false)).toBe('架构评审');
  expect(recordStudioTitle({text:'#### 这是一段超过十四个字的长文首行标题测试'},false)).toBe('这是一段超过十四个字的长文首…');
  expect(recordStudioTitle({text:'',entry:{path:'Daily/2026-10-15.md',date:'2026-10-15',time:'09:30:00',heading:'09:30:00',text:'',line:1,lastLine:1,version:''}},false)).toBe('记录 · 10-15 09:30');
  expect(recordStudioTitle({text:''},false)).toBe('专注记录');
 });
 it('字数段数与话题前缀计算准确',()=>{
  expect(recordMetrics('')).toEqual({chars:0,paragraphs:0});
  expect(recordMetrics('   \n\n  ')).toEqual({chars:0,paragraphs:0});
  expect(recordMetrics('第一段 hello\n续行\n\n第二段')).toEqual({chars:13,paragraphs:2});
  expect(normalizeStudioTopic('  [[笔记A]]\n  ')).toBe('[[笔记A]]');
  expect(topicPrefix('#工作')).toBe('#工作 ');
  expect(topicPrefix('')).toBe('');
 });
});
