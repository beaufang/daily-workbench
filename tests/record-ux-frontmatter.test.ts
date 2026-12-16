import { describe, expect, it } from 'vitest';
import { localCalendarDate } from '../src/calendar';
import { HomeDataService } from '../src/data-service';
import { matchesRecordLinkFilter, recordLinkPresence } from '../src/markdown-tokens';
import { scanRecords } from '../src/record-service';
import { queryVaultReviewNotes } from '../src/record-topics';
import { RelatedRecordIndex } from '../src/related-records';
import { coerceFrontmatterWriteValue, evaluateNoteFrontmatter, updateVaultNoteDigest } from '../src/review-frontmatter';
import { defaultReviewFrontmatter, defaultSettings, normalizeRecordView, normalizeReviewFrontmatter, normalizeSavedRecordFilters } from '../src/settings';
import type { SafeStore } from '../src/source';
import { scanWorkbench } from '../src/workbench/parse';

function createFixture(
 initial:Record<string,string>,
 frontmatters:Record<string,Record<string,unknown>>={}
) {
 const files={...initial};
 const meta:Record<string,Record<string,unknown>>={};
 for(const [path,value] of Object.entries(frontmatters))meta[path]=structuredClone(value);
 const folders=new Set<string>();
 for(const path of Object.keys(files)){
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++)folders.add(parts.slice(0,i).join('/'));
 }
 const store:SafeStore={
  async children(path){
   const prefix=path?path+'/':'';
   const seen=new Map<string,boolean>();
   for(const file of Object.keys(files)){
    if(!file.startsWith(prefix))continue;
    const rest=file.slice(prefix.length);
    const slash=rest.indexOf('/');
    if(slash<0)seen.set(file,false);
    else seen.set(prefix+rest.slice(0,slash),true);
   }
   return [...seen].map(([p,folder])=>({path:p,folder,mtime:1700000000000}));
  },
  async stat(path){
   if(folders.has(path))return {path,folder:true};
   if(path in files)return {path,folder:false,mtime:1700000000000};
   return null;
  },
  async metadata(path){return structuredClone(meta[path]??{});},
  async read(path){if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){if(!(path in files))throw Error('missing');return files[path]=transform(files[path]);},
  async updateFrontmatter(path,mutate){
   if(!(path in files))throw Error('missing');
   const next=structuredClone(meta[path]??{});
   mutate(next);
   meta[path]=next;
  },
  async create(path,text){files[path]=text;},
  async mkdir(path){folders.add(path);},
 };
 const settings=defaultSettings();
 const data=new HomeDataService(store,settings);
 return {files,meta,store,settings,data};
}

describe('记录链接识别与筛选持久化',()=>{
 it('准确区分网页链接与笔记双链，忽略代码块、图片与批注首行锚点',()=>{
  const tick=String.fromCharCode(96);
  expect(recordLinkPresence('看看这篇文章 https://example.com/post')).toEqual({web:true,wiki:false,any:true});
  expect(recordLinkPresence('参考 [文档](https://obsidian.md) 和 www.github.com')).toEqual({web:true,wiki:false,any:true});
  expect(recordLinkPresence('自动链接 <https://example.org/a>')).toEqual({web:true,wiki:false,any:true});
  expect(recordLinkPresence('整理到 [[知识库指南]]')).toEqual({web:false,wiki:true,any:true});
  expect(recordLinkPresence('相对链接 [说明](docs/a.md)')).toEqual({web:false,wiki:true,any:true});
  expect(recordLinkPresence('双料 [[笔记A]] 和 https://example.com')).toEqual({web:true,wiki:true,any:true});
  expect(recordLinkPresence('只有图片 ![[shot.png]] 和 ![img](https://cdn.example.com/a.png)')).toEqual({web:false,wiki:false,any:false});
  expect(recordLinkPresence(tick+'https://inline.code [[不计入]]'+tick+'\n'+tick.repeat(3)+'\nhttps://fenced.code\n[[code]]\n'+tick.repeat(3))).toEqual({web:false,wiki:false,any:false});
  expect(recordLinkPresence('[[2026-12-15#09:00:00|批注]]\n这是一条普通日记批注')).toEqual({web:false,wiki:false,any:false});
  expect(recordLinkPresence('[[2026-12-15#09:00:00|批注]]\n补充链接 https://example.com/ref')).toEqual({web:true,wiki:false,any:true});
  expect(matchesRecordLinkFilter('参考 https://example.com','web')).toBe(true);
  expect(matchesRecordLinkFilter('参考 [[笔记]]','web')).toBe(false);
  expect(matchesRecordLinkFilter('参考 [[笔记]]','wiki')).toBe(true);
  expect(matchesRecordLinkFilter('纯文本','any')).toBe(false);
  expect(matchesRecordLinkFilter('纯文本',undefined)).toBe(true);
 });

 it('视图状态与常用筛选器规范化保留 link 字段',()=>{
  expect(normalizeRecordView({link:'web'})).toEqual({text:'',range:'all',limit:20,link:'web'});
  expect(normalizeRecordView({link:'invalid'})).toEqual({text:'',range:'all',limit:20});
  const saved=normalizeSavedRecordFilters([{name:'网页收藏',text:'',tags:[],range:'month',link:'web'}]);
  expect(saved).toEqual([{name:'网页收藏',text:'',tags:[],range:'month',link:'web'}]);
 });
});

