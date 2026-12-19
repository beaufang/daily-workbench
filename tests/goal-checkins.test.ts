import { describe, expect, it, vi } from 'vitest';
import { msg, type MessageKey } from '../src/i18n';
import { weeklyGoalLines, weeklyGoalMarkdown } from '../src/view/goal-summary';
import { HomeDataService } from '../src/data-service';
import { scanRecords } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { changeCheckin, currentCheckin, goalActivity, goalMetricStats, goalRelatedNotes, insertCheckin, parseGoalCheckins, summarizeCheckins } from '../src/workbench/goal-checkins';
import { DEFAULT_GOAL_FOLDER, LongTermGoals, weeklyGoals } from '../src/workbench/long-term-goals';

const path=DEFAULT_GOAL_FOLDER+'/阅读.md';
const today='2026-12-07';
const header='---\ntype: long-term-goal\nstatus: active\ncustom: 保留\ncheckin: true\n---\n';
const body='\n自由正文\n## 任务\n- [ ] 读书\n\n## 想法\n保留结尾';
const input={date:today,time:'09:07'};
function fixture(initial=header+body,heading='打卡',isDaily=(_path:string)=>false){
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
 },isDaily,()=>heading);
 const goal=async()=>(await goals.list())[0];
 return {files,goals,goal,read,data,store};
}

describe('找回已有目标',()=>{
 it('取消后停止读取，索引更新后重新查找可发现已有文件',async()=>{
  const {store,goals,read}=fixture();
  store.children=async()=>[{path,folder:false,mtime:1}];
  expect(await goals.discoverFolders()).toEqual([]);
  const abort=new AbortController();
  store.metadata=async()=>{abort.abort();return {type:'long-term-goal'};};
  expect(await goals.discoverFolders(abort.signal)).toEqual([]);
  expect(read).not.toHaveBeenCalled();
  expect(await goals.discoverFolders()).toEqual([{folder:DEFAULT_GOAL_FOLDER,titles:['阅读'],archived:0}]);
 });
 it('按可选目录预览已有目标，排除日记、普通笔记、无权限路径和无效缓存，不改写正本',async()=>{
  const {files,goals,read,store,data}=fixture('','打卡',p=>p.startsWith('日记/'));
  const paths=['旧目录/阅读.md','旧目录/归档/跑步.md','备份/阅读.md','普通/笔记.md','过期/误报.md','忽略/隐藏.md','根目录.md','旧目录/表.base','日记/2026-12-01.md'];
  for(const p of paths)files[p]=p.includes('误报')?'普通正文':header+body+'\n## 打卡\n- 2026-12-01\n';
  files[paths[1]]=files[paths[1]].replace('active','completed');
  data.settings.policy.excludePaths=['忽略'];
  store.children=async folder=>paths.filter(p=>!folder||p.startsWith(folder+'/')).map(path=>({path,folder:false,mtime:1}));
  const metadata=vi.fn(async(p:string)=>p.includes('普通')?{}:{type:'long-term-goal'});
  store.metadata=metadata;
  const before={...files};
  expect(await goals.list()).toEqual([]);
  const groups=await goals.discoverFolders();
  expect(groups.map(group=>group.folder).sort()).toEqual(['备份','旧目录','旧目录/归档'].sort());
  expect(groups.find(group=>group.folder==='旧目录')).toMatchObject({titles:expect.arrayContaining(['阅读','跑步']),archived:1});
  expect(metadata).not.toHaveBeenCalledWith('忽略/隐藏.md');
  expect(read).not.toHaveBeenCalledWith('普通/笔记.md');
  expect(goals.folder).toBe(DEFAULT_GOAL_FOLDER);
  goals.localFolder='旧目录';
  expect((await goals.list()).map(g=>g.checkins.length)).toEqual([1,1]);
  expect(data.settings.longTermGoalsFolder).toBe('');
  expect(files).toEqual(before);
 });
});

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

