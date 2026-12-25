import { describe, it, expect } from 'vitest';
import { ancestorTrail, dailyTaskSummary, focusBoardRows, topLevelRows, queryRecords, smartRows, splitStates, subtreeDue } from '../src/workbench/query';
import { taskScheduleBucket } from '../src/workbench/scheduling';
import { emptyQuery, emptyTaskView, normalizeTaskViews, TASK_PAGE } from '../src/task-view-settings';
import type { WorkbenchRecord } from '../src/workbench/parse';

const row=(over:Partial<WorkbenchRecord>):WorkbenchRecord=>({path:'Daily/Workbench/2026-10-16.md',line:0,raw:'- [ ] x',text:'x',mark:' ',state:'pending',heading:'工作台',sections:['工作台','工作'],before:'',after:'',id:'x',list:'工作',depth:1,ancestors:[],children:[],version:'',title:'x',reference:'',priority:'normal',due:'',scheduled:'',note:'',noteLines:[],invalidDate:false,invalidScheduled:false,completed:'',cancelled:'',paused:'',spentMinutes:0,...over});
const tree=()=>{
 const goal=row({id:'goal',line:10,title:'目标'});
 const mid=row({id:'mid',line:11,title:'阶段',parentId:'goal',ancestors:['goal'],depth:2});
 const leaf=row({id:'leaf',line:12,title:'细项',parentId:'mid',ancestors:['goal','mid'],depth:3});
 goal.children=[mid];mid.children=[leaf];
 return {goal,mid,leaf};
};
const ids=(rows:WorkbenchRecord[])=>rows.map(item=>item.id);

describe('视图偏好落盘',()=>{
 it('原日记顺序作为显式排序保存，创建时间不会覆盖其他排序',()=>{
  const rows=[row({id:'old',line:1,title:'甲',due:'2026-10-15',priority:'high'}),row({id:'new',line:2,title:'乙',recordedAt:'2026-10-16T04:00:00.000Z'})];
  const sort=(sort:'source'|'manual'|'due'|'priority'|'title')=>ids(queryRecords(rows,{...emptyQuery(),sort},'2026-10-16',row=>row.title));
  expect(sort('source')).toEqual(['new','old']);for(const kind of ['manual','due','priority','title'] as const)expect(sort(kind)).toEqual(['old','new']);
  expect(normalizeTaskViews({k:{query:{sort:'manual'}}}).k.query.sort).toBe('manual');
 });
 it('默认视图：搜索、筛选、三态与首批条数',()=>{
  expect(emptyTaskView()).toEqual({query:{text:'',priority:'all',date:'all',sort:'source'},state:'active',range:'all',limit:TASK_PAGE});
  expect(TASK_PAGE).toBe(8);
 });
 it('空值与损坏结构回落到空表',()=>{
  expect(normalizeTaskViews(undefined)).toEqual({});
  expect(normalizeTaskViews('x')).toEqual({});
  expect(normalizeTaskViews({a:null,b:3,c:[]})).toEqual({});
 });
 it('已知取值原样保留',()=>{
  const views=normalizeTaskViews({'list:阅读':{query:{text:'并发',priority:'high',date:'overdue',sort:'due'},state:'done',range:'week',limit:24}});
  expect(views['list:阅读']).toEqual({query:{text:'并发',priority:'high',date:'overdue',sort:'due'},state:'done',range:'week',limit:24});
 });
 it('未知枚举值逐字段回落，条数收敛到 [8, 400]',()=>{
  const views=normalizeTaskViews({'smart:today':{query:{text:7,priority:'urgent',date:'yesterday',sort:'random'},state:'nope',range:'month',limit:-3}});
  expect(views['smart:today']).toEqual({query:{text:'',priority:'all',date:'all',sort:'source'},state:'active',range:'all',limit:TASK_PAGE});
  expect(normalizeTaskViews({k:{limit:9999}}).k.limit).toBe(400);
  expect(normalizeTaskViews({k:{limit:3}}).k.limit).toBe(TASK_PAGE);
 });
});

