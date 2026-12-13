import { describe, expect, it } from 'vitest';
import { CaptureService } from '../src/capture-service';
import { WorkbenchService } from '../src/workbench/service';
import { HomeDataService } from '../src/data-service';
import { RelatedRecordIndex, taskCapture } from '../src/related-records';
import { goalActivity, progressKind } from '../src/workbench/goal-checkins';
import { walk } from '../src/workbench/tree';
import { scanRecords } from '../src/record-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { goalReviewIndex, lastWeekPending, splitReviewTasks, weeklyReview, collectGoalReviewEvidence, currentPlanStart, describePlan, evaluateGoalPlan, goalReviewHeading, insertGoalReview, nextPlanStart, parseGoalReviews, planPeriodBounds, planProgress, readGoalPlan, renderGoalReviewMarkdown, reviewContext, reviewSummary, type GoalPlan } from '../src/workbench/goal-reviews';
import { DEFAULT_GOAL_FOLDER, LongTermGoals } from '../src/workbench/long-term-goals';
import { GOAL_TASK_SECTION, scanWorkbench } from '../src/workbench/parse';

const path=DEFAULT_GOAL_FOLDER+'/英语.md';
const from='2026-12-07',to='2026-12-13';
const plan:GoalPlan={cadence:'weekly',kind:'days',target:4,since:from};
const metric={name:'时长',unit:'分钟'};
const range={from,to,kind:'week' as const};
const markdown='### '+from+' 至 '+to+'\n\n投入事实\n\n- 下次怎么改：先复述';
const header='---\ntype: long-term-goal\nstatus: active\ncustom: "原样" # 保留\n---\n';
const body='自由正文\n## 任务\n- [x] 无日期\n- [x] 连读 ✅ '+from+'\n- [x] 旧 ✅ 2026-12-06\n- [ ] 未做\n## 打卡\n- '+from+' [时长:: 60 分钟]\n## 结尾\n保留';
const draft={useful:'',blocker:'',nextAdjustment:'',links:[],tasks:[]};

function fixture(text=header+body){
 const files:Record<string,string>={[path]:text};
 const store:SafeStore={
  async children(){return Object.keys(files).map(path=>({path,folder:false}));},
  async read(p){return files[p];},
  async stat(p){return p in files?{path:p,folder:false}:p.endsWith('.md')?null:{path:p,folder:true};},
  async process(p,apply){return files[p]=apply(files[p]);},
  async create(p,text){files[p]=text;},
  async trash(p){delete files[p];},
  async mkdir(){},async metadata(){return {};}
 };
 const data=new HomeDataService(store,defaultSettings());
 const goals=new LongTermGoals(data,{
  parse:source=>Object.fromEntries(source.trim().split(/\r?\n/).map(row=>row.split(': '))),
  stringify:()=>{throw Error('禁止重排 YAML');}
 },()=>false);
 return {goals,files,data,store,goal:async()=>(await goals.list())[0]};
}

