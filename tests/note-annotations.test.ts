import { describe, it, expect } from 'vitest';
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';
import { CaptureService } from '../src/capture-service';
import { RecordService, parseAnnotationLink, scanRecords } from '../src/record-service';
import {
 QUOTE_MAX_LENGTH,
 annotationChoices,
 buildNoteAnnotationDigest,
 formatAnnotationDigestMarkdown,
 replaceAnnotationComment,
 prepareNoteSource,
 withQuoteKind,
 extractReadingSelectionContext,
 extractSelectionContext,
 formatQuoteMetaComment,
 locateAnnotationInNote,
 parseNoteAnnotation,
 parseQuoteMetaComment,
 projectMarkdown,
 sanitizeQuoteForRecord,
 sortLocatedAnnotations,
 stripHighlightMarks,
} from '../src/note-annotations';

function fixture(initial:Record<string,string>={}) {
 const files={...initial};
 const folders=new Set(['Daily','Notes','Private']);
 const store:SafeStore={
  async children(path){
   return path
    ?Object.keys(files).filter(x=>x.startsWith(path+'/')).map(p=>({path:p,folder:false,mtime:0}))
    :[...folders].filter(f=>!f.includes('/')).map(f=>({path:f,folder:true}));
  },
  async stat(path){
   return folders.has(path)?{path,folder:true}:path in files?{path,folder:false,mtime:0}:null;
  },
  async metadata(){return {};},
  async read(path){if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){if(!(path in files))throw Error('missing');return files[path]=transform(files[path]);},
  async create(path,text){if(path in files)throw Error('exists');files[path]=text;},
  async mkdir(path){folders.add(path);},
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 let now=new Date('2026-12-09T14:20:00Z');
 const isDaily=(relative:string)=>relative.endsWith('.md')&&/^\d{4}-\d{2}-\d{2}\.md$/.test(relative);
 const capture=new CaptureService(data,{
  now:()=>now,
  format:(parts)=>`${parts.year}-${parts.month}-${parts.day}`,
  daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'}),
 });
 const records=new RecordService(data,capture,{
  isDaily,
  date:(relative)=>relative.slice(0,-3),
 });
 const isDailyPath=(path:string)=>path.startsWith('Daily/')&&isDaily(path.slice('Daily/'.length));
 return {data,files,settings,capture,records,isDailyPath,setNow:(d:Date)=>{now=d;}};
}

describe('文章批注：引文清洗、高亮剥离与元数据编解码',()=>{
 it('stripHighlightMarks 剥离成对高亮标记，保留代码中的 == 与转义',()=>{
  expect(stripHighlightMarks('先看 ==核心机制== 再看 ==边界条件==')).toBe('先看 核心机制 再看 边界条件');
  expect(stripHighlightMarks('代码 `a == b` 与正文 ==重点== 共存')).toBe('代码 `a == b` 与正文 重点 共存');
  expect(stripHighlightMarks('```ts\nconst x = a == b;\n```\n==正文==')).toBe('```ts\nconst x = a == b;\n```\n正文');
 });

 it('sanitizeQuoteForRecord 清洗空行并截断超长引文且保留尾部指纹',()=>{
  const short=sanitizeQuoteForRecord('\n  ==第一句==  \n  第二句  \n\n');
  expect(short).toEqual({quote:'第一句\n  第二句',truncated:false});

  const longInput='前导段落 '.repeat(130)+'核心关键词在中间'+' 结尾指纹段落在这里结束。';
  const truncated=sanitizeQuoteForRecord(longInput);
  expect(truncated.truncated).toBe(true);
  expect(truncated.quote.length).toBeLessThanOrEqual(QUOTE_MAX_LENGTH);
  expect(truncated.quote.endsWith('…')).toBe(true);
  expect(truncated.endTail).toContain('结尾指纹段落在这里结束');
 });

 it('formatQuoteMetaComment / parseQuoteMetaComment 安全转义 -- 与引号并无损往返',()=>{
  const meta={pre:'前面有 -- 连字符和 "引号"',suf:'后面也有\\反斜杠',end:'结尾文本'};
  const comment=formatQuoteMetaComment(meta);
  expect(comment.startsWith('<!-- wb:quote ')).toBe(true);
  expect(comment.endsWith(' -->')).toBe(true);
  expect(comment.slice(4,-3)).not.toContain('-->');
  expect(parseQuoteMetaComment(comment)).toEqual(meta);
  expect(formatQuoteMetaComment({})).toBe('');
 });
});

describe('文章批注：去标记投影与三层锚定引擎',()=>{
 it('projectMarkdown 忽略高亮/粗体/链接语法并保持精准字符偏移映射',()=>{
  const source=[
   '---',
   'title: 测试',
   '---',
   '## 核心原理',
   '我们关注 ==**关键**概念== 以及 [[目标笔记|显示别名]] 和 [外链](https://example.com)。',
  ].join('\n');
  const proj=projectMarkdown(source);
  expect(proj.text).toBe('核心原理 我们关注 关键概念 以及 显示别名 和 外链。');
  const idx=proj.text.indexOf('关键概念');
  const rawFrom=proj.map[idx];
  const rawTo=proj.endMap[idx+'关键概念'.length-1];
  expect(source.slice(rawFrom,rawTo)).toBe('关键**概念');
 });

 it('projectMarkdown 剥离引用内标题/列表/任务前缀并保留中缀乘号与含括号链接文本',()=>{
  const source=[
   '> ## 引用标题',
   '> - [x] 已完成任务',
   '1. 计算 2 * 3 等于 6',
   '参阅 [Rust 语言](https://en.wikipedia.org/wiki/Rust_(programming_language)) 说明',
  ].join('\n');
  const proj=projectMarkdown(source);
  expect(proj.text).toBe('引用标题 已完成任务 计算 2 * 3 等于 6 参阅 Rust 语言 说明');
 });

 it('L1 精确锚定：章节限定 + 上下文 pre/suf 消歧多处重复句',async()=>{
  const article=[
   '# 文章',
   '## 第一节',
   '第一段铺垫。这是一句重复的话。第一段收尾。',
   '## 第二节',
   '第二段前文上下文。这是一句重复的话。第二段后文细节。',
   '另一句铺垫。这是一句重复的话。第三处收尾。',
  ].join('\n');
  const f=fixture({'Notes/文章.md':article});
  const targetOffset=article.indexOf('这是一句重复的话',article.indexOf('第二段前文'));
  const ctx=extractSelectionContext(article,targetOffset,targetOffset+'这是一句重复的话'.length)!;
  expect(ctx.heading).toBe('第二节');
  expect(ctx.quoteMeta?.pre).toContain('第二段前文上下文');
  expect(ctx.quoteMeta?.suf).toContain('第二段后文细节');

  const written=await f.records.annotateNote({
   notePath:'Notes/文章.md',
   heading:ctx.heading,
   quote:ctx.quote,
   comment:'针对第二节这句的思考',
   quoteMeta:ctx.quoteMeta,
  });
  const ann=parseNoteAnnotation(written.row,f.data,f.isDailyPath)!;
  const located=locateAnnotationInNote(article,ann);
  expect(located.confidence).toBe('exact');
  expect(located.from).toBe(targetOffset);
  expect(located.to).toBe(targetOffset+'这是一句重复的话'.length);
 });

 it('正交共存：先高亮后批注 与 先批注后高亮 均可精准锚定且原文零修改',async()=>{
  const original='# 笔记\n## 段落\n作者提出一个重要观点，值得深入思考。\n';
  const f=fixture({'Notes/长文.md':original});
  const start=original.indexOf('重要观点，值得深入思考');
  const end=start+'重要观点，值得深入思考'.length;
  const ctx=extractSelectionContext(original,start,end)!;
  const written=await f.records.annotateNote({
   notePath:'Notes/长文.md',
   heading:ctx.heading,
   quote:ctx.quote,
   comment:'先批注的想法',
   quoteMeta:ctx.quoteMeta,
  });
  expect(f.files['Notes/长文.md']).toBe(original);

  const highlightedLater='# 笔记\n## 段落\n作者提出一个==重要观点==，值得==深入思考==。\n';
  const ann=parseNoteAnnotation(written.row,f.data,f.isDailyPath)!;
  const locAfter=locateAnnotationInNote(highlightedLater,ann);
  expect(locAfter.confidence).toBe('exact');
  expect(highlightedLater.slice(locAfter.from!,locAfter.to!)).toBe('重要观点==，值得==深入思考');

  const preCtx=extractSelectionContext(highlightedLater,highlightedLater.indexOf('==重要观点'),highlightedLater.indexOf('。'))!;
  expect(preCtx.quote).toBe('重要观点，值得深入思考');
 });

 it('超长引文截断时通过 end 尾段指纹还原完整高亮区间',async()=>{
  const longPara='这是一段非常长的技术分析内容，讨论异步状态机与并发控制细节。'.repeat(25)+'最后这段结论非常关键。';
  const article='# 长文\n## 细节\n'+longPara+'\n';
  const f=fixture({'Notes/超长.md':article});
  const from=article.indexOf('这是一段');
  const to=article.indexOf('最后这段结论非常关键。')+'最后这段结论非常关键。'.length;
  const ctx=extractSelectionContext(article,from,to)!;
  expect(ctx.quote.endsWith('…')).toBe(true);
  expect(ctx.quoteMeta?.end).toContain('最后这段结论非常关键');

  const written=await f.records.annotateNote({
   notePath:'Notes/超长.md',
   heading:ctx.heading,
   quote:ctx.quote,
   comment:'整段批注',
   quoteMeta:ctx.quoteMeta,
  });
  const ann=parseNoteAnnotation(written.row,f.data,f.isDailyPath)!;
  const located=locateAnnotationInNote(article,ann);
  expect(located.confidence).toBe('exact');
  expect(located.from).toBe(from);
  expect(located.to).toBe(to);
 });

 it('L2 与 L3 降级：改标题/微调错字走 fuzzy，整段删除走 section/orphaned',()=>{
  const baseAnn={
   row:{path:'Daily/2026-12-09.md',date:'2026-12-09',time:'14:20:00',heading:'14:20:00',text:'',line:1,lastLine:5,version:'v'},
   notePath:'Notes/演进.md',
   heading:'旧小节名',
   rawLink:'演进#旧小节名',
   quote:'异步渲染管线需要把变更收集和 DOM 提交拆开处理。',
   comment:'批注说明',
  };

  const movedAndTweaked='# 演进\n## 新小节名\n异步渲染管线需要把状态变更收集与 DOM 提交拆开处理。\n';
  const fuzzy=locateAnnotationInNote(movedAndTweaked,baseAnn);
  expect(fuzzy.confidence).toBe('fuzzy');
  expect(movedAndTweaked.slice(fuzzy.from!,fuzzy.to!)).toContain('异步渲染管线');

  const sectionOnly='# 演进\n## 旧小节名\n这一节已经全部重写为新内容。\n';
  const secLoc=locateAnnotationInNote(sectionOnly,baseAnn);
  expect(secLoc.confidence).toBe('section');
  expect(secLoc.line).toBe(1);

  const orphaned='# 演进\n## 其他\n完全无关的内容。\n';
  const orpLoc=locateAnnotationInNote(orphaned,baseAnn);
  expect(orpLoc.confidence).toBe('orphaned');
 });

 it('阅读模式选区反查可正确识别小节与重复文本上下文',()=>{
  const article='# 文档\n## 第一章\n前文提示。这是重复句子。\n## 第二章\n另外的前文。这是重复句子。\n';
  const ctx=extractReadingSelectionContext(article,'这是重复句子','第二章');
  expect(ctx?.heading).toBe('第二章');
  expect(ctx?.quoteMeta?.pre).toContain('另外的前文');
 });
});

describe('文章批注：日记写回、元数据保活、解析隔离与排序',()=>{
 it('唯一引文不生成多余 wb:quote 注释；校验拒绝空引文与排除目录',async()=>{
  const article='# 读后感\n## 观点\n这是一个独一无二且足够长的句子，不需要上下文指纹。\n';
  const f=fixture({'Notes/读后感.md':article,'Private/secret.md':'秘密内容'});
  const from=article.indexOf('这是一个独一无二');
  const to=article.indexOf('。')+1;
  const ctx=extractSelectionContext(article,from,to)!;
  expect(ctx.quoteMeta).toBeUndefined();

  await expect(f.records.annotateNote({
   notePath:'Notes/读后感.md',heading:ctx.heading,quote:'   ',comment:'',
  })).rejects.toThrow('引文内容不能为空');

  await expect(f.records.annotateNote({
   notePath:'Private/secret.md',quote:'秘密',comment:'不允许',
  })).rejects.toMatchObject({code:'forbidden'});

  await expect(f.records.annotateNote({
   notePath:'Daily/2026-12-09.md',quote:'日记',comment:'不允许对日记本身做文章批注',
  })).rejects.toMatchObject({code:'forbidden'});

  const res=await f.records.annotateNote({
   notePath:'Notes/读后感.md',heading:ctx.heading,quote:ctx.quote,comment:'很受启发 #阅读',quoteMeta:ctx.quoteMeta,
  });
  expect(f.files['Notes/读后感.md']).toBe(article);
  expect(f.files['Daily/2026-12-09.md']).not.toContain('<!-- wb:quote');
  expect(res.text).toBe('[[读后感#观点]]\n> 这是一个独一无二且足够长的句子，不需要上下文指纹。\n\n很受启发 #阅读');
  expect(parseAnnotationLink(res.text)).toBeUndefined();

  await f.data.ensureLinkCandidates();
  const parsed=parseNoteAnnotation(res.row,f.data,f.isDailyPath)!;
  expect(parsed).toMatchObject({
   notePath:'Notes/读后感.md',
   heading:'观点',
   quote:'这是一个独一无二且足够长的句子，不需要上下文指纹。',
   comment:'很受启发 #阅读',
  });

  await res.undo();
  expect(f.files['Daily/2026-12-09.md']).toBe('');
 });

 it('仅有引文的文章批注可写回、锚定并撤销，保留指纹元数据',async()=>{
  const quote='这是重复的引文';
  const article='第一处：'+quote+'。\n第二处：'+quote+'。\n';
  const f=fixture({'Notes/引文.md':article});
  const start=article.lastIndexOf(quote);
  const ctx=extractSelectionContext(article,start,start+quote.length)!;
  const written=await f.records.annotateNote({notePath:'Notes/引文.md',quote,comment:' \t\n ',quoteMeta:ctx.quoteMeta});
  expect(written.row.text).toBe('[[引文]]\n> '+quote);
  const ann=parseNoteAnnotation(written.row,f.data,f.isDailyPath)!;
  expect(ann).toMatchObject({quote,comment:'',quoteMeta:ctx.quoteMeta});
  expect(locateAnnotationInNote(article,ann)).toMatchObject({confidence:'exact',from:start});
  expect(f.files['Notes/引文.md']).toBe(article);
  await written.undo();
  expect(f.files['Daily/2026-12-09.md']).toBe('');
 });

 it('引用含标题行时加 > 前缀不切断记录块，且 edit / star / distill 均保留 wb:quote 元数据',async()=>{
  const article='# 测试\n## A\n短句\n## B\n短句\n';
  const f=fixture({'Notes/测试.md':article});
  const quoteWithHeading='## 内部标题\n短句';
  const written=await f.records.annotateNote({
   notePath:'Notes/测试.md',
   heading:'B',
   quote:quoteWithHeading,
   comment:'初始想法',
   quoteMeta:{pre:'B',suf:'末尾'},
  });
  const dailyText=f.files['Daily/2026-12-09.md'];
  expect(dailyText).toContain('> ## 内部标题\n> 短句');
  expect(dailyText).toContain('<!-- wb:quote pre="B" suf="末尾" -->');

  const starred=await f.records.setStarred(written.row,true);
  expect(starred.row.quoteMeta).toEqual({pre:'B',suf:'末尾'});
  const edited=await f.records.edit(starred.row,{text:starred.row.text.replace('初始想法','修改后的批注')});
  expect(edited.quoteMeta).toEqual({pre:'B',suf:'末尾'});
  expect(edited.starred).toBe(true);
  const distilled=await f.records.markDistilled(edited,'Notes/沉淀笔记');
  expect(distilled.row.quoteMeta).toEqual({pre:'B',suf:'末尾'});
  const rows=scanRecords(f.files['Daily/2026-12-09.md'],'Daily/2026-12-09.md','2026-12-09');
  expect(rows).toHaveLength(1);
  expect(rows[0].text).toContain('修改后的批注');
 });

 it('sortLocatedAnnotations 按原文顺序与时间倒序正确排序',()=>{
  const make=(date:string,time:string,confidence:'exact'|'fuzzy'|'section'|'orphaned',from?:number,line?:number)=>({
   annotation:{
    row:{path:`Daily/${date}.md`,date,time,heading:time,text:'',line:1,lastLine:4,version:time},
    notePath:'Notes/A.md',
    rawLink:'A',
    quote:'q',
    comment:'c',
   },
   confidence,
   from,
   line,
  });
  const list=[
   make('2026-12-09','10:00:00','exact',300,10),
   make('2026-12-08','09:00:00','orphaned'),
   make('2026-12-09','11:00:00','exact',50,2),
   make('2026-12-07','08:00:00','section',undefined,15),
  ];
  expect(sortLocatedAnnotations(list,'document').map(x=>x.annotation.row.time)).toEqual(['11:00:00','10:00:00','08:00:00','09:00:00']);
  expect(sortLocatedAnnotations(list,'recent').map(x=>x.annotation.row.date+' '+x.annotation.row.time)).toEqual([
   '2026-12-09 11:00:00',
   '2026-12-09 10:00:00',
   '2026-12-08 09:00:00',
   '2026-12-07 08:00:00',
  ]);
 });
});

describe('修改已保存的批注范围',()=>{
 it('跨小节重选重复文字、更新锚点，保留时间与其他元数据，支持撤销',async()=>{
  const notePath='Notes/阅读.md',source='## 概念\n最初的观点\n## 应用\n甲方 重点 第一处，乙方 ==重点== 第二处。';
  const {data,files,records,isDailyPath}=fixture({[notePath]:source});
  const {row}=await records.annotateNote({notePath,heading:'概念',quote:'最初的观点',comment:'思考\n\n#标签'});
  const starred=await records.setStarred(row,true);
  const original=(await records.markDistilled(starred.row,'资料')).row;
  const before=files[row.path];
  await data.ensureLinkCandidates();
  const ann=parseNoteAnnotation(original,data,isDailyPath)!;
  const from=projectMarkdown(source).text.lastIndexOf('重点');
  let undo:(()=>Promise<void>)|undefined;
  const updated=await records.adjustAnnotation(ann,source,from,from+2,fn=>{undo=fn;});
  expect(updated).toMatchObject({time:row.time,starred:true,distilled:['资料']});
  const next=parseNoteAnnotation(updated,data,isDailyPath)!;
  expect(next).toMatchObject({heading:'应用',quote:'重点',comment:ann.comment});
  expect(locateAnnotationInNote(source,next).from).toBe(source.lastIndexOf('重点'));
  expect(files[notePath]).toBe(source);
  await expect(records.adjustAnnotation(ann,source,from,from+2)).rejects.toThrow();
  await undo!();
  expect(files[row.path]).toBe(before);
 });
 it('扩大到刚刚超过截断上限时仍然定位到完整尾部',async()=>{
  const source='首句'+'读'.repeat(590)+'一二三四五六七八九十。';
  const notePath='Notes/长文.md';
  const {data,records,isDailyPath}=fixture({[notePath]:source});
  const {row}=await records.annotateNote({notePath,quote:'首句',comment:''});
  await data.ensureLinkCandidates();
  const updated=await records.adjustAnnotation(parseNoteAnnotation(row,data,isDailyPath)!,source,0,source.length);
  expect(updated.quoteMeta?.end).toContain('一二三四五六七八九十。');
  expect(locateAnnotationInNote(source,parseNoteAnnotation(updated,data,isDailyPath)!).to).toBe(source.length);
 });
 it('扩大引文时清除过期指纹，原文变化或选区为空时不写回',async()=>{
  const notePath='Notes/原文.md',source='在这里重新划定一段足够长且唯一的引文，避免带入原有指纹。';
  const {data,files,records,isDailyPath}=fixture({[notePath]:source});
  const {row}=await records.annotateNote({notePath,quote:'这里',quoteMeta:{pre:'在'},comment:''});
  await data.ensureLinkCandidates();
  const ann=parseNoteAnnotation(row,data,isDailyPath)!;
  const original=files[row.path];
  await expect(records.adjustAnnotation(ann,source,1,1)).rejects.toThrow();
  files[notePath]+='改动';
  await expect(records.adjustAnnotation(ann,source,0,source.length)).rejects.toThrow('原文已变化');
  expect(files[row.path]).toBe(original);
  files[notePath]=source;
  const saved=await records.adjustAnnotation(ann,source,0,source.length);
  expect(saved.quoteMeta).toBeUndefined();
  expect(saved.text).toContain('> '+source);
 });
});

describe('用选区更新已有批注',()=>{
 it('只按与新范围的重叠长度和距离排序，区分同一范围和局部重叠',async()=>{
  const source='开始阅读。先做笔记，再整理思路。最后复盘。';
  const notePath='Notes/阅读.md';
  const {data,records,isDailyPath}=fixture({[notePath]:source});
  const written=await records.annotateNote({notePath,quote:'开始阅读',comment:'保留'});
  await data.ensureLinkCandidates();
  const ann=parseNoteAnnotation(written.row,data,isDailyPath)!;
  const choices=annotationChoices(prepareNoteSource(source),[ann,{...ann,quote:'整理思路'},{...ann,quote:'先做笔记'},{...ann,quote:'做笔'}],{from:5,to:9});
  expect(choices.map(item=>item.annotation.quote)).toEqual(['先做笔记','做笔','开始阅读','整理思路']);
  expect(choices.map(item=>item.unchanged)).toEqual([true,false,false,false]);
  expect(choices.map(item=>item.overlap)).toEqual([4,2,0,0]);
 });
});

describe('文章批注的单独编辑和删除',()=>{
 it('清空想法保留带别名的原链接、引文、星标、沉淀和指纹，可再次补充',async()=>{
  const notePath='Notes/原文.md',path='Daily/2026-12-09.md';
  const prefix='[[原文#章节|来源]]\n> 一行\n> 第二行';
  const f=fixture({[notePath]:'## 章节\n一行\n第二行',[path]:'## 记录\n### 08:00:00\n'+prefix+'\n\n想法\n\n第二段\n<!-- wb:star --> <!-- wb:distilled=[[整理]] --> <!-- wb:quote pre="章节" -->\n'});
  await f.data.ensureLinkCandidates();
  const row=scanRecords(f.files[path],path,'2026-12-09')[0];
  const ann=parseNoteAnnotation(row,f.data,f.isDailyPath)!;
  const kept=await f.records.edit(row,{text:replaceAnnotationComment(ann,'')});
  expect(kept).toMatchObject({text:prefix,starred:true,distilled:['整理'],quoteMeta:{pre:'章节'}});
  const blank=parseNoteAnnotation(kept,f.data,f.isDailyPath)!;
  const added=await f.records.edit(kept,{text:replaceAnnotationComment(blank,'新的想法')});
  expect(added.text).toBe(prefix+'\n\n新的想法');
 });
 it('同段多条批注只删除选中项，拒绝陈旧删除和覆盖后续修改的撤销',async()=>{
  const notePath='Notes/来源.md',article='一段相同的引文';
  const f=fixture({[notePath]:article});
  const first=await f.records.annotateNote({notePath,quote:article,comment:'第一条'});
  const next=await f.records.annotateNote({notePath,quote:article,comment:'第二条'});
  const {path}=first.row;
  const before=f.files[path];
  const removed=await f.records.remove(first.row);
  expect(f.files[path]).not.toContain('第一条');
  expect(f.files[path]).toContain('第二条');
  await expect(f.records.remove(first.row)).rejects.toThrow();
  await removed.undo();
  expect(f.files[path]).toBe(before);
  const second=await f.records.remove(next.row);
  f.files[path]+='\n## 其他内容\n后来的修改\n';
  await expect(second.undo()).rejects.toThrow('原日记已继续编辑');
  expect(f.files[path]).toContain('后来的修改');
  expect(f.files[notePath]).toBe(article);
 });
});

describe('批注意图标记 kind 与 NoteAnnotationDigest',()=>{
 it('quoteMeta 编解码支持单独 kind、组合属性、忽略未知值并兼容旧版无 kind',()=>{
  expect(formatQuoteMetaComment({kind:'question'})).toBe('<!-- wb:quote kind="question" -->');
  expect(parseQuoteMetaComment('<!-- wb:quote kind="question" -->')).toEqual({kind:'question'});
  expect(formatQuoteMetaComment({pre:'前',suf:'后',end:'尾',kind:'action'})).toBe('<!-- wb:quote pre="前" suf="后" end="尾" kind="action" -->');
  expect(parseQuoteMetaComment('<!-- wb:quote pre="前" suf="后" end="尾" kind="disagree" -->')).toEqual({pre:'前',suf:'后',end:'尾',kind:'disagree'});
  expect(parseQuoteMetaComment('<!-- wb:quote pre="前" kind="unknown" -->')).toEqual({pre:'前'});
  expect(parseQuoteMetaComment('<!-- wb:quote kind="invalid" -->')).toBeUndefined();
  expect(parseQuoteMetaComment('<!-- wb:quote pre="旧版" -->')).toEqual({pre:'旧版'});
  expect(withQuoteKind({pre:'前'},undefined)).toEqual({pre:'前'});
  expect(withQuoteKind({kind:'quote'},undefined)).toBeUndefined();
 });

 it('annotateNote、adjustAnnotation 与 edit 全链路保留、更新与清除 kind 并支持撤销',async()=>{
  const notePath='Notes/精读样张.md';
  const article='## 概念\n这是一句用于验证意图标记完整保留的原文句子。继续扩展上下文。\n';
  const f=fixture({[notePath]:article});
  const created=await f.records.annotateNote({notePath,heading:'概念',quote:'用于验证意图标记',comment:'初始疑问',kind:'question'});
  expect(f.files[created.row.path]).toContain('kind="question"');
  expect(f.files[notePath]).toBe(article);
  await f.data.ensureLinkCandidates();
  const parsed=parseNoteAnnotation(created.row,f.data,f.isDailyPath)!;
  expect(parsed.kind).toBe('question');

  const prepared=prepareNoteSource(article);
  const start=prepared.projected.text.indexOf('这是一句');
  const end=start+'这是一句用于验证意图标记'.length;
  await f.records.adjustAnnotation(parsed,article,start,end);
  const afterAdjust=parseNoteAnnotation((await f.records.snapshot(true)).items[0],f.data,f.isDailyPath)!;
  expect(afterAdjust.kind).toBe('question');
  expect(afterAdjust.quote).toContain('这是一句用于验证意图标记');

  let undoEdit:(()=>Promise<void>)|undefined;
  const switched=await f.records.edit(afterAdjust.row,{text:replaceAnnotationComment(afterAdjust,'转为金句'),quoteMeta:withQuoteKind(afterAdjust.row.quoteMeta,'quote')??null},u=>{undoEdit=u;});
  expect(switched.quoteMeta?.kind).toBe('quote');
  await undoEdit!();
  expect((await f.records.snapshot(true)).items[0].quoteMeta?.kind).toBe('question');

  const reloaded=parseNoteAnnotation((await f.records.snapshot(true)).items[0],f.data,f.isDailyPath)!;
  const cleared=await f.records.edit(reloaded.row,{text:reloaded.row.text,quoteMeta:withQuoteKind(reloaded.row.quoteMeta,undefined)??null});
  expect(cleared.quoteMeta?.kind).toBeUndefined();
 });

 it('buildNoteAnnotationDigest 支持原文 H1–H3 分组、时间序、意图统计筛选及干净 Markdown 输出',async()=>{
  const notePath='Notes/阅读汇总.md';
  const article=[
   '# 全文标题',
   '',
   '## 第一节',
   '第一句关键定义保持简洁清晰。',
   '第一句之后的延伸质疑。',
   '',
   '## 第二节',
   '第二节的行动建议值得本周试跑。',
   '',
   '未归类引文片段不在小节内？',
  ].join('\n');
  const f=fixture({[notePath]:article});
  f.setNow(new Date('2026-12-09T09:00:00Z'));
  const a1=await f.records.annotateNote({notePath,heading:'第二节',quote:'第二节的行动建议值得本周试跑',comment:'周五落地',kind:'action'});
  f.setNow(new Date('2026-12-09T09:05:00Z'));
  const a2=await f.records.annotateNote({notePath,heading:'第一节',quote:'第一句关键定义保持简洁清晰',comment:'',kind:'quote'});
  f.setNow(new Date('2026-12-09T09:10:00Z'));
  const a3=await f.records.annotateNote({notePath,heading:'第一节',quote:'第一句之后的延伸质疑',comment:'是否过于绝对',kind:'question'});
  f.setNow(new Date('2026-12-09T09:15:00Z'));
  const a4=await f.records.annotateNote({notePath,quote:'完全找不到的旧引文',comment:'历史孤立批注'});

  await f.data.ensureLinkCandidates();
  const anns=[a1,a2,a3,a4].map(item=>parseNoteAnnotation(item.row,f.data,f.isDailyPath)!);
  const citations=new Map(anns.map(ann=>[ann.row.path+'#'+ann.row.line,`[[2026-12-09#${ann.row.heading}|2026-12-09 ${ann.row.time.slice(0,5)}]]`]));

  const docDigest=buildNoteAnnotationDigest({notePath,sourceText:article,sourceUrl:'https://example.com/article',annotations:anns,order:'document',citations});
  expect(docDigest.totalCount).toBe(4);
  expect(docDigest.filteredCount).toBe(4);
  expect(docDigest.kindCounts).toEqual({quote:1,question:1,disagree:0,action:1});
  expect(docDigest.uncategorizedCount).toBe(1);
  expect(docDigest.sections.map(s=>s.title)).toEqual(['第一节','第二节','']);
  expect(docDigest.sections[0].items.map(i=>i.kind)).toEqual(['quote','question']);

  const md=formatAnnotationDigestMarkdown(docDigest,{noteLink:'阅读汇总',locale:'zh'});
  expect(md).toContain('> 原文：[[阅读汇总]] · [外链原文](https://example.com/article)');
  expect(md).toContain('## 第一节');
  expect(md).toContain('## 第二节');
  expect(md).toContain('**金句**');
  expect(md).toContain('**疑问**：是否过于绝对');
  expect(md).toContain('**待实践**：周五落地');
  expect(md).toContain('— [[2026-12-09#');
  expect(md).not.toContain('<!-- wb:');

  const timeFiltered=buildNoteAnnotationDigest({notePath,sourceText:article,annotations:anns,order:'time',kinds:['action','question'],citations});
  expect(timeFiltered.filteredCount).toBe(2);
  expect(timeFiltered.sections).toHaveLength(1);
  expect(timeFiltered.items.map(i=>i.kind)).toEqual(['action','question']);
 });
});