describe('智能清单的成员是节点（D7）',()=>{
 const today='2026-10-16';
 it('全部任务＝当前范围内每个节点各自成行，父行在子行之前',()=>{
  const {goal,mid,leaf}=tree();
  expect(ids(smartRows([goal],'all',today))).toEqual(['goal','mid','leaf']);
  expect(ids(smartRows([goal],'today',today))).toEqual([]);
  expect(leaf.parentId).toBe('mid');
 });
 it('今天到期 / 已逾期只看自身日期，且不含已完成与已取消的节点',()=>{
  const {goal,mid,leaf}=tree();
  leaf.due=today;mid.due='2026-10-01';goal.state='done';goal.due=today;
  goal.children[0].state='abandoned';
  expect(ids(smartRows([goal],'today',today))).toEqual(['leaf']);
  expect(ids(smartRows([goal],'overdue',today))).toEqual([]);
 });
 it('页签数字＝未完成节点数（父节点不因后代到期而入榜，也不重复计数）',()=>{
  const {goal,mid,leaf}=tree();
  leaf.due=today;
  const all=smartRows([goal],'all',today);
  expect(splitStates(all).active.length).toBe(3);
  expect(splitStates(smartRows([goal],'today',today)).active.length).toBe(1);
  goal.state='done';
  expect(splitStates(smartRows([goal],'all',today)).active.length).toBe(2);
 });
 it('跨日记仍按记录日期倒序、同日内按行号升序（父行天然排在子行之前）',()=>{
  const {goal,mid,leaf}=tree();
  const older=row({id:'old',line:3,path:'Daily/Workbench/2026-10-15.md',title:'更早'});
  const sorted=queryRecords(smartRows([older,goal],'all',today),emptyQuery(),today,item=>item.title);
  expect(ids(sorted)).toEqual(['goal','mid','leaf','old']);
 });
 it('未来日期不进今天到期，也不进已逾期；无日期节点只出现在全部任务',()=>{
  const {goal,mid,leaf}=tree();
  leaf.due='2026-10-20';mid.due='';
  expect(ids(smartRows([goal],'today',today))).toEqual([]);
  expect(ids(smartRows([goal],'overdue',today))).toEqual([]);
  expect(ids(smartRows([goal],'all',today))).toEqual(['goal','mid','leaf']);
 });
});

describe('子树到期提示',()=>{
 const today='2026-10-16';
 it('只数子树内命中且未完成的后代，不含自身',()=>{
  const {goal,mid,leaf}=tree();
  goal.due=today;leaf.due=today;
  expect(ids(subtreeDue(goal,'today',today))).toEqual(['leaf']);
  expect(ids(subtreeDue(mid,'today',today))).toEqual(['leaf']);
  expect(ids(subtreeDue(leaf,'today',today))).toEqual([]);
 });
 it('已完成 / 已取消的后代不再贡献，未来日期与另一类都不混入',()=>{
  const {goal,mid,leaf}=tree();
  mid.due='2026-10-01';leaf.due='2026-10-20';leaf.state='done';
  expect(subtreeDue(goal,'today',today)).toEqual([]);
  expect(ids(subtreeDue(goal,'overdue',today))).toEqual(['mid']);
 });
});

describe('面包屑取祖先名（D7）',()=>{
 const lookup=(rows:WorkbenchRecord[])=>(id:string)=>rows.find(item=>item.id===id);
 it('两层祖先按从外到内拼接，完整路径含来源清单',()=>{
  const {goal,mid,leaf}=tree();
  expect(ancestorTrail(leaf,lookup([goal,mid,leaf]))).toEqual({text:'目标 › 阶段',full:'工作 › 目标 › 阶段'});
  expect(ancestorTrail(mid,lookup([goal,mid,leaf]))).toEqual({text:'目标',full:'工作 › 目标'});
 });
 it('根节点没有祖先名，调用方据此不渲染面包屑',()=>{
  const {goal,mid,leaf}=tree();
  expect(ancestorTrail(goal,lookup([goal,mid,leaf]))).toEqual({text:'',full:'工作'});
 });
});

