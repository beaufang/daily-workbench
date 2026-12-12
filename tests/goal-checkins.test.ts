import { describe, expect, it, vi } from 'vitest';
import { HomeDataService } from '../src/data-service';
import { scanRecords } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { currentCheckin, goalActivity, parseGoalCheckins, summarizeCheckins } from '../src/workbench/goal-checkins';
import { DEFAULT_GOAL_FOLDER, LongTermGoals } from '../src/workbench/long-term-goals';

const path=DEFAULT_GOAL_FOLDER+'/阅读.md';
const today='2026-12-07';
const header='---\ntype: long-term-goal\nstatus: active\ncustom: 保留\ncheckin: true\n---\n';
const body='\n自由正文\n## 任务\n- [ ] 读书\n\n## 想法\n保留结尾';
const input={date:today,time:'09:07'};
function fixture(initial=header+body,heading='打卡'){
 const files:Record<string,string>=initial?{[path]:initial}:{};
 const read=vi.fn(async(p:string)=>files[p]);
 const store:SafeStore={
  read,
  async children(folder){return Object.keys(files).filter(p=>p.startsWith(folder+'/')).map(path=>({path,folder:false}));},
  async stat(p){return p in files?{path:p,folder:false}:p.endsWith('.md')?null:{path:p,folder:true};},
  async create(p,text){files[p]=text;},
  async process(p,transform){return files[p]=transform(files[p]);},
  async mkdir(){},async metadata(){return {};}
 };
 const data=new HomeDataService(store,defaultSettings());
 const goals=new LongTermGoals(data,{
  parse:source=>Object.fromEntries(source.trim().split(/\r?\n/).map(row=>{
   const [key,value]=row.split(': ');return [key,value==='true'?true:value];
  })),
  stringify:props=>Object.entries(props).map(([key,value])=>key+': '+String(value)).join('\n')
 },()=>false,()=>heading);
 const goal=async()=>(await goals.list())[0];
 return {files,goals,goal,read,data,store};
}

