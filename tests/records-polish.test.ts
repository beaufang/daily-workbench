import { describe, expect, it } from 'vitest';
import { CaptureService, validateRecordBody, type DailyConfig } from '../src/capture-service';
import { HomeDataService } from '../src/data-service';
import { DistillService } from '../src/distill-service';
import { demoteRecordBlockHeadings, findHighlightSpans, firstHighlightSpan, matchesRecordQuery, parseRecordQuery, searchableRecordText } from '../src/record-search';
import { RecordService, type RecordEntry } from '../src/record-service';
import { collectRecordThread, hasRecordAttachment, hasRecordQuoteBlock, indexAnnotations, recordFacetCounts, recordTimeline } from '../src/record-timeline';
import { findLocalEchoes, historicalRecords, reviewSample } from '../src/record-topics';
import { normalizeRecordView, normalizeSavedRecordFilters, defaultSettings } from '../src/settings';
import { buildRecordThreadShareCard } from '../src/share/cards';
import { buildMonthBuckets, flattenTimelineGroups } from '../src/view/record-window';
import type { SafeStore } from '../src/source';

function memoryFixture(initial:Record<string,string>,nowDate='2027-01-02T10:30:00Z'){
 const files=new Map<string,string>(Object.entries(initial));
 const folders=new Set<string>(['Daily','Notes']);
 for(const path of files.keys()){
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++)folders.add(parts.slice(0,i).join('/'));
 }
 const mtime=Date.parse(nowDate);
 const store:SafeStore={
  children:async(path='')=>{
   const prefix=path?path.replace(/\/+$/,'')+'/':'';
   const seen=new Map<string,{path:string;folder:boolean;mtime?:number}>();
   for(const folder of folders){
    if(!prefix){const top=folder.split('/')[0];seen.set(top,{path:top,folder:true});}
    else if(folder.startsWith(prefix)){
     const rest=folder.slice(prefix.length);
     if(rest&&!rest.includes('/'))seen.set(folder,{path:folder,folder:true});
    }
   }
   for(const file of files.keys()){
    if(!prefix){if(!file.includes('/'))seen.set(file,{path:file,folder:false,mtime});}
    else if(file.startsWith(prefix)){
     const rest=file.slice(prefix.length);
     if(rest&&!rest.includes('/'))seen.set(file,{path:file,folder:false,mtime});
    }
   }
   return [...seen.values()];
  },
  stat:async path=>folders.has(path)?{path,folder:true}:files.has(path)?{path,folder:false,mtime}:null,
  metadata:async()=>({}),
  read:async path=>{const text=files.get(path);if(text===undefined)throw new Error('missing '+path);return text;},
  process:async(path,fn)=>{const cur=files.get(path);if(cur===undefined)throw new Error('missing '+path);const next=fn(cur);files.set(path,next);return next;},
  create:async(path,text)=>{if(files.has(path))throw new Error('exists');files.set(path,text);},
  mkdir:async path=>{folders.add(path);},
  trash:async path=>{files.delete(path);},
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 const daily:DailyConfig={folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD',source:'core'};
 const capture=new CaptureService(data,{
  now:()=>new Date(nowDate),
  format:parts=>`${parts.year}-${parts.month}-${parts.day}`,
  daily:()=>daily,
 });
 const records=new RecordService(data,capture,{
  isDaily:rel=>/^\d{4}-\d{2}-\d{2}\.md$/.test(rel),
  date:rel=>rel.match(/^(\d{4}-\d{2}-\d{2})\.md$/)?.[1]??null,
 });
 const distill=new DistillService(data,records,capture);
 return {files,data,capture,records,distill};
}

describe('Phase 1: multi-term search, highlight spans, heading demotion',()=>{
 it('parses multi-term, quoted phrases, exclusions, and inline tags',()=>{
  const parsed=parseRecordQuery('Agent 评估 "exact phrase" -旧版 -"skip me" #ai/agent #ai/agent　测试');
  expect(parsed.include).toEqual(['agent','评估','exact phrase','测试']);
  expect(parsed.exclude).toEqual(['旧版','skip me']);
  expect(parsed.tags).toEqual(['#ai/agent']);
 });

 it('matches AND include and NOT exclude accurately',()=>{
  const q=parseRecordQuery('agent 评估 -草稿');
  expect(matchesRecordQuery('关于 agent 的路径评估方案',q)).toBe(true);
  expect(matchesRecordQuery('关于 agent 的草稿评估',q)).toBe(false);
  expect(matchesRecordQuery('仅提到 agent 没有另一个词',q)).toBe(false);
 });

 it('merges overlapping highlight spans cleanly',()=>{
  expect(findHighlightSpans('Agent 评估与 Agent 路径',['agent','agent 评估','评估'])).toEqual([
   {start:0,end:8},
   {start:10,end:15},
  ]);
  expect(firstHighlightSpan('hello agent eval',['eval','agent'])).toEqual({start:6,end:11});
 });

 it('demotes H1-H3 headings outside code fences only',()=>{
  const raw=['# 一级标题','## 二级标题','### 三级标题','#### 四级保持','```python','# 代码注释不降级','## 也不降级','```','  ## 缩进二级'].join('\n');
  const res=demoteRecordBlockHeadings(raw);
  expect(res.demoted).toBe(4);
  expect(res.text).toBe(['#### 一级标题','#### 二级标题','#### 三级标题','#### 四级保持','```python','# 代码注释不降级','## 也不降级','```','  #### 缩进二级'].join('\n'));
  expect(validateRecordBody(res.text)).toBe(res.text);
  expect(()=>validateRecordBody('# 围栏外一级标题')).toThrow('标题行');
 });
});

describe('Phase 1: structural record facets and filter persistence',()=>{
 it('filters by annotation kind, reply, quote, attachment, task, distill, and multi-term search',async()=>{
  const f=memoryFixture({
   'Notes/精读文章.md':'# 精读文章\n\n第一句精彩摘录。\n\n第二句值得商榷。',
   'Daily/2027-01-02.md':[
    '## 记录',
    '### 09:00:00',
    '[[精读文章]]',
    '> 第一句精彩摘录。',
    '',
    '很棒的金句',
    '<!-- wb:quote kind="quote" -->',
    '### 09:05:00',
    '[[精读文章]]',
    '> 第二句值得商榷。',
    '',
    '普通无意图批注',
    '<!-- wb:quote pre="前文" -->',
    '### 09:10:00',
    '[[2027-01-02#09:00:00|批注]]',
    '追评一下金句的延伸想法',
    '### 09:15:00',
    '手工摘录：',
    '> 外部引用名言',
    '### 09:20:00',
    '贴一张白板图 ![[whiteboard.png]] 并且写点 Agent 评估笔记',
    '<!-- wb:distilled=[[Notes/沉淀]] -->',
   ].join('\n'),
  });
  await f.data.ensureLinkCandidates();
  const snap=await f.records.snapshot();
  const taskMap=new Map<string,{total:number;done:number;doing:number;overdue:number;items:{task:{state:'pending'|'done'};relation:'derived'}[]}>();
  const rAtt=snap.items.find(r=>r.heading==='09:20:00')!;
  taskMap.set(rAtt.path+'#'+rAtt.line,{total:1,done:0,doing:0,overdue:0,items:[{task:{state:'pending'},relation:'derived'}]});
  const linked=(row:RecordEntry)=>taskMap.get(row.path+'#'+row.line) as never;
  const base={recordText:'',recordRange:'all' as const,recordTags:[],recordStarred:false,recordSortOrder:'desc' as const,recordLimit:20};
  const now=new Date('2027-01-02T10:30:00Z');
  const full=recordTimeline(snap.items,base,'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(full.facets.annotation).toBe(2);
  expect(full.facets.annKinds.quote).toBe(1);
  expect(full.facets.annKinds.none).toBe(1);
  expect(full.facets.reply).toBe(1);
  expect(full.facets.quote).toBe(1);
  expect(full.facets.attachment).toBe(1);
  expect(full.facets.task).toBe(1);
  expect(full.facets.taskOpen).toBe(1);
  expect(full.facets.distilled).toBe(1);
  expect(full.facets.undistilled).toBe(4);
  expect(hasRecordAttachment(rAtt)).toBe(true);
  expect(hasRecordQuoteBlock(snap.items.find(r=>r.heading==='09:15:00')!,false)).toBe(true);

  const onlyQuoteAnn=recordTimeline(snap.items,{...base,recordKind:'annotation',recordAnnKind:'quote'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(onlyQuoteAnn.items.map(r=>r.heading)).toEqual(['09:00:00']);
  const onlyUnmarkedAnn=recordTimeline(snap.items,{...base,recordKind:'annotation',recordAnnKind:'none'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(onlyUnmarkedAnn.items.map(r=>r.heading)).toEqual(['09:05:00']);
  const onlyReply=recordTimeline(snap.items,{...base,recordKind:'reply'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(onlyReply.items.map(r=>r.heading)).toEqual(['09:10:00']);
  const onlyQuote=recordTimeline(snap.items,{...base,recordKind:'quote'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(onlyQuote.items.map(r=>r.heading)).toEqual(['09:15:00']);
  const onlyTaskOpen=recordTimeline(snap.items,{...base,recordKind:'task-open'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(onlyTaskOpen.items.map(r=>r.heading)).toEqual(['09:20:00']);
  const onlyDistilled=recordTimeline(snap.items,{...base,recordDistill:'distilled'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(onlyDistilled.items.map(r=>r.heading)).toEqual(['09:20:00']);
  const multiSearch=recordTimeline(snap.items,{...base,recordText:'白板图 评估 -金句'},'2027-01-02',now,f.data,p=>f.records.isDaily(p),linked);
  expect(multiSearch.items.map(r=>r.heading)).toEqual(['09:20:00']);
  expect(searchableRecordText(rAtt,f.data)).toContain('评估');

  const rv=normalizeRecordView({text:'a b',range:'all',limit:20,kind:'annotation',annKind:'question',distill:'undistilled'});
  expect(rv.kind).toBe('annotation');
  expect(rv.annKind).toBe('question');
  expect(rv.distill).toBe('undistilled');
  const saved=normalizeSavedRecordFilters([{name:'未沉淀批注',text:'',tags:[],range:'all',kind:'annotation',annKind:'action',distill:'undistilled'}]);
  expect(saved[0]).toMatchObject({name:'未沉淀批注',kind:'annotation',annKind:'action',distill:'undistilled'});
 });
});

describe('Phase 2: threads, batch star/tag, merge fragments, annotation kind',()=>{
 it('collects multi-hop thread chronologically, formats thread markdown & share card',async()=>{
  const f=memoryFixture({
   'Daily/2027-01-01.md':'## 记录\n### 09:00:00\n最初的思考\n',
   'Daily/2027-01-02.md':[
    '## 记录',
    '### 10:00:00',
    '[[2027-01-01#09:00:00|批注]]',
    '第一次追评',
    '### 11:00:00',
    '[[2027-01-02#10:00:00|批注]]',
    '二次延伸思考',
   ].join('\n'),
  });
  await f.data.ensureLinkCandidates();
  const snap=await f.records.snapshot();
  const meta=indexAnnotations(snap.items,'2027-01-02',f.data,p=>f.records.isDaily(p));
  const root=snap.items.find(r=>r.date==='2027-01-01')!;
  const thread=collectRecordThread(root,meta);
  expect(thread.map(r=>r.heading)).toEqual(['09:00:00','10:00:00','11:00:00']);
  const md=await f.distill.formatThreadMarkdown(thread,true);
  expect(md).toContain('最初的思考');
  expect(md).toContain('#### 追评 · 2027-01-02 10:00');
  expect(md).toContain('第一次追评');
  expect(md).not.toContain('|批注]]');
  const card=buildRecordThreadShareCard(thread[0],thread.slice(1),{path:root.path});
  expect(card.headerLabel).toBe('思 考 线 程');
  expect(card.blocks.some(b=>b.runs.some(r=>r.text.includes('第一次追评')))).toBe(true);
 });

 it('supports setAnnotationKind, batchSetStarred, batchAddTag, and mergeRecords with full undo',async()=>{
  const f=memoryFixture({
   'Notes/文章.md':'# 文章\n一段原文',
   'Daily/2027-01-01.md':'## 记录\n### 08:00:00\n第一段碎片\n### 08:05:00\n第二段碎片\n',
   'Daily/2027-01-02.md':'## 记录\n### 09:00:00\n第三段碎片\n<!-- wb:star -->\n### 09:10:00\n[[文章]]\n> 一段原文\n\n想法\n<!-- wb:quote pre="a" -->\n',
  });
  let snap=await f.records.snapshot();
  const annRow=snap.items.find(r=>r.heading==='09:10:00')!;
  const kRes=await f.records.setAnnotationKind(annRow,'action');
  expect(kRes.row.quoteMeta?.kind).toBe('action');
  expect(kRes.row.quoteMeta?.pre).toBe('a');
  await kRes.undo();
  expect((await f.records.snapshot()).items.find(r=>r.heading==='09:10:00')?.quoteMeta?.kind).toBeUndefined();

  snap=await f.records.snapshot();
  const targets=snap.items.filter(r=>r.heading!=='09:10:00');
  const starRes=await f.records.batchSetStarred(targets,true);
  expect(starRes.count).toBe(2);
  await starRes.undo();
  expect((await f.records.snapshot()).items.filter(r=>r.starred).length).toBe(1);

  snap=await f.records.snapshot();
  const tagTargets=snap.items.filter(r=>r.heading!=='09:10:00');
  const tagRes=await f.records.batchAddTag(tagTargets,'灵感');
  expect(tagRes.count).toBe(3);
  expect(tagRes.tag).toBe('#灵感');
  expect(f.files.get('Daily/2027-01-01.md')).toContain('第一段碎片 #灵感');
  await tagRes.undo();
  expect(f.files.get('Daily/2027-01-01.md')).not.toContain('#灵感');

  snap=await f.records.snapshot();
  await expect(f.records.mergeRecords([snap.items.find(r=>r.heading==='08:00:00')!,snap.items.find(r=>r.heading==='09:10:00')!])).rejects.toThrow('文章批注');
  const mergeRes=await f.records.mergeRecords(snap.items.filter(r=>r.heading!=='09:10:00'));
  expect(mergeRes.row.date).toBe('2027-01-01');
  expect(mergeRes.row.heading).toBe('08:00:00');
  expect(mergeRes.row.starred).toBe(true);
  expect(mergeRes.row.text).toBe('第一段碎片\n\n第二段碎片\n\n第三段碎片');
  expect((await f.records.snapshot()).items.length).toBe(2);
  await mergeRes.undo();
  expect((await f.records.snapshot()).items.length).toBe(4);
 });
});

describe('Phase 3: historical time slices, annotation/undistilled review, local echoes, month buckets',()=>{
 it('falls back to 7d/30d/90d/180d time slices when no prior-year records exist',()=>{
  const mk=(date:string,line:number):RecordEntry=>({path:`Daily/${date}.md`,date,time:'09:00:00',heading:'09:00:00',text:`记录 ${date}`,line,lastLine:line+1,version:date});
  const rows=[mk('2026-12-26',1),mk('2026-12-03',1),mk('2026-10-04',1)];
  const res=historicalRecords(rows,'2027-01-02');
  expect(res.mode).toBe('slices');
  expect(res.fallback).toBe(true);
  expect(res.records.map(r=>r.date)).toEqual(['2026-12-26','2026-12-03','2026-10-04']);
  expect(res.sliceLabels?.get('Daily/2026-12-26.md#1')).toBe('7 天前');
  expect(res.sliceLabels?.get('Daily/2026-12-03.md#1')).toBe('30 天前');
  expect(res.sliceLabels?.get('Daily/2026-10-04.md#1')).toBe('90 天前');
 });

 it('samples annotations by intent and undistilled records, and finds local echoes',async()=>{
  const f=memoryFixture({
   'Notes/思考.md':'# 思考\n内容',
   'Daily/2026-12-01.md':[
    '## 记录',
    '### 09:00:00',
    '[[思考]]',
    '> 内容',
    '',
    '待实践的洞见 #复盘',
    '<!-- wb:quote kind="action" -->',
    '### 10:00:00',
    '普通未沉淀记录 [[思考]] #复盘',
    '### 11:00:00',
    '已经沉淀过的记录 #复盘',
    '<!-- wb:distilled=[[Notes/思考]] -->',
   ].join('\n'),
  });
  await f.data.ensureLinkCandidates();
  const snap=await f.records.snapshot();
  const anns=reviewSample(snap.items,'','',[],()=>0,{annotationsOnly:true,annotationKind:'action',data:f.data,isDaily:p=>f.records.isDaily(p)});
  expect(anns.map(r=>r.heading)).toEqual(['09:00:00']);
  const undist=reviewSample(snap.items,'','',[],()=>0,{undistilledOnly:true,data:f.data});
  expect(undist.every(r=>!r.distilled?.length)).toBe(true);
  expect(undist.length).toBe(2);

  const echoes=findLocalEchoes('今天继续写 [[思考]] 和 #复盘',snap.items,f.data,{excludePath:'Daily/2026-12-01.md',excludeHeading:'10:00:00'});
  expect(echoes.length).toBe(2);
  expect(echoes[0].record.heading).toBe('09:00:00');
  expect(echoes[0].matchedNotes).toEqual(['Notes/思考.md']);
  expect(echoes[0].matchedTags).toEqual(['#复盘']);
 });

 it('builds month buckets and flattened timeline items accurately',()=>{
  const mk=(date:string,heading:string,line:number):RecordEntry=>({path:`Daily/${date}.md`,date,time:heading,heading,text:'x',line,lastLine:line+1,version:date+heading});
  const items=[mk('2027-01-02','10:00:00',1),mk('2026-12-15','09:00:00',1),mk('2026-11-10','08:00:00',1)];
  const buckets=buildMonthBuckets(items,'2027-01-02');
  expect(buckets.map(b=>b.month)).toEqual(['2027-01','2026-12','2026-11']);
  expect(buckets[0].label).toBe('1月');
  expect(buckets[1].label).toBe('2026年12月');
  const flat=flattenTimelineGroups([{date:'2027-01-02',rel:'今天',sub:'1月2日 周六',count:1,rows:[items[0]]}],r=>r.path+'#'+r.line);
  expect(flat.length).toBe(2);
  expect(flat[0].kind).toBe('day');
  expect(flat[1].kind==='row'&&flat[1].onlyInDay).toBe(true);
  expect(recordFacetCounts(items,indexAnnotations(items,'2027-01-02',memoryFixture({}).data,()=>true)).undistilled).toBe(3);
 });
});