describe('今日聚焦与进行中筛选',()=>{
 const today='2026-10-16';
 it('聚焦列表按最上层命中项分组，置顶父任务带上已完成子项，跨层命中不重复',()=>{
  const {goal,mid,leaf}=tree();
  goal.pinned=true;goal.focused=true;mid.state='done';leaf.due=today;
  const roots=()=>topLevelRows(splitStates(smartRows([goal],'focus',today)).active);
  expect(ids(roots())).toEqual(['goal']);
  expect(roots()[0].children[0]).toBe(mid);
  goal.focused=false;
  expect(ids(roots())).toEqual(['leaf']);
  mid.state='pending';mid.focused=true;
  expect(ids(roots())).toEqual(['mid']);
  goal.state='doing';
  expect(ids(roots())).toEqual(['goal']);
 });
 it('聚焦列表在分页前合并父子项，兄弟任务可以单独聚焦',()=>{
  const {goal,mid,leaf}=tree();
  const sibling=row({id:'sibling',parentId:'goal',ancestors:['goal'],depth:2,focused:true});
  goal.children.push(sibling);mid.focused=true;leaf.state='doing';
  const rows=splitStates(smartRows([goal],'focus',today));
  expect(ids(topLevelRows(rows.active))).toEqual(['mid','sibling']);
  expect(ids(rows.doing)).toEqual(['leaf']);
 });
 it('只关注父任务时聚焦计数仅含父项，看板仍保留独立子卡片',()=>{
  const {goal}=tree();
  goal.focused=true;
  expect(ids(smartRows([goal],'focus',today))).toEqual(['goal']);
  expect(ids(focusBoardRows([goal],today))).toEqual(['goal','mid','leaf']);
 });
 it('随父任务显示不改变独立星标和收口范围，取消关注后保留自身命中的任务',()=>{
  const {goal,mid,leaf}=tree();
  goal.focused=true;leaf.due=today;
  expect(ids(smartRows([goal],'focus',today))).toEqual(['goal','leaf']);
  expect(ids(focusBoardRows([goal],today))).toEqual(['goal','mid','leaf']);
  expect(mid.focused).toBeFalsy();
  expect(ids(dailyTaskSummary([goal],today).focus)).toEqual(['goal','leaf']);
  goal.focused=false;goal.state='doing';
  expect(ids(smartRows([goal],'focus',today))).toEqual(['goal','leaf']);
  goal.state='pending';goal.due=today;
  expect(ids(smartRows([goal],'focus',today))).toEqual(['goal','leaf']);
  goal.due='';mid.focused=true;leaf.due='';
  expect(ids(smartRows([goal],'focus',today))).toEqual(['mid']);
  expect(ids(focusBoardRows([goal],today))).toEqual(['mid','leaf']);
 });
 it('看板中暂停、完成、取消的任务不随父任务显示，已结束的关注任务不带入后代',()=>{
  const {goal,mid,leaf}=tree();
  goal.focused=true;
  for(const state of ['done','abandoned','paused'] as const){
   mid.state=state;leaf.state=state;
   expect(ids(focusBoardRows([goal],today))).toEqual(['goal']);
   goal.state=state;mid.state='pending';leaf.state='pending';
   expect(splitStates(focusBoardRows([goal],today)).active).toEqual([]);
   goal.state='pending';
  }
 });
 it('今日聚焦自动包含手动关注、进行中、今天到期与已逾期未完成任务',()=>{
  const items=[
   row({id:'star',title:'星标',focused:true}),
   row({id:'doing',title:'进行中',state:'doing'}),
   row({id:'today',title:'今日截止',due:today}),
   row({id:'overdue',title:'逾期',due:'2026-10-14'}),
   row({id:'later',title:'以后',due:'2026-10-20'}),
   row({id:'done-today',title:'已完成今日',state:'done',due:today})
  ];
  expect(ids(smartRows(items,'focus',today))).toEqual(['star','doing','today','overdue']);
  const split=splitStates(items);
  expect(ids(split.doing)).toEqual(['doing']);
  expect(ids(split.active)).toContain('doing');
  expect(ids(smartRows(items,'board',today))).toEqual(ids(items));
 });
 it('置顶任务在各类排序下保持在最前，完成排序仍按完成时间',()=>{
  const items=[
   row({id:'a',line:1,title:'甲',due:'2026-10-10',priority:'highest',completed:'2026-10-15'}),
   row({id:'b',line:2,title:'乙',due:'2026-10-20',priority:'low',pinned:true,completed:'2026-10-10'}),
   row({id:'c',line:3,title:'丙',due:'2026-10-18',priority:'medium',pinned:true,completed:'2026-10-12'}),
  ];
  for(const sort of ['source','manual','due','priority','title'] as const){
   const ordered=ids(queryRecords(items,{...emptyQuery(),sort},today,item=>item.title));
   expect(ordered.slice(0,2).sort()).toEqual(['b','c']);
   expect(ordered[2]).toBe('a');
  }
  expect(ids(queryRecords(items,{...emptyQuery(),sort:'due'},today,item=>item.title))).toEqual(['c','b','a']);
  expect(ids(queryRecords(items,{...emptyQuery(),sort:'completed'},today,item=>item.title))).toEqual(['a','c','b']);
 });
 it('计划日期（⏳）参与聚焦、排期归桶与 dated 筛选，且推迟计划日不掩盖真实截止逾期',()=>{
  const items=[
   row({id:'sched-today',title:'今日计划',scheduled:today,due:'2026-10-25'}),
   row({id:'sched-past',title:'往期计划',scheduled:'2026-10-14'}),
   row({id:'deferred-overdue',title:'逾期但延后计划',due:'2026-10-12',scheduled:'2026-10-18'}),
   row({id:'undated',title:'无日期'}),
  ];
  expect(ids(smartRows(items,'focus',today))).toEqual(['sched-today','sched-past']);
  expect(ids(smartRows(items,'today',today))).toEqual(['sched-today']);
  expect(ids(smartRows(items,'overdue',today))).toEqual(['deferred-overdue']);
  expect(ids(smartRows(items,'due',today))).toEqual(['sched-past','sched-today','deferred-overdue']);
  expect(ids(queryRecords(items,{...emptyQuery(),date:'dated'},today,item=>item.title))).toEqual(['sched-today','sched-past','deferred-overdue']);
  expect(ids(queryRecords(items,{...emptyQuery(),date:'undated'},today,item=>item.title))).toEqual(['undated']);
  expect(ids(queryRecords(items,{...emptyQuery(),date:'overdue'},today,item=>item.title))).toEqual(['deferred-overdue']);
  expect(taskScheduleBucket(items[0],today)).toBe('today');
  expect(taskScheduleBucket(items[1],today)).toBe('today');
  expect(taskScheduleBucket(items[2],today)).toBe('week');
  expect(taskScheduleBucket(items[3],today)).toBe('undated');
 });
});