describe('自然周期',()=>{
 it('周一、闰月与跨年',()=>{
  expect(currentPlanStart('weekly',to)).toBe(from);
  expect(planPeriodBounds('weekly','2027-01-01')).toEqual({from:'2026-12-28',to:'2027-01-03'});
  expect(planPeriodBounds('monthly','2024-02-29')).toEqual({from:'2024-02-01',to:'2024-02-29'});
  expect(nextPlanStart('monthly','2026-12-31')).toBe('2027-01-01');
  expect(nextPlanStart('weekly',from)).toBe('2026-12-14');
 });
 it('天数去重、次数累加、超额不截断',()=>{
  const entries=[7,7,8,9,10,11,14].map(n=>({date:'2026-12-'+String(n).padStart(2,'0')}));
  const days=evaluateGoalPlan(entries,plan,range,undefined,to);
  expect(days).toMatchObject({actual:5,percent:125,applicable:true,pending:false});
  expect(planProgress(days,'zh')).toBe('本周 5/4 天 · 125%');
  expect(planProgress(days,'zh',true)).toBe('5/4 天');
  expect(evaluateGoalPlan(entries,{...plan,kind:'count'},range,undefined,to).percent).toBe(150);
  expect(evaluateGoalPlan(entries,plan,range,undefined,from).actual).toBe(1);
 });
 it('生效前、跨期、范围不匹配、未设计划只报事实',()=>{
  const future=evaluateGoalPlan([{date:from}],{...plan,since:'2026-12-14'},range,undefined,to);
  expect(future).toMatchObject({pending:true,applicable:false,since:'2026-12-14',actual:1,percent:undefined});
  expect(planProgress(future,'zh')).toContain('2026-12-14');
  expect(planProgress(future,'zh',true)).toBe('');
  expect(evaluateGoalPlan([],plan,{...planPeriodBounds('weekly','2026-12-14'),kind:'custom'},undefined,to).applicable).toBe(false);
  for(const dates of [{from:'2026-12-01',to},{from,to:'2026-12-14'},{from,to:from}]){
   const result=evaluateGoalPlan([],plan,{...dates,kind:'custom'},undefined,to);
   expect(result.applicable).toBe(false);
   expect(planProgress(result,'zh')).toBe('');
  }
  expect(evaluateGoalPlan([],{...plan,since:'2026-12-09'},range,undefined,to).percent).toBeUndefined();
  expect(evaluateGoalPlan([],plan,{...range,kind:'month'},undefined,to).percent).toBeUndefined();
  expect(planProgress(evaluateGoalPlan([],undefined,range),'zh')).toBe('');
  expect(readGoalPlan({plan_cadence:'weekly',plan_kind:'count',plan_target:0,plan_since:from})).toBeUndefined();
 });
 it('只计算有效主指标，漏填与待核对均不下结论',()=>{
  const p:GoalPlan={...plan,kind:'metric',cadence:'monthly',target:30,since:'2026-12-01'};
  const period={...planPeriodBounds('monthly',from),kind:'month' as const};
  const value={date:from,metric:{...metric,value:20}};
  const calc=(entries:Parameters<typeof evaluateGoalPlan>[0])=>evaluateGoalPlan(entries,p,period,metric,to);
  expect(calc([value])).toMatchObject({percent:67,incomplete:false});
  expect(planProgress(calc([value]),'zh')).toBe('本月 20/30 分钟 · 67%');
  expect(describePlan(p,undefined,'zh')).toBe('每月 30 指标累计');
  expect(describePlan({...plan,kind:'count'},metric,'zh')).toBe('每周 4 次');
  for(const entry of [{date:from},{date:from,metricInvalid:true as const},{date:from,metric:{...metric,unit:'小时',value:1}}]){
   expect(calc([entry,value])).toMatchObject({incomplete:true,percent:undefined,actual:20});
   expect(planProgress(calc([entry,value]),'zh')).toBe('本月 20 分钟 · 数据不全');
   expect(planProgress(calc([entry]),'zh')).toBe('本月 数据不全');
  }
 });
});