describe('记录侧双向关联任务索引',()=>{
 it('聚合由记录转出的多个任务与提及进展的任务，去重并按关注度排序',async()=>{
  const daily=[
   '## 记录',
   '### 09:00:00',
   '周会讨论拆分 4 个行动项',
   '',
   '### 10:30:00',
   '进展：[[2026-12-15#工作台|排查回调延迟]] · 定位到超时参数',
   '',
   '## 工作台',
   '### 工作',
   '- [x] 整理纪要 ✅ 2026-12-15 <!-- wb:id=t-done -->',
   '  > 来源：[[2026-12-15#09:00:00|2026-12-15 09:00]]',
   '- [ ] 补齐监控告警 📅 2026-12-10 <!-- wb:id=t-over -->',
   '  > 来源：[[2026-12-15#09:00:00|2026-12-15 09:00]]',
   '- [/] 排查回调延迟 📅 2026-12-16 <!-- wb:id=t-doing -->',
   '  > 来源：[[2026-12-15#09:00:00|2026-12-15 09:00]]',
   '- [ ] 评审下周排期 <!-- wb:id=t-pend -->',
   '  > 来源：[[2026-12-15#09:00:00|2026-12-15 09:00]]',
  ].join('\n');
  const f=createFixture({'Daily/2026-12-15.md':daily});
  await f.data.ensureLinkCandidates();
  const records=scanRecords(daily,'Daily/2026-12-15.md','2026-12-15');
  const tasks=scanWorkbench(daily,'Daily/2026-12-15.md').items;
  const index=new RelatedRecordIndex(records,f.data,tasks,'2026-12-15');

  const multi=index.forRecord(records[0]);
  expect(multi.total).toBe(4);
  expect(multi.doing).toBe(1);
  expect(multi.overdue).toBe(1);
  expect(multi.done).toBe(1);
  expect(multi.items.map(item=>item.task.id)).toEqual(['t-doing','t-over','t-pend','t-done']);
  expect(multi.items.every(item=>item.relation==='derived')).toBe(true);

  const single=index.forRecord(records[1]);
  expect(single.total).toBe(1);
  expect(single.items[0].task.id).toBe('t-doing');
  expect(single.items[0].relation).toBe('mentioned');
 });
});

