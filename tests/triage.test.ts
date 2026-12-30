import { describe, expect, it, vi } from 'vitest';
import { localCalendarDate } from '../src/calendar';
import { HomeDataService } from '../src/data-service';
import type { RecordEntry } from '../src/record-service';
import { queryVaultReviewNotes, recordTopics, reviewSample } from '../src/record-topics';
import { defaultReviewFrontmatter, defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { scanWorkbench } from '../src/workbench/parse';
import { buildWeeklySummary, formatWeeklyMarkdown, staleTasks, taskAgeDays, taskOriginDate } from '../src/workbench/triage';

function dataFixture(files:Record<string,string>){
 const store:SafeStore={
  async children(path){
   if(!path){
    const roots=new Set(Object.keys(files).map(p=>p.split('/')[0]));
    return [...roots].map(name=>({path:name,folder:true}));
   }
   const prefix=path+'/';
   return Object.keys(files).filter(p=>p.startsWith(prefix)).map(p=>({path:p,folder:false,mtime:100}));
  },
  async stat(path){
   if(Object.keys(files).some(p=>p.startsWith(path+'/')))return {path,folder:true};
   return path in files?{path,folder:false,mtime:100}:null;
  },
  async metadata(){return {};},
  async read(path){return files[path];},
  async process(path,fn){return files[path]=fn(files[path]);},
  async create(path,text){files[path]=text;},
  async mkdir(){},
 };
 return new HomeDataService(store,defaultSettings());
}

describe('静置任务分拣、周复盘与扩展回顾',()=>{
 it('准确识别超过阈值天数的无日期未聚焦任务并按静置时长排序',()=>{
  const old=scanWorkbench('## 工作台\n### 工作\n- [ ] 老任务 <!-- wb:id=t1 -->\n- [ ] 已设期 📅 2026-12-10 <!-- wb:id=t2 -->\n- [ ] 已聚焦 <!-- wb:focus --> <!-- wb:id=t3 -->\n- [ ] 已计划 ⏳ 2026-12-05 <!-- wb:id=t5 -->\n','Daily/2026-10-01.md').items;
  const fresh=scanWorkbench('## 工作台\n### 工作\n- [ ] 新任务 <!-- wb:id=t4 -->\n','Daily/2026-11-28.md').items;
  const items=[...old,...fresh];
  expect(taskAgeDays(old[0],'2026-12-01')).toBe(61);
  const found=staleTasks(items,'2026-12-01',14);
  expect(found.map(x=>x.row.id)).toEqual(['t1']);
  expect(staleTasks(items,'2026-12-01',0)).toEqual([]);
 });

 it('汇总本周完成、高频双链、待沉淀记录并生成周报 Markdown',async()=>{
  const data=dataFixture({'Notes/AI.md':'# AI\n'});
  await data.ensureLinkCandidates();
  const tasks=scanWorkbench(
   '## 工作台\n### 工作\n- [x] 上线工具 ✅ 2026-12-01 <!-- wb:id=d1 -->\n- [ ] 跟进文档 <!-- wb:focus --> <!-- wb:id=f1 -->\n',
   'Daily/2026-12-01.md'
  ).items;
  const records:RecordEntry[]=[
   {path:'Daily/2026-12-01.md',date:'2026-12-01',time:'09:00:00',heading:'09:00:00',text:'[[AI]] 核心思考',line:1,lastLine:2,version:'v1',starred:true},
  ];
  const weekly=buildWeeklySummary(tasks,records,'2026-12-01',14,data);
  expect(weekly.completed).toHaveLength(1);
  expect(weekly.recordCount).toBe(1);
  expect(weekly.highlightRecords).toHaveLength(1);
  expect(weekly.topNotes[0]?.[0]).toBe('Notes/AI.md');
  const md=formatWeeklyMarkdown(weekly,row=>row.title);
  expect(md).toContain('## 本周复盘');
  expect(md).toContain('上线工具');
  expect(md).toContain('[[AI]]');
 });

 it('随机漫步支持按关联笔记与仅星标筛选，待消化笔记抽样排除私密目录',async()=>{
  const data=dataFixture({
   'Notes/思考.md':'# 思考\n',
   'Inbox/待读一.md':'---\ncreated: 2026-11-01\n---\n这是待消化笔记的正文。',
   'Private/机密.md':'绝不可读',
  });
  await data.ensureLinkCandidates();
  const rows:RecordEntry[]=[
   {path:'Daily/2026-11-01.md',date:'2026-11-01',time:'09:00',heading:'09:00',text:'[[思考]] 观点 A',line:1,lastLine:2,version:'1',starred:true},
   {path:'Daily/2026-11-02.md',date:'2026-11-02',time:'09:00',heading:'09:00',text:'普通流水',line:1,lastLine:2,version:'2'},
  ];
  expect(reviewSample(rows,'','',[],()=>0,{note:'Notes/思考.md',data}).map(r=>r.version)).toEqual(['1']);
  expect(reviewSample(rows,'','',[],()=>0,{starredOnly:true}).map(r=>r.version)).toEqual(['1']);
  const {items:sampled}=await queryVaultReviewNotes(data,['Inbox','Private'],{...defaultReviewFrontmatter(),enabled:false},{today:'',previous:[],count:3,random:()=>0});
  expect(sampled.map(n=>n.path)).toEqual(['Inbox/待读一.md']);
  expect(sampled[0].excerpt).toContain('待消化笔记的正文');
  const midnightUtc='2026-12-01T20:30:00.000Z';
  expect(taskOriginDate({recordedAt:midnightUtc,path:'Daily/2026-12-01.md',text:''})).toBe(localCalendarDate(Date.parse(midnightUtc)));
 });
 it('recordTopics 与 queryVaultReviewNotes 命中缓存且随内容与排除变化即时失效',async()=>{
  const data=dataFixture({
   'Notes/思考.md':'# 思考\n',
   'Inbox/A.md':'---\ncreated: 2026-11-01\n---\n正文 A',
   'Inbox/B.md':'---\ncreated: 2026-11-02\n---\n正文 B',
  });
  const rows:RecordEntry[]=[
   {path:'Daily/2026-11-01.md',date:'2026-11-01',time:'09:00',heading:'09:00',text:'[[思考]] #work 观点',line:1,lastLine:2,version:'1'},
  ];
  const t1=recordTopics(rows,data);
  const t2=recordTopics([...rows],data);
  expect(t2).toEqual(t1);
  data.settings.policy.excludePaths.push('Daily');
  expect(recordTopics(rows,data)).toEqual({tags:[],notes:[]});
  data.settings.policy.excludePaths.length=0;
  expect(recordTopics(rows,data).tags).toEqual([['#work',1]]);

  const metaSpy=vi.spyOn(data,'metadata');
  const rule={...defaultReviewFrontmatter(),enabled:false};
  const r1=await queryVaultReviewNotes(data,['Inbox'],rule,{today:'2026-12-01',sort:'newest',count:3});
  expect(r1.counts.total).toBe(2);
  expect(metaSpy).toHaveBeenCalledTimes(2);
  metaSpy.mockClear();
  const r2=await queryVaultReviewNotes(data,['Inbox'],rule,{today:'2026-12-01',sort:'oldest',folder:'Inbox',count:3});
  expect(r2.items[0].path).toBe('Inbox/A.md');
  expect(metaSpy).toHaveBeenCalledTimes(0);
  data.invalidateContent('Inbox/A.md');
  await queryVaultReviewNotes(data,['Inbox'],rule,{today:'2026-12-01',sort:'oldest',count:3});
  expect(metaSpy).toHaveBeenCalledTimes(2);
 });
});