describe('复盘快照',()=>{
 it('跳过围栏、相邻正文和无效日期，按结束日回显最近决定，同期取最后一份',()=>{
  const previous='### 2026-11-30 to 2026-12-06\n- Next adjustment: Read';
  const text=['## Stage Reviews',previous,'### 2026-02-30 ~ 2026-03-01','~~~',markdown,'~~~',markdown,markdown.replace(' 至 ','~'),'- 其他：说明','## 任务',previous].join('\n');
  const reviews=parseGoalReviews(text,path);
  expect(reviews).toHaveLength(3);
  expect(reviewContext(reviews,from,to)).toMatchObject({previous:{line:1,nextAdjustment:'Read'},existing:{heading:from+'~'+to,summaryLine:'投入事实',nextAdjustment:'先复述'}});
  expect(reviewContext(reviews,to,to).existing).toBeUndefined();
 });
 it('保留 BOM、换行、任务、打卡及自定义属性，改计划和清除计划不改变快照',async()=>{
  const original='\uFEFF'+(header+body).replaceAll('\n','\r\n');
  const f=fixture(original);
  const goal=await f.goal();
  await f.goals.setPlan(goal,plan);
  const planned=await f.goal();
  expect(planned.plan).toEqual(plan);
  expect(planned.version).toContain('custom: "原样" # 保留\r\nplan_cadence: weekly');
  const line=await f.goals.appendGoalReview(planned,markdown);
  const saved=await f.goal();
  expect(saved.reviews[0].line).toBe(line);
  expect(saved.version.split('\r\n')[line]).toBe(markdown.split('\n')[0]);
  await f.goals.setPlan(saved,{...plan,target:5,since:'2026-12-14'});
  expect((await f.goal()).version.split('## 阶段复盘')[1]).toBe(saved.version.split('## 阶段复盘')[1]);
  await f.goals.setPlan(await f.goal(),null);
  expect(f.files[path].startsWith(original)).toBe(true);
  expect(f.files[path]).not.toContain('plan_');
 });
 it('英文复盘节底部插入，拒绝多节、畸形、未闭合围栏与跨节注入',()=>{
  const source='## Stage Reviews\n自由内容\n## 任务\n任务';
  expect(goalReviewHeading(source)).toBe('Stage Reviews');
  expect(goalReviewHeading('')).toBe('阶段复盘');
  const result=insertGoalReview(source,path,markdown);
  expect(result.text).toBe('## Stage Reviews\n自由内容\n\n'+markdown+'\n\n## 任务\n任务');
  for(const text of [source+'\n## 阶段复盘','~~~'])expect(()=>insertGoalReview(text,path,markdown)).toThrow();
  for(const section of ['### 错误',markdown+'\n## 覆盖','正文'])expect(()=>insertGoalReview(source,path,section)).toThrow();
 });
 it('冲突与归档不可提交，独立笔记保留双链且不覆盖',async()=>{
  const f=fixture();
  const goal=await f.goal();
  await expect(f.goals.setPlan(goal,{...plan,kind:'metric'})).rejects.toThrow();
  await expect(f.goals.setPlan(goal,{...plan,target:-1})).rejects.toThrow();
  const file=await f.goals.createGoalReview(goal,from,to,markdown);
  expect(f.files[file]).toBe('[[英语]]\n\n'+markdown+'\n');
  const indexed=await f.goal();
  expect(indexed.reviews).toHaveLength(1);
  expect(indexed.reviews[0]).toMatchObject({noteLink:'英语 · '+from+' ~ '+to,nextAdjustment:'先复述'});
  expect(f.goals.reviewTarget(indexed.reviews[0])).toEqual({kind:'note',path:file,line:0});
  expect((await f.goals.fullReview(indexed.reviews[0])).summaryLine).toBe('投入事实');
  expect(indexed.version).not.toContain('投入事实');
  await expect(f.goals.createGoalReview(goal,from,to,'覆盖')).rejects.toThrow();
  expect(f.files[file]).toContain(markdown);
  await expect(f.goals.appendGoalReview({...goal,status:'completed'},markdown)).rejects.toThrow();
  f.files[path]+='\n外部更新';
  await expect(f.goals.appendGoalReview(goal,markdown)).rejects.toThrow();
  await expect(f.goals.setPlan(goal,plan)).rejects.toThrow();
  await expect(f.goals.createGoalReview(goal,from,from,markdown)).rejects.toThrow();
  expect(f.files[path]).toBe(indexed.version+'\n外部更新');
 });
 it('任务只按完成日期，日记星标优先、去重、原生定位与关联笔记',async()=>{
  const f=fixture();
  const goal=await f.goal();
  const diary='Daily/'+from+'.md';
  f.files[diary]='## 记录\n### 09:00\n[[英语]] [[材料]]\n### 08:12:23\n[[英语]] 复述 [[材料]]\n<!-- wb:star -->';
  f.files['Notes/材料.md']='';
  await f.data.ensureLinkCandidates();
  const records=scanRecords(f.files[diary],diary,from);
  const tasks=scanWorkbench(goal.version,path,GOAL_TASK_SECTION).items;
  const input={goal:{...goal,plan},from,to,tasks,records:[...records,...records],data:f.data,today:to};
  const e=collectGoalReviewEvidence(input);
  expect(e.completedTasks.map(task=>task.title)).toEqual(['连读']);
  expect(e.undatedCompletedTasks.map(task=>task.title)).toEqual(['无日期']);
  expect(e.progress).toHaveLength(2);
  expect(e.progress[0].link).toBe('[[2026-12-07#08:12:23|英语 复述 材料]]');
  expect(e.relatedNotes.map(note=>note.count)).toEqual([2]);
  const selected={...draft,links:[e.progress[0].link],tasks:['连读'],blocker:'卡住',nextAdjustment:'调整\n## 不另开节'};
  const md=renderGoalReviewMarkdown(e,selected);
  expect(md).toContain('本周打卡 1/4 天（25%）');
  expect(md).toContain('60 分钟');
  expect(md).toContain('计划：每周 4 天。');
  expect(md).toContain('- 关键证据：\n  - '+selected.links[0]+'\n  - 连读\n- 问题与卡点：卡住\n- 下次怎么改：\n  - 调整\n  - ## 不另开节');
  expect(md).not.toMatch(/undefined|什么有用/);
  expect(renderGoalReviewMarkdown(e,selected,'en')).toContain('- Next adjustment:');
  const monthly={...plan,cadence:'monthly' as const,since:'2026-12-01'};
  const month=collectGoalReviewEvidence({...input,goal:{...goal,plan:monthly},...planPeriodBounds('monthly',from)});
  expect(reviewSummary(month,'en')).toContain('Monthly');
  const ambiguous=collectGoalReviewEvidence({...input,records:[{...records[0],ambiguous:true}],data:{
   allowed:()=>true,resolveLink:raw=>raw==='英语'?{kind:'note',path}:null,sanitize:()=>({text:'',links:[]})
  }});
  expect(ambiguous.progress[0].link).toBe('[[Daily/'+from+'|09:00]]');
  const project=collectGoalReviewEvidence({...input,goal:{...goal,checkins:[]},records:[]});
  expect(renderGoalReviewMarkdown(project,draft)).toContain('完成 1 项任务，总进度 3/4。');
  expect(renderGoalReviewMarkdown(project,draft)).not.toMatch(/计划|打卡|undefined/);
  const empty=collectGoalReviewEvidence({...input,goal:{...goal,checkins:[]},records:[],tasks:[]});
  expect(renderGoalReviewMarkdown(empty,{...draft,useful:'经验'})).toBe('### '+from+' 至 '+to+'\n\n- 有效做法：经验');
  expect(reviewSummary(collectGoalReviewEvidence({...input,goal}),'zh')).not.toContain('%');
  const partial=collectGoalReviewEvidence({...input,goal:{...goal,metric,plan:{...plan,kind:'metric'},checkins:[...goal.checkins,{...goal.checkins[0],metric:undefined}]}});
  expect(reviewSummary(partial,'zh')).toContain('数据不全');
  expect(reviewSummary(partial,'zh')).not.toContain('%');
  expect(()=>collectGoalReviewEvidence({...input,goal:{...goal,path:'.excluded'}})).toThrow();
 });
});