describe('待消化笔记 Frontmatter 规则与读写闭环',()=>{
 it('默认使用 wb-status 严格正向判定，未设属性或空值归为 untracked，兼容自定义属性、布尔值与暂缓日期',()=>{
  const rule=defaultReviewFrontmatter();
  expect(rule.property).toBe('wb-status');
  expect(rule.pendingValues).toEqual(['todo','unread','reading','false']);
  expect(evaluateNoteFrontmatter({'wb-status':'done'},rule,'2026-12-15').state).toBe('digested');
  expect(evaluateNoteFrontmatter({'wb-status':'archived'},rule,'2026-12-15').state).toBe('digested');
  expect(evaluateNoteFrontmatter({'wb-status':'reading'},rule,'2026-12-15').state).toBe('undigested');
  expect(evaluateNoteFrontmatter({'wb-status':'todo'},rule,'2026-12-15').state).toBe('undigested');
  expect(evaluateNoteFrontmatter({status:'done'},rule,'2026-12-15').state).toBe('untracked');
  expect(evaluateNoteFrontmatter({},rule,'2026-12-15').state).toBe('untracked');
  expect(evaluateNoteFrontmatter({'wb-status':''},rule,'2026-12-15').state).toBe('untracked');
  expect(evaluateNoteFrontmatter({review_after:'2026-12-22'},rule,'2026-12-15').state).toBe('untracked');
  expect(evaluateNoteFrontmatter({'wb-status':'todo',review_after:'2026-12-22'},rule,'2026-12-15')).toMatchObject({state:'deferred',deferredUntil:'2026-12-22'});
  expect(evaluateNoteFrontmatter({'wb-status':'todo',review_after:'2026-12-10'},rule,'2026-12-15').state).toBe('undigested');

  const readRule=normalizeReviewFrontmatter({property:'read',pendingValues:['false']});
  expect(evaluateNoteFrontmatter({read:true},readRule,'2026-12-15').state).toBe('digested');
  expect(evaluateNoteFrontmatter({read:false},readRule,'2026-12-15').state).toBe('undigested');
  expect(evaluateNoteFrontmatter({},readRule,'2026-12-15').state).toBe('untracked');
  expect(coerceFrontmatterWriteValue('true')).toBe(true);
  expect(coerceFrontmatterWriteValue('done')).toBe('done');
 });

 it('开启属性管理时直接扫描工作台允许的全部目录、忽略无属性与排除目录笔记，并支持标记已消化/暂缓与撤销',async()=>{
  const f=createFixture(
   {
    'Clippings/A.md':'正文 A 内容',
    'Clippings/B.md':'正文 B 内容',
    'Clippings/C.md':'正文 C 内容',
    'Inbox/D.md':'收件箱待整理笔记正文',
    'Notes/Untracked.md':'普通笔记没有设置状态属性',
    'Private/Secret.md':'私密笔记绝对不纳入',
    'Archive/Excluded.md':'排除目录笔记不纳入',
   },
   {
    'Clippings/A.md':{'wb-status':'done',created:'2026-10-01',description:'已读文章摘要'},
    'Clippings/B.md':{'wb-status':'unread',created:'2026-11-01',description:'优先展示这段精炼摘要',source:'https://example.com/b',tags:['AI','工程']},
    'Clippings/C.md':{'wb-status':'todo',review_after:'2026-12-30',created:'2026-12-01'},
    'Inbox/D.md':{'wb-status':'todo',created:'2026-12-14'},
    'Notes/Untracked.md':{created:'2026-12-15'},
    'Private/Secret.md':{'wb-status':'todo'},
    'Archive/Excluded.md':{'wb-status':'todo'},
   }
  );
  f.settings.policy.excludePaths=['Archive'];
  f.data.updateSettings(f.settings);
  const rule=defaultReviewFrontmatter();
  const res=await queryVaultReviewNotes(f.data,[],rule,{today:'2026-12-15',filter:'undigested',sort:'oldest',count:5});
  expect(res.counts).toEqual({undigested:2,digested:1,deferred:1,total:4});
  expect(res.folders).toEqual(['Clippings','Inbox']);
  expect(res.items.map(item=>item.path)).toEqual(['Clippings/B.md','Inbox/D.md']);
  expect(res.items[0].excerpt).toBe('优先展示这段精炼摘要');
  expect(res.items[0].sourceUrl).toBe('https://example.com/b');
  expect(res.items[0].tags).toEqual(['AI','工程']);

  const digested=await queryVaultReviewNotes(f.data,[],rule,{today:'2026-12-15',filter:'digested',sort:'oldest',count:5});
  expect(digested.items.map(item=>item.path)).toEqual(['Clippings/A.md']);

  const onlyInbox=await queryVaultReviewNotes(f.data,[],rule,{today:'2026-12-15',filter:'undigested',folder:'Inbox',sort:'oldest',count:5});
  expect(onlyInbox.items.map(item=>item.path)).toEqual(['Inbox/D.md']);

  const mark=await updateVaultNoteDigest(f.data,'Clippings/B.md',rule,{kind:'digest'});
  expect(f.meta['Clippings/B.md']['wb-status']).toBe('done');
  await mark.undo();
  expect(f.meta['Clippings/B.md']['wb-status']).toBe('unread');

  const defer=await updateVaultNoteDigest(f.data,'Inbox/D.md',rule,{kind:'defer',until:'2026-12-22'});
  expect(f.meta['Inbox/D.md'].review_after).toBe('2026-12-22');
  await defer.undo();
  expect('review_after' in f.meta['Inbox/D.md']).toBe(false);

  const readRule=normalizeReviewFrontmatter({property:'read',pendingValues:['false']});
  const boolMark=await updateVaultNoteDigest(f.data,'Inbox/D.md',readRule,{kind:'digest'});
  expect(f.meta['Inbox/D.md'].read).toBe(true);
  await boolMark.undo();
  expect('read' in f.meta['Inbox/D.md']).toBe(false);
 });

 it('无 frontmatterWriter 回退路径干净替换多行 YAML 并无损还原数组，且优先读取实时属性大小写',async()=>{
  const localMidnight=new Date(2026,11,1,0,15,0);
  expect(evaluateNoteFrontmatter({created:localMidnight},defaultReviewFrontmatter(),'2026-12-01').created).toBe(localCalendarDate(localMidnight));
  const f=createFixture(
   {'Inbox/M.md':'---\nwb-status:\n  - todo\n  - unread\ntitle: 多行\n---\n正文'},
   {'Inbox/M.md':{'wb-status':['todo','unread'],title:'多行'}}
  );
  delete f.store.updateFrontmatter;
  const res=await updateVaultNoteDigest(f.data,'Inbox/M.md',defaultReviewFrontmatter(),{kind:'digest'});
  expect(f.files['Inbox/M.md']).toBe('---\nwb-status: done\ntitle: 多行\n---\n正文');
  await res.undo();
  expect(f.files['Inbox/M.md']).toBe('---\nwb-status:\n  - todo\n  - unread\ntitle: 多行\n---\n正文');
 });
});