describe('目标打卡正本',()=>{
 it('只在有效的二级打卡标题下读取，跳过围栏、注释、错误日期和其它章节',()=>{
  const text=header+body+'\n### 打卡\n- 2026-01-01\n~~~\n## 打卡\n- 2026-01-02\n~~~\n## 打卡 ##\n- 2026-02-29\n- 2026-01-01 24:00\n- 2024-02-29\n<!--\n- 2026-01-02\n-->\n~~~\n- 2026-01-03\n~~~\n# 结束\n- 2026-01-04';
  expect(parseGoalCheckins(text,path).map(entry=>entry.date)).toEqual(['2024-02-29']);
 });
 it('解析纯打卡、补打、单双冒号、单位、小数与无效指标',()=>{
  const entries=parseGoalCheckins('## Check-ins\n'+['09:07','8:03 晨读','晚读','12:00 [时长: 20分钟] 午间','[Duration:: 20.5 min] Evening','[里程：.5 公里]','[时长:: 未知] 保留','[步数:: 1.2.3]','[[笔记]]'].map(rest=>'- '+today+' '+rest).join('\n'),path);
  expect(entries).toHaveLength(9);
  expect(entries[0]).toMatchObject({time:'09:07',note:''});
  expect(entries[1]).toMatchObject({time:'08:03',note:'晨读'});
  expect(entries[2]).toMatchObject({time:undefined,note:'晚读'});
  expect(entries[3]).toMatchObject({metric:{name:'时长',value:20,unit:'分钟'},note:'午间'});
  expect(entries[4]).toMatchObject({metric:{name:'Duration',value:20.5,unit:'min'},note:'Evening'});
  expect(entries[5].metric?.value).toBe(.5);
  expect(entries[6]).toMatchObject({metricInvalid:true,note:'保留'});
  expect(entries[7].metricInvalid).toBe(true);
  expect(entries[8].note).toBe('[[笔记]]');
  expect(summarizeCheckins(entries,today).todayCount).toBe(9);
 });
 it('新建只初始化任务，启用不建章节，首次写入后停用保留历史',async()=>{
  const f=fixture('');
  expect(await f.goals.create('阅读')).toBe(path);
  expect(f.files[path]).not.toMatch(/checkin|## 打卡|## 进展/);
  expect(f.files[path]).toMatch(/\n## 任务\n$/);
  const goal=await f.goal();
  await expect(f.goals.addCheckin(goal,input)).rejects.toMatchObject({code:'conflict'});
  await f.goals.setCheckinEnabled(goal,true);
  expect(f.files[path]).toContain('checkin: true');
  expect(f.files[path]).not.toContain('## 打卡');
  await f.goals.addCheckin(await f.goal(),input);
  expect(f.files[path]).toContain('## 任务\n\n## 打卡\n- 2026-12-07 09:07\n');
  await f.goals.setCheckinEnabled(await f.goal(),false);
  expect(f.files[path]).not.toContain('checkin:');
  expect(await f.goal()).toMatchObject({checkinEnabled:false,checkins:[input]});
  expect(Object.keys(f.files)).toEqual([path]);
 });
 it('英文模式创建 Check-ins，沿用已有标题，保留 BOM、CRLF、自由正文与任务',async()=>{
  const initial='\uFEFF'+(header+body).replaceAll('\n','\r\n');
  const f=fixture(initial,'Check-ins');
  const goal=await f.goal();
  expect(goal.pending).toBe(1);expect(f.read).toHaveBeenCalledTimes(1);
  const first=await f.goals.addCheckin(goal,{date:today,note:'短注'});
  expect(first.fingerprint).toBe('- 2026-12-07 短注');
  const next=await f.goal();
  await f.goals.addCheckin(next,input);
  expect(f.files[path]).toBe(initial+'\r\n\r\n## Check-ins\r\n- 2026-12-07 09:07\r\n- 2026-12-07 短注\r\n');
  await f.goals.setCheckinEnabled(await f.goal(),false);
  expect(f.files[path]).toContain(initial.replace('checkin: true\r\n',''));
 });
 it('同分钟重复打卡只更新或撤销指定行，指标原文保留',async()=>{
  const initial=header+'## 打卡\n- 2026-12-07 09:07\n- 2026-12-06 9:00 [时长: 20分钟] 旧\n'+body;
  const f=fixture(initial);
  const goal=await f.goal();
  const entry=await f.goals.addCheckin(goal,input);
  const updated=await f.goals.updateCheckin(goal,entry,{note:'新'});
  expect(f.files[path]).toContain('## 打卡\n- 2026-12-07 09:07 新\n- 2026-12-07 09:07\n');
  await expect(f.goals.removeCheckin(goal,entry)).rejects.toMatchObject({code:'conflict'});
  await f.goals.removeCheckin(goal,updated);
  expect(f.files[path]).toBe(initial);
  await f.goals.updateCheckin(goal,goal.checkins[1],{note:'改'});
  expect(f.files[path]).toBe(initial.replace('旧','改'));
 });
 it('并发改动发生在 process 内时拒绝覆盖或错删相同记录',async()=>{
  const f=fixture(header+'## 打卡\n- 2026-12-07\n- 2026-12-07\n');
  const goal=await f.goal();
  const process=f.store.process;
  f.store.process=async(p,apply)=>{f.files[p]=f.files[p].replace('打卡\n- 2026-12-07\n','打卡\n- 2026-12-07 外部修改\n');return process(p,apply);};
  await expect(f.goals.removeCheckin(goal,goal.checkins[0])).rejects.toMatchObject({code:'conflict'});
  await expect(f.goals.updateCheckin(goal,goal.checkins[0],{note:'覆盖'})).rejects.toMatchObject({code:'conflict'});
  await expect(f.goals.addCheckin(goal,input)).rejects.toMatchObject({code:'conflict'});
  await expect(f.goals.setCheckinEnabled(goal,false)).rejects.toMatchObject({code:'conflict'});
  expect(f.files[path]).toBe(header+'## 打卡\n- 2026-12-07 外部修改\n- 2026-12-07\n');
 });
 it('拒绝跨行注入、重复章节、归档写入与权限变化',async()=>{
  const f=fixture();
  const goal=await f.goal();
  await expect(f.goals.addCheckin(goal,{date:today,note:'注\n## 任务'})).rejects.toThrow();
  f.data.settings.policy.excludePaths.push(DEFAULT_GOAL_FOLDER);
  await expect(f.goals.addCheckin(goal,input)).rejects.toMatchObject({code:'forbidden'});
  for(const initial of [header+'## 打卡\n## Check-ins',header.replace('active','completed')]){
   const g=fixture(initial);
   await expect(g.goals.addCheckin(await g.goal(),input)).rejects.toThrow();
   expect(g.files[path]).toBe(initial);
  }
 });
});

describe('目标统计与动态',()=>{
 it('按本地日历写分钟，周一开始，窗口含今天，次数与天数独立',()=>{
  expect(currentCheckin(new Date(2026,11,7,9,7,40))).toEqual(input);
  const dates=[today,'2026-12-06',today,'2026-11-24','2026-11-23','2026-11-08','2026-11-07','2026-12-08'];
  const stats=summarizeCheckins(dates.map(date=>({date})),today);
  expect(stats).toMatchObject({totalCount:7,weekDays:1,weekCount:2,todayCount:2,checkedToday:true,last30Days:5,lastDate:today,daysSinceLast:0});
  expect(stats.rhythm14).toHaveLength(14);
  expect(stats.rhythm14[0]).toEqual({date:'2026-11-24',count:1});
  expect(stats.rhythm14.at(-1)).toEqual({date:today,count:2});
  expect(summarizeCheckins([{date:'2026-12-04'}],today).daysSinceLast).toBe(3);
  expect(summarizeCheckins([],today)).toMatchObject({daysSinceLast:undefined,checkedToday:false,totalCount:0});
 });
 it('按明确解析的目标路径融合并去重，忽略纯文本、重名、代码、嵌入与受限记录',()=>{
  const entries=parseGoalCheckins('## 打卡\n- '+today+'\n- '+today+' 11:00',path);
  const records=scanRecords('## 记录\n### 09:30\n[[目标#任务|读]] [[目标]]\n### 11:00:02\n[[目标]]\n### 12:00\n阅读 [[阅读]] [[同名]] ![[目标]] '+String.fromCharCode(96)+'[[目标]]'+String.fromCharCode(96),'Daily/今日.md',today);
  const sources=[...records,records[0],{...records[0],path:'禁止.md'}];
  const resolveLink=vi.fn((raw:string,source:string)=>{
   expect(source).toBe('Daily/今日.md');
   return raw==='阅读'?null:{kind:'note' as const,path:raw==='同名'?'其他/阅读.md':path};
  });
  const data={allowed:(p:string)=>p!=='禁止.md',resolveLink};
  const rows=goalActivity(path,entries,sources,data);
  expect(rows.map(r=>r.entry.time)).toEqual(['11:00:02','11:00','09:30',undefined]);
  expect(goalActivity(path,entries,sources,data,'checkin')).toHaveLength(2);
  expect(goalActivity(path,entries,sources,data,'progress')).toHaveLength(2);
  expect(goalActivity(path,entries,sources,{...data,allowed:()=>false})).toEqual([]);
 });
});