describe('复盘证据与任务记一笔',()=>{
 it('无打卡的项目按当前状态汇总，保留父任务备注和子任务，过期按今天判断',async()=>{
  const f=fixture(header+[
   '## 任务','- [/] 整理','  > 等待反馈','  - [x] 初稿 ✅ '+from,'- [ ] 延误 📅 '+from,
   '- [ ] 今天 📅 '+to,'- [ ] 无日期','- [=] 等待','- [-] 作废','- [x] 历史 ✅ 2026-12-01'
  ].join('\n'));
  const goal=await f.goal();
  const tasks=scanWorkbench(goal.version,path,GOAL_TASK_SECTION).items.flatMap(row=>[...walk(row)]);
  const e=collectGoalReviewEvidence({goal,tasks,from,to:from,today:to,records:[],data:f.data});
  expect(e).toMatchObject({shape:'project',doneTasks:2,totalTasks:7});
  expect(e.blockerTasks.map(task=>task.state)).toEqual(['doing','pending','paused','abandoned']);
  expect(e.blockerTasks[0]).toMatchObject({note:'等待反馈',children:[{title:'初稿',state:'done'}]});
  expect(e.blockerTasks[1]).toMatchObject({title:'延误',due:from});
  expect(e.completedTasks.map(task=>task.title)).toEqual(['初稿']);
 });
 it('习惯汇总当天重复打卡，短注和数值入选，忽略超出周期及未来打卡',async()=>{
  const f=fixture(header+['## 打卡','- 2026-12-06 旧','- '+from+' 08:00 晨练','- '+from+' 18:00 [时长:: 10 分钟]',
   '- 2026-12-09','- '+to+' 未来'].join('\n'));
  const goal={...await f.goal(),checkinEnabled:true};
  const input={goal,from,to,today:'2026-12-10',tasks:[],records:[],data:f.data};
  const e=collectGoalReviewEvidence(input);
  expect(e.shape).toBe('habit');
  expect(e.stats).toMatchObject({count:3,days:2,sum:10});
  expect(e.rhythm.map(day=>day.count)).toEqual([2,0,1,0,0,0,0]);
  expect(e.checkinsWithNotes).toMatchObject([{metric:{value:10}},{note:'晨练'}]);
  const tasks=scanWorkbench(header+body,path,GOAL_TASK_SECTION).items;
  expect(collectGoalReviewEvidence({...input,tasks:tasks.slice(0,1)}).shape).toBe('habit');
  expect(collectGoalReviewEvidence({...input,tasks}).shape).toBe('skill');
  expect(collectGoalReviewEvidence({...input,tasks:tasks.slice(0,1),goal:{...goal,metric}}).shape).toBe('skill');
 });
 it('记一笔使用安全别名、日记自定义章节和可选参考，中文与英文都回流到对应目标',async()=>{
  const f=fixture();
  const diary='Daily/'+from+'.md';
  f.files[diary]='';
  f.files['Notes/材料.md']='';
  await f.data.ensureLinkCandidates();
  const target=await f.data.shortestLinkPath(path);
  const file=await f.data.shortestLinkPath(diary);
  const lesson=taskCapture('lesson','zh',target,'任务','[复述] | 自测');
  const issue=taskCapture('issue','en',file,'工作台','卡点',target);
  expect(lesson).toBe('经验：[[英语#任务|复述 自测]]\n');
  expect(issue).toBe('Issue: [['+from+'#工作台|卡点]] · [[英语]]\n');
  expect(taskCapture('progress','zh',file,'清单','整理')).toBe('进展：[['+from+'#清单|整理]]\n');
  expect(taskCapture('progress','en',target,'任务','Read')).toBe('Progress: [[英语#任务|Read]]\n');
  expect(taskCapture('lesson','en',file,'Work','Read',target)).toBe('Lesson: [['+from+'#Work|Read]] · [[英语]]\n');
  expect(taskCapture('issue','zh',target,'任务','整理')).toBe('问题：[[英语#任务|整理]]\n');
  expect(['Lesson: 内容','问题:内容','正文中的经验：说明','普通双链','原草稿\n经验：新记录'].map(progressKind)).toEqual(['lesson','issue','progress','progress','lesson']);
  const records=scanRecords(['## 记录','### 12:00','[[英语]] 日常','### 11:00',lesson+'重复两遍 [[材料]]','### 10:00',issue+'节奏快','### 09:00','Progress: [[英语]]','<!-- wb:star -->'].join('\n'),diary,from);
  const index=new RelatedRecordIndex(records,f.data);
  const task=scanWorkbench('## 任务\n- [ ] 复述 自测',path,GOAL_TASK_SECTION).items[0];
  expect(index.forTask(task).progress.map(record=>record.heading)).toEqual(['11:00']);
  expect(index.forTask({...task,title:'其他任务'}).progress).toEqual([]);
  const timeline=goalActivity(path,[],records,f.data);
  expect(timeline.map(row=>row.kind==='progress'&&row.signal)).toEqual(['progress','lesson','issue','progress']);
  const goal={...await f.goal(),checkinEnabled:true};
  const e=collectGoalReviewEvidence({goal,from,to,today:to,records,tasks:[],data:f.data});
  expect(e.shape).toBe('skill');
  expect(e.progress.map(row=>row.kind)).toEqual(['progress','lesson','issue','progress']);
  expect(e.progress[0].record.starred).toBe(true);
  expect(e.progress[1].link).toContain('重复两遍');
  expect(e.relatedNotes.map(note=>note.title)).toEqual(['材料']);
 });
 it('中英复盘状态、三段多行内容、完整正文和同期摘要逐项回读',async()=>{
  const f=fixture();
  const goal=await f.goal();
  const e=collectGoalReviewEvidence({goal,from,to,today:to,tasks:[],records:[],data:f.data});
  const fields={useful:'先复述\n再自测',blocker:'听力\n语速',nextAdjustment:'放慢\n拆分'};
  for(const locale of ['zh','en'] as const){
   const md=renderGoalReviewMarkdown(e,{...draft,...fields,status:'有卡点',blocker:'- 听力\r\n- 语速'},locale);
   expect(md).toContain(locale==='zh'?'状态：有卡点｜':'Status: Blocked | ');
   expect(md).toContain((locale==='zh'?'- 有效做法：':'- What worked:')+'\n  - 先复述\n  - 再自测');
   expect(md).toContain((locale==='zh'?'- 问题与卡点：':'- Blockers & issues:')+'\n  - 听力\n  - 语速');
   const saved=insertGoalReview(goal.version,path,md);
   const [snapshot]=parseGoalReviews(saved.text+'\n## 不属于复盘\n尾部',path);
   expect(snapshot).toMatchObject({...fields,status:locale==='zh'?'有卡点':'Blocked',summaryLine:reviewSummary(e,locale),body:md.split('\n').slice(1).join('\n').trim()});
  }
 });
});