describe('常用目标、数值与周报',()=>{
 const metric={name:'时长',unit:'分钟'};
 const amount={...metric,value:2.5};
 it('并发置顶最多三个，替换失败恢复原文，归档重开不占旧位置',async()=>{
  const f=fixture();
  for(const name of ['听力','跑步','写作'])await f.goals.create(name);
  const goals=await f.goals.list();
  const settled=await Promise.allSettled(goals.map(goal=>f.goals.setPinned(goal,true)));
  expect(settled.filter(result=>result.status==='fulfilled')).toHaveLength(3);
  const [a,b,c,d]=await f.goals.list();
  expect([a.pinned,b.pinned,c.pinned,d.pinned]).toEqual([true,true,true,false]);
  const process=f.store.process;
  f.store.process=async(p,apply)=>{if(p===d.path)throw Error();return process(p,apply);};
  await expect(f.goals.replacePinned(b,d)).rejects.toThrow();
  expect(f.files[b.path]).toBe(b.version);
  f.store.process=process;
  await f.goals.replacePinned(b,d);
  expect(f.files[b.path]).not.toContain('pinned:');
  expect(f.files[d.path]).toContain('pinned: true');
  await f.goals.setStatus(a,'completed');
  await f.goals.setStatus((await f.goals.list())[0],'active');
  expect(f.files[a.path]).not.toContain('pinned:');
  await f.goals.setPinned(c,false);
  expect((await f.goals.list()).filter(goal=>goal.pinned)).toHaveLength(1);
 });
 it('属性与值独立，补填、改写和清空保留原单位和短注',async()=>{
  const f=fixture();
  await f.goals.setMetric(await f.goal(),metric);
  const goal=await f.goal();
  expect(goal.metric).toEqual(metric);
  expect(f.files[path]).toContain('metric: 时长\nunit: 分钟');
  const entry=await f.goals.addCheckin(goal,{...input,note:'晚读',metric:amount});
  expect(entry.fingerprint).toBe('- 2026-12-07 09:07 [时长:: 2.5 分钟] 晚读');
  const empty=await f.goals.updateCheckin(goal,entry,{metric:null});
  expect(empty.fingerprint).toBe('- 2026-12-07 09:07 晚读');
  const filled=await f.goals.updateCheckin(goal,empty,{metric:amount});
  expect(filled.fingerprint).toBe(entry.fingerprint);
  await f.goals.updateCheckin(goal,filled,{metric:{...amount,value:1e-7},note:'改'});
  await f.goals.setMetric(await f.goal(),null);
  expect(f.files[path]).not.toMatch(/^(metric|unit):/m);
  expect(f.files[path]).toContain('[时长:: 0.0000001 分钟] 改');
  for(const value of [0,-1,NaN,Infinity]){
   await expect(f.goals.addCheckin(await f.goal(),{...input,metric:{...amount,value}})).rejects.toThrow();
  }
  await expect(f.goals.setMetric(await f.goal(),{name:'时长]',unit:'分'})).rejects.toThrow();
 });
 it('换单位按原组统计，空桶与全未填没有数值，错误计入未填',()=>{
  const entries=parseGoalCheckins('## 打卡\n'+['[时长:: 20 分钟]','[时长:: 30 分钟]','','[时长:: 0 分钟]','[时长:: -5 分钟]','[时长:: 半小时]'].map(s=>'- '+today+' '+s).join('\n'),path);
  const stats=goalMetricStats(entries,'week',today);
  expect(stats).toMatchObject({count:6,days:1,invalidCount:3,sum:50,filledCount:2,missingCount:4});
  expect(stats.buckets[0]).toMatchObject({key:today,count:6,level:4,primaryValue:50});
  expect(stats.buckets[1].primaryValue).toBeUndefined();
  const hours={name:'时长',unit:'小时'};
  const next=goalMetricStats(entries,'month',today,hours);
  expect(next).toMatchObject({sum:undefined,missingCount:6,otherGroups:[{...metric,sum:50,filledCount:2}]});
  expect(next.buckets[6].primaryValue).toBeUndefined();
  const changed=[...entries,{date:today,metric:{...hours,value:.25}}];
  expect(goalMetricStats(changed,'all',today,hours)).toMatchObject({sum:.25,missingCount:6,otherGroups:[{sum:50}]});
  expect(goalMetricStats(changed,'all',today).otherGroups).toHaveLength(2);
 });
 it('完整自然周、闰月、跨年九十天和连续月份',()=>{
  const entries=['2023-11-30','2023-12-01','2023-12-02','2024-02-25','2024-02-26','2024-02-29','2024-03-01'].map(date=>({date}));
  const stats=(range:Parameters<typeof goalMetricStats>[1])=>goalMetricStats(entries,range,'2024-02-29');
  expect(stats('week').buckets).toHaveLength(7);
  expect(stats('week').buckets.at(-1)?.key).toBe('2024-03-03');
  expect(stats('week').days).toBe(2);
  expect(stats('month').buckets).toHaveLength(29);
  expect(stats('last90').buckets).toHaveLength(90);
  expect(stats('last90').buckets[0].key).toBe('2023-12-02');
  expect(stats('last90').count).toBe(4);
  expect(stats('all').buckets.map(bucket=>[bucket.key,bucket.count])).toEqual([['2023-11',1],['2023-12',2],['2024-01',0],['2024-02',3]]);
 });
 it('关联笔记按进展去重，忽略自己、日记、禁用和无效链接',()=>{
  const records=scanRecords('## 记录\n### 09:30\n[[目标]] [[A]] [[A|别名]] [[B]] [[今日]] [[禁用]] [[无效]]\n### 10:00\n[[目标]] [[A]] [[C]]','今日.md',today);
  const data={allowed:(p:string)=>p!=='禁用.md',resolveLink:(raw:string)=>raw==='无效'?null:{kind:'note' as const,path:raw==='目标'?path:raw+'.md'}};
  const related=goalRelatedNotes([...records,records[0]],path,data);
  expect(related.map(item=>[item.title,item.count])).toEqual([['A',2],['C',1],['B',1]]);
  expect(related[0].records).toHaveLength(2);
 });
 it('周报汇总活动目标，子任务按实际完成日计，排除归档和无活动目标',async()=>{
  const f=fixture(header+body.replace('- [ ] 读书','- [ ] 读书\n  - [x] 摘录 ✅ '+today+'\n  - [x] 上周 ✅ 2026-12-06'));
  const goal=await f.goal();
  const active={...goal,completedDates:[],metric,checkins:parseGoalCheckins('## 打卡\n- '+today+' [时长:: 20 分钟]\n- '+today,path)};
  const zh={t:(key:MessageKey)=>msg('zh',key)};
  expect(weeklyGoalMarkdown(zh,weeklyGoalLines(zh,weeklyGoals([active],today)))).toBe('\n### 长期目标本周投入\n- 阅读 · 本周 1 天 · 已记 20 分钟 · 1 次未填\n');
  expect(weeklyGoalMarkdown(zh,[])).toBe('');
  expect(weeklyGoals([goal,active,{...goal,status:'completed'},{...goal,completedDates:[]}],today)).toMatchObject([
   {completed:1,stats:{days:0}},{completed:0,stats:{days:1,sum:20,missingCount:1}}
  ]);
 });
 it('方括号标签、单冒号标签与补卡前导时间不误判且往返无冲突',()=>{
  const doc='---\n---\n## 打卡\n- 2026-12-07 [10:30] 晨跑5公里\n- 2026-12-07 [清单: 工作] 阅读\n';
  const parsed=parseGoalCheckins(doc,path);
  expect(parsed).toHaveLength(2);
  expect(parsed[0]).toMatchObject({note:'[10:30] 晨跑5公里'});
  expect(parsed[0].time).toBeUndefined();
  expect(parsed[0].metric).toBeUndefined();
  expect(parsed[0].metricInvalid).toBeUndefined();
  expect(parsed[1]).toMatchObject({note:'[清单: 工作] 阅读'});
  expect(parsed[1].metric).toBeUndefined();
  expect(parsed[1].metricInvalid).toBeUndefined();
  const insertedBracket=insertCheckin('## 打卡\n',path,{date:today,note:'[10:30] 晨跑5公里'},'打卡');
  expect(insertedBracket.entry.note).toBe('[10:30] 晨跑5公里');
  const insertedTimeNote=insertCheckin('## 打卡\n',path,{date:'2026-12-06',note:'08:30 晨跑'},'打卡');
  expect(insertedTimeNote.entry).toMatchObject({date:'2026-12-06',time:'08:30',note:'晨跑'});
  const updated=changeCheckin(insertedBracket.text,path,insertedBracket.entry,{note:'[10:45] 加练'});
  expect(updated.entry?.note).toBe('[10:45] 加练');
 });
 it('长期目标 listCache 命中跳过重扫，单个目标改动后只重读变更文件',async()=>{
  const other=DEFAULT_GOAL_FOLDER+'/写作.md';
  const f=fixture();
  f.files[other]=header+'\n## 任务\n- [ ] 写作\n';
  const listSpy=vi.spyOn(f.data,'list');
  const readSpy=vi.spyOn(f.data,'read');
  const first=await f.goals.list(false);
  expect(first).toHaveLength(2);
  listSpy.mockClear();
  readSpy.mockClear();
  const second=await f.goals.list(false);
  const pinned=await f.goals.list(true);
  expect(second).toHaveLength(2);
  expect(pinned).toEqual([]);
  expect(listSpy).not.toHaveBeenCalled();
  expect(readSpy).not.toHaveBeenCalled();
  await f.data.process(path,text=>text.replace('- [ ] 读书','- [ ] 读书\n- [ ] 新任务'));
  listSpy.mockClear();
  readSpy.mockClear();
  const third=await f.goals.list(false);
  expect(third.find(g=>g.path===path)?.pending).toBe(2);
  expect(listSpy).toHaveBeenCalledTimes(1);
  expect(readSpy).toHaveBeenCalledTimes(1);
  expect(readSpy).toHaveBeenCalledWith(path);
 });
 it('goalBuckets all 范围遇到异常早年打卡时上限 240 个月不崩溃',()=>{
  const stats=goalMetricStats([{date:'0026-12-16'},{date:today}],'all',today);
  expect(stats.buckets).toHaveLength(240);
  expect(stats.buckets.at(-1)?.key).toBe('2026-12');
 });
});