describe('跨周期复盘',()=>{
 it('上期核对紧跟摘要，三态双语可回读，只有核对时不污染摘要',async()=>{
  const f=fixture(header);
  const goal=await f.goal();
  const e=collectGoalReviewEvidence({goal,from,to,today:to,tasks:[],records:[],data:f.data});
  for(const [key,zh,en] of [['reviewMet','做到了','Done'],['reviewPartial','部分做到','Partial'],['reviewMissed','没做到','Missed']] as const){
   for(const locale of ['zh','en'] as const){
    const fields={...draft,previousCheck:key,previousAdjustment:'先复述\n再自测'};
    const md=renderGoalReviewMarkdown(e,{...fields,status:'顺畅'},locale);
    const check=locale==='zh'?zh+'（先复述）':en+' (先复述)';
    expect(md).toContain((locale==='zh'?'状态：顺畅\n上期约定核对：':'Status: On track\nPrevious check: ')+check);
    const [review]=parseGoalReviews('## 阶段复盘\n'+renderGoalReviewMarkdown(e,fields,locale),path);
    expect(review.previousCheck).toBe(check);
    expect(review.summaryLine).toBeUndefined();
   }
  }
  expect(renderGoalReviewMarkdown(e,{...draft,previousCheck:'reviewMet'})).not.toContain('核对');
 });
 it('独立笔记保留多行调整，英文索引可回看，复盘覆盖本周和上周',async()=>{
  const f=fixture(header+body);
  const goal=await f.goal();
  const english='### '+from+' to '+to+'\n\nStatus: Blocked | Facts\n- What worked: Read\n- Next adjustment:\n  - Listen\n  - Speak';
  const file=await f.goals.createGoalReview(goal,from,to,english);
  expect(goalReviewIndex(english,file)).toBe('### '+from+' to '+to+'\n- Separate review: [[英语 · '+from+' ~ '+to+']]\n- Next adjustment:\n  - Listen\n  - Speak');
  const saved=await f.goal();
  expect(saved.reviews[0].nextAdjustment).toBe('Listen\nSpeak');
  expect((await f.goals.fullReview(saved.reviews[0])).useful).toBe('Read');
  expect(weeklyReview(saved.reviews,from,'2026-12-09')).toBe(saved.reviews[0]);
  expect(weeklyReview([{...saved.reviews[0],to:from}],from,from)).toBeDefined();
  expect(weeklyReview(saved.reviews,'2026-12-14','2026-12-15')).toBeUndefined();
  expect(lastWeekPending(saved,'2026-12-14',[],f.data)).toBe(false);
  expect(()=>f.goals.reviewTarget({...saved.reviews[0],noteLink:'Private/secret'})).toThrow();
 });
 it('目标在创建独立笔记时发生冲突，只回收本次未改动的文件',async()=>{
  for(const changed of [true,false]){
   const f=fixture(),goal=await f.goal();
   const file=f.goals.reviewPath(goal,from,to);
   f.store.create=async(p,text)=>{f.files[p]=changed?'外部改写':text;f.files[path]+='新正文';};
   await expect(f.goals.createGoalReview(goal,from,to,markdown)).rejects.toThrow();
   expect(f.files[file]).toBe(changed?'外部改写':undefined);
   expect(f.files[path]).toBe(goal.version+'新正文');
  }
 });
 it('跨年上周仅计算周一到周日的目标活动，排除归档、无关记录与已覆盖周期',async()=>{
  const f=fixture(header+'## 打卡\n- 2026-12-28\n');
  const goal=await f.goal();
  const quiet={...goal,checkins:[],completedDates:['2026-12-27','2027-01-04']};
  const today='2027-01-06';
  expect(lastWeekPending(goal,today,[],f.data)).toBe(true);
  expect(lastWeekPending(quiet,today,[],f.data)).toBe(false);
  expect(lastWeekPending({...quiet,completedDates:['2027-01-03']},today,[],f.data)).toBe(true);
  expect(lastWeekPending({...goal,status:'completed'},today,[],f.data)).toBe(false);
  const diary='Daily/2027-01-01.md';
  f.files[diary]='## 记录\n### 11:00\n进展：[[英语#任务|练习]]\n### 09:00\n[[其他]]';
  await f.data.ensureLinkCandidates();
  const records=scanRecords(f.files[diary],diary,'2027-01-01');
  expect(lastWeekPending(quiet,today,records,f.data)).toBe(true);
  expect(lastWeekPending(quiet,today,records.slice(1),f.data)).toBe(false);
  const reviews=parseGoalReviews('## 阶段复盘\n### 2026-12-26 至 2027-01-04',path);
  expect(lastWeekPending({...goal,reviews},today,[],f.data)).toBe(false);
  expect(lastWeekPending({...goal,reviews:[{...reviews[0],to:'2027-01-02'}]},today,[],f.data)).toBe(true);
 });
 it('转任务只写目标章节，防止重复，转完能继续改计划且不覆盖外部配置',async()=>{
  const f=fixture(header+'## 任务\n\n## 阶段复盘\n'+markdown);
  const capture=new CaptureService(f.data,{now:()=>new Date(2026,11,10),daily:()=>null,format:()=>''});
  let id=0;
  const source=new WorkbenchService(f.data,capture,{isDaily:()=>false,id:()=>String(++id)},f.goals.taskFile(path));
  const goal=await f.goal();
  const titles=splitReviewTasks('先复述\n- 回听\n回听');
  expect(await f.goals.convertReviewTasks(source,titles,true)).toBe(2);
  expect(await f.goals.convertReviewTasks(source,titles,true)).toBe(0);
  const saved=await f.goal();
  expect(saved.focusedTasks?.map(task=>task.title)).toEqual(titles);
  expect(saved.version.split('## 阶段复盘')[1]).toBe('\n'+markdown);
  expect(Object.keys(f.files)).toEqual([path]);
  const updated={...goal,version:await f.goals.afterReviewTaskChange(goal)};
  await f.goals.setPlan(updated,plan);
  expect(await f.goals.convertReviewTasks(source,['录音'])).toBe(1);
  const stale=await f.goals.afterReviewTaskChange(updated);
  await expect(f.goals.setPlan({...updated,version:stale},null)).rejects.toThrow();
  expect((await f.goal()).plan).toEqual(plan);
 });
 it('拆分待办和编号，保留原生双链和顺序，去空去重',()=>{
  expect(splitReviewTasks(' - [ ] 复述\r\n\n1. 拆分\n* [[材料]]\n• 复述\n  3) 预习')).toEqual(['复述','拆分','[[材料]]','预习']);
  expect(splitReviewTasks('  \n')).toEqual([]);
 });
});