describe('逐篇关联已有目标',()=>{
 it('保留当前目录、排除同目录其他文件，重复覆盖只显示一次且跟随改名',async()=>{
  const {data,goals,files}=fixture();
  const other='其他/阅读.md';
  files[other]=header+body;files['其他/绘画.md']=header;
  expect(await goals.list()).toHaveLength(1);
  expect(await goals.validateLink(other)).toBe(false);
  data.settings.linkedGoalPaths=[other];
  expect((await goals.list()).map(item=>item.path)).toEqual([path,other]);
  expect(goals.taskFile(other).owns()).toBe(true);
  expect(goals.owns('其他/绘画.md')).toBe(false);
  const target=DEFAULT_GOAL_FOLDER+'/改名.md';
  files[target]=files[other];delete files[other];
  expect(data.onRename(other,target)).toBe(true);
  expect(data.settings.linkedGoalPaths).toEqual([target]);
  expect((await goals.list()).map(item=>item.path).sort()).toEqual([path,target].sort());
  expect(data.onDelete(target)).toBe(true);
  expect(data.settings.linkedGoalPaths).toEqual([]);
 });
 it('拒绝非目标、越界、日记和被排除的路径，重新核对已变更的文件',async()=>{
  const {goals,files,data}=fixture('','打卡',p=>p.startsWith('日记/'));
  files['历史.md']=header.replace('active','completed');
  expect(await goals.validateLink('历史.md')).toBe(true);
  files['历史.md']='普通笔记';
  data.settings.linkedGoalPaths=['禁用/旧.md','日记/今天.md'];
  data.settings.policy.excludePaths=['禁用'];
  for(const p of ['历史.md','禁用/旧.md','日记/今天.md','../旧.md']){
   expect(goals.owns(p)).toBe(false);
   await expect(goals.validateLink(p)).rejects.toThrow();
  }
 });
});
