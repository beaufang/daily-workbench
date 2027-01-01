import { Menu, Modal, setTooltip } from 'obsidian';
import { render } from 'preact';
import { PeriodView } from '../review/period';
import { Icon } from '../modal';
import { calendarDay } from '../../calendar';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { recordExcerpt, type RecordEntry } from '../../record-service';
import type { Priority } from '../../task-view-settings';
import { applyTaskBatch } from '../../workbench/batch';
import { GoalReviewModal } from './goal-review';
import { planProgress } from '../../workbench/goal-reviews';
import { projectGoalTasks, taskKey, type LongTermGoal } from '../../workbench/long-term-goals';
import { checkinCount, metricSummary } from '../goal-summary';
import { dueDisplay, formatSpentDuration, scheduledDisplay } from '../../workbench/metadata';
import { subtreeProgress, unresolvedDescendants, type WorkbenchRecord } from '../../workbench/parse';
import { walk } from '../../workbench/tree';
import { dailyTaskSummary } from '../../workbench/query';
import { buildPeriodSummary, formatPeriodMarkdown, type PeriodGoalItem, type PeriodSummary, type ReviewModalMode, type ReviewPeriod } from '../../workbench/period-review';
import { scopedDescendants } from '../../workbench/tree';
import { copyText, errorText, runAction, showMenuAt } from '../dom';
import { ProposalModal } from './confirm';
import { PeriodNoteWriteModal } from './period-note-write';
import { RecordDistillModal } from './record-distill';

type ReviewAction='complete'|'tomorrow'|'tomorrow-due'|'stop'|'unfocus'|'pause';
const bulkActions:readonly {key:Exclude<ReviewAction,'complete'|'tomorrow-due'>; label:string; icon:string}[]=[
 {key:'tomorrow',label:'计划改明天',icon:'calendar-arrow-up'},
 {key:'stop',label:'退出进行中',icon:'pause-circle'},
 {key:'unfocus',label:'移出聚焦',icon:'star-off'},
 {key:'pause',label:'暂停',icon:'pause'},
];
const secondaryActions=bulkActions.slice(1);
const PRIORITY_SHORT:Record<Priority,string>={highest:'最高',high:'高',medium:'中',normal:'无',low:'低',lowest:'最低'};

interface ReviewHost {
 returnWeekly(anchor?:string):void;
 openGoal(goal:LongTermGoal):void;
 promote(record:RecordEntry):Promise<boolean>;
 openTriage?():void;
 rememberUndo(undo:()=>Promise<void>):void;
 undo():Promise<void>;
 closed():void;
}

function modeToPeriod(mode:ReviewModalMode):ReviewPeriod|null {
 if(mode==='weekly')return 'week';
 if(mode==='monthly')return 'month';
 if(mode==='yearly')return 'year';
 return null;
}

export class DailyReviewModal extends Modal {
 private closed=false;
 private paint?:()=>void;
 private redrawCurrent?:()=>void;
 private locked:HTMLButtonElement[]=[];
 private busy=false;
 private generation=0;
 private hasUndo=false;
 private message='';
 private messageTone:'ok'|'error'='ok';
 private mode:ReviewModalMode;
 private anchors:Record<ReviewPeriod,string>;
 private checkedGoals:{goal:LongTermGoal;count:number}[]=[];
 private todaySpentTotal=0;
 private todaySpentTasks:{row:WorkbenchRecord;minutes:number}[]=[];
 private goalsByPath=new Map<string,LongTermGoal>();
 private readonly promoted=new Set<string>();
 private readonly distilled=new Set<string>();
 private readonly expandedTasks=new Set<string>();
 private readonly undoKinds:{promoteKey?:string;distillKey?:string}[]=[];
 private unbindPrivacy?:()=>void;

 constructor(readonly plugin:HomePlugin,private readonly host:ReviewHost,initialMode:ReviewModalMode='daily',anchorDate?:string){
  super(plugin.app);
  this.mode=initialMode;
  const today=calendarDate(localCalendar(plugin.capture.environment.now()));
  const validAnchor=anchorDate?calendarDay(anchorDate)??today:today;
  const clamped=validAnchor>today?today:validAnchor;
  const startPeriod=modeToPeriod(initialMode);
  this.anchors={
   week:startPeriod==='week'?clamped:today,
   month:startPeriod==='month'?clamped:today,
   year:startPeriod==='year'?clamped:today,
  };
 }

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.modalEl.classList.toggle('is-wide-period',this.mode==='yearly');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.headingText();
  this.contentEl.classList.add('wb-modal','wb-daily-review');
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.modalEl.addEventListener('keydown',this.keys,true);
  render(<div class="wb-loading"><Icon name="loader"/><p class="wb-hint">正在读取收口数据…</p></div>,this.contentEl);
  void this.load();
 }
 private headingText():string {
  if(this.mode==='weekly')return this.plugin.t('weeklyReview');
  if(this.mode==='monthly')return this.plugin.t('monthlyReview');
  if(this.mode==='yearly')return this.plugin.t('yearlyReview');
  return this.plugin.t('dailyReview');
 }
 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
  this.redrawCurrent?.();
 }
 close(){if(!this.busy)super.close();}
 onClose(){
  this.closed=true;
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.modalEl.removeEventListener('keydown',this.keys,true);
  this.paint=undefined;this.redrawCurrent=undefined;this.locked=[];
  render(null,this.contentEl);
  this.host.closed();
 }
 private keys=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'){
   event.preventDefault();event.stopPropagation();
   this.plugin.setRecordPrivacy(!this.plugin.recordPrivacy);
   return;
  }
  if(event.key.toLowerCase()!=='z'||!(event.ctrlKey||event.metaKey)||event.shiftKey||event.altKey||this.busy||!this.hasUndo)return;
  event.preventDefault();
  event.stopPropagation();
  void this.undo();
 };
 private setStatus(text:string,tone:'ok'|'error'='ok'){
  this.message=text;
  this.messageTone=tone;
  this.paint?.();
 }
 private async load(){
  const revision=++this.generation;
  try{
   const [records,tasks,goals]=await Promise.all([this.plugin.records.snapshot(),this.plugin.workbench.snapshot(),this.plugin.goals.list().catch(()=>[]),this.plugin.data.ensureLinkCandidates().catch(()=>undefined)]);
   if(this.closed||revision!==this.generation)return;
   const now=this.plugin.capture.environment.now();
   const today=calendarDate(localCalendar(now));
   const tomorrow=calendarDate(calendarShiftParts(now,1));
   const todayRecords=records.items.filter(record=>record.date===today&&this.plugin.data.allowed(record.path));
   this.goalsByPath=new Map(goals.map(goal=>[goal.path,goal]));
   this.checkedGoals=goals.map(goal=>({goal,count:goal.checkins.filter(entry=>entry.date===today).length})).filter(item=>item.count&&item.goal.status!=='invalid');
   const projected=this.plugin.settings.projectGoalTasks?projectGoalTasks(tasks.items,goals):[];
   const dailyItems=projected.length?[...tasks.items,...projected]:tasks.items;
   const summary=dailyTaskSummary(dailyItems,today);
   const spentMap=new Map<string,{row:WorkbenchRecord;minutes:number}>();
   let spentTotal=0;
   const collectTodaySpent=(root:WorkbenchRecord,goal?:LongTermGoal)=>{
    for(const row of walk(root)){
     if(row.depth>3||row.problem||!row.spent||!this.plugin.data.allowed(row.path))continue;
     const mins=row.spent.byDate[today]??0;
     if(mins<=0)continue;
     const key=taskKey(row);
     if(spentMap.has(key))continue;
     spentMap.set(key,{row:goal?{...row,goalPath:goal.path,goalTitle:goal.title}:row,minutes:mins});
     spentTotal+=mins;
    }
   };
   for(const root of tasks.items)collectTodaySpent(root);
   for(const goal of goals){
    if(goal.status==='invalid'||!goal.tasks?.length||!this.plugin.data.allowed(goal.path))continue;
    for(const root of goal.tasks){
     collectTodaySpent(root,goal);
    }
   }
   this.todaySpentTotal=spentTotal;
   this.todaySpentTasks=[...spentMap.values()].sort((a,b)=>b.minutes-a.minutes||this.taskTitle(a.row).localeCompare(this.taskTitle(b.row),'zh-CN'));
   const locale=this.plugin.resolvedLocale();
   const cached=new Map<string,PeriodSummary>();
   const getPeriod=(period:ReviewPeriod)=>{
    const anchor=this.anchors[period];
    const cacheKey=period+':'+anchor;
    let found=cached.get(cacheKey);
    if(!found){
     found=buildPeriodSummary({
      period,
      anchorDate:anchor,
      today,
      tasks:tasks.items,
      records:records.items,
      goals,
      staleDays:this.plugin.settings.staleDays,
      data:this.plugin.data,
      locale,
     });
     if(period==='week'&&found.isCurrent)found.pendingFocus=summary.focus;
     cached.set(cacheKey,found);
    }
    return found;
   };
   this.draw(todayRecords,summary,getPeriod,today,tomorrow,!!(records.failures||tasks.failures));
  }catch(error){
   if(this.closed||revision!==this.generation)return;
   this.paint=undefined;
   render(<><p class="wb-warning">{errorText(error)}</p><button type="button" class="wb-text-button" onClick={()=>void this.load()}>重新读取</button></>,this.contentEl);
  }
 }
 private draw(records:RecordEntry[],summary:ReturnType<typeof dailyTaskSummary>,getPeriod:(period:ReviewPeriod)=>PeriodSummary,today:string,tomorrow:string,incomplete:boolean){
  const el=this.contentEl;
  const prevScroll=el.scrollTop;
  const active=el.ownerDocument.activeElement;
  const focusKey=active&&el.contains(active)?active.getAttribute('data-wb-focus'):undefined;
  const expanded=el.querySelector('details')?.open??false;
  this.modalEl.classList.toggle('is-wide-period',this.mode==='yearly');
  this.titleEl.textContent=this.headingText();
  const redraw=()=>this.draw(records,summary,getPeriod,today,tomorrow,incomplete);
  this.redrawCurrent=redraw;
  const tabs:[ReviewModalMode,string][]=[
   ['daily',this.plugin.t('dailyReview')],['weekly',this.plugin.t('weeklyReview')],
   ['monthly',this.plugin.t('monthlyReview')],['yearly',this.plugin.t('yearlyReview')]
  ];
  const period=modeToPeriod(this.mode);
  const report=period?getPeriod(period):undefined;
  const body=report?<PeriodView key={report.period+report.from} plugin={this.plugin} summary={report} today={today}
   navigate={anchor=>{this.anchors[report.period]=anchor;redraw();}}
   openMonth={anchor=>{this.anchors.month=anchor;this.mode='monthly';redraw();}}
   display={row=>this.taskTitle(row)}
   goalLine={item=>this.formatGoalLine(item)} write={()=>this.openWritePeriodNote(report)}
   copied={(message,ok)=>this.setStatus(ok?message:'复制失败',ok?'ok':'error')}
   openGoal={goal=>this.openGoal(goal)} close={()=>this.close()} review={goal=>{
    const anchor=this.anchors.week;
    this.close();new GoalReviewModal(this.plugin,goal,{onReturn:()=>this.host.returnWeekly(anchor)}).open();
   }} triage={this.host.openTriage?()=>this.host.openTriage?.():undefined}
   pending={rows=>this.taskList(rows,'circle')}
   highlights={(heading,empty)=>this.highlights(report.highlightRecords,heading,empty)}/>:
   this.daily(records,summary,today,tomorrow,expanded,redraw);

  this.paint=()=>render(<>
   <div class="wb-review-head"><div class="wb-review-tabs" role="group" aria-label="复盘周期">
    {tabs.map(([id,label])=><button type="button" key={id} class={'wb-review-tab'+(this.mode===id?' is-active':'')} data-wb-focus={'review-period-'+id}
     aria-pressed={this.mode===id} onClick={()=>{if(this.mode!==id){this.mode=id;redraw();}}}>{label}</button>)}
   </div></div>
   <div class={'wb-form-status wb-review-status'+(this.message?(this.messageTone==='error'?' is-error':' is-ok'):'')}
    role="status" hidden={!this.message&&!this.hasUndo}>
    <span class="wb-review-status-text">{this.message}</span>
    {this.hasUndo&&<button type="button" class="wb-review-pill wb-review-undo-btn" data-wb-focus="review-undo" disabled={this.busy}
     onClick={()=>runAction(()=>this.undo())}><Icon name="undo-2"/><span>撤销上次操作</span></button>}
   </div>
   {incomplete&&<p class="wb-warning">部分日记暂不可读，请重新读取后核对。</p>}
   {body}
  </>,el);
  this.paint();
  if(focusKey){
   const controls=Array.from(el.querySelectorAll<HTMLElement>('[data-wb-focus]'));
   const fallback=this.mode==='daily'?'review-copy':this.mode+'-copy';
   (controls.find(control=>control.dataset.wbFocus===focusKey)??controls.find(control=>control.dataset.wbFocus===fallback))?.focus({preventScroll:true});
  }
  el.scrollTop=prevScroll;
 }

 private openGoal(goal:LongTermGoal){this.close();this.host.openGoal(goal);}

 private origin(row:WorkbenchRecord){
  if(!row.goalPath||!row.goalTitle)return <span class="wb-meta-list">{row.list}</span>;
  const goal=this.goalsByPath.get(row.goalPath);
  return <button type="button" class="wb-meta-list wb-meta-goal" data-wb-focus={'review-goal-badge-'+row.id}
   aria-label={this.plugin.t('openGoalDetail').replace('{title}',row.goalTitle)} onClick={()=>{if(goal)this.openGoal(goal);}}>
   <Icon name="target"/><span>{row.goalTitle}</span>
  </button>;
 }
 private taskList(rows:readonly WorkbenchRecord[],icon:string){
  return <div class="wb-review-completed-list">{rows.map(row=><div key={taskKey(row)} class="wb-review-completed-row">
   <Icon name={icon}/><span class="wb-review-completed-name">{this.taskTitle(row)}</span>{this.origin(row)}
  </div>)}</div>;
 }

 private daily(records:RecordEntry[],summary:ReturnType<typeof dailyTaskSummary>,today:string,tomorrow:string,expanded:boolean,redraw:()=>void){
  const locale=this.plugin.resolvedLocale();
  const spent=this.plugin.t('reviewFocusLabel').replace('{duration}',formatSpentDuration(this.todaySpentTotal,locale));
  const copy=async()=>{
   const spentPart=this.todaySpentTotal>0?'，'+spent:'';
   const lines=['## 今日小结','已记 '+records.length+' 条，完成 '+summary.completed.length+' 项'+spentPart+'。'];
   const contributions=this.checkedGoals.filter(({goal})=>this.plugin.goals.owns(goal.path));
   if(contributions.length)lines.push(this.plugin.t('goalReview')+' · '+contributions.map(({goal,count})=>goal.title+' '+checkinCount(this.plugin,count)).join(' · '));
   if(this.todaySpentTasks.length)lines.push('','### 今日专注',...this.todaySpentTasks.map(item=>'- '+this.taskTitle(item.row)+' · '+formatSpentDuration(item.minutes,locale,true)+(item.row.goalTitle?'（'+item.row.goalTitle+'）':'')));
   if(summary.completed.length)lines.push('','### 已完成',...summary.completed.map(row=>'- '+this.taskTitle(row)+(row.goalTitle?'（'+row.goalTitle+'）':'')));
   if(records.length){
    if(this.plugin.recordPrivacy){
     lines.push('','### 记录摘要','- 已记 '+records.length+' 条（隐私模式已隐藏记录摘要）');
    }else{
     const shown=records.slice(0,10);
     lines.push('','### 记录摘要',...shown.map(row=>'- '+row.time.slice(0,5)+' '+this.recordText(row)));
     if(records.length>shown.length)lines.push('- ……另有 '+(records.length-shown.length)+' 条记录');
    }
   }
   const ok=await copyText(lines.join('\n'));
   this.setStatus(ok?'已复制今日小结':'复制失败',ok?'ok':'error');
  };
  return <>
   <section class="wb-review-section wb-review-panel">
    <div class="wb-review-sec-head">
     <div class="wb-review-sec-title"><h3>今日达成</h3>
      <div class="wb-review-stats">
       <span class="wb-review-stat">{'已记 '+records.length+' 条'}</span>
       <span class={'wb-review-stat'+(summary.completed.length?' is-accent':'')}>{'完成 '+summary.completed.length+' 项'}</span>
       {this.todaySpentTotal>0&&<span class="wb-review-stat is-accent" data-wb-focus="review-today-spent">{spent}</span>}
      </div>
     </div>
     <button type="button" class="wb-review-pill" data-wb-focus="review-copy" onClick={()=>runAction(copy)}><Icon name="copy"/><span>复制今日小结</span></button>
    </div>
    {this.todaySpentTasks.length>0&&<div class="wb-weekly-chips" data-wb-focus="review-today-spent-list">
     <span class="wb-hint">{this.plugin.t('reviewTodayFocus')}</span>
     {this.todaySpentTasks.slice(0,5).map(({row,minutes})=><span key={taskKey(row)} class="wb-chip">{this.taskTitle(row)+' · '+formatSpentDuration(minutes,locale,true)}</span>)}
    </div>}
    {this.checkedGoals.length>0&&<div class="wb-goal-review">
     <span class="wb-hint">{this.plugin.t('goalReview')}</span>
     {this.checkedGoals.map(({goal,count})=><button type="button" key={goal.path} class="wb-review-pill" data-wb-focus={'review-goal-'+encodeURIComponent(goal.path)}
      onClick={()=>this.openGoal(goal)}>{goal.title+' · '+checkinCount(this.plugin,count)}</button>)}
    </div>}
    {summary.completed.length?this.taskList(summary.completed,'check-circle-2'):<p class="wb-review-empty-line">今天还没有已完成的任务。</p>}
   </section>
   <section class="wb-review-section wb-review-panel">
    <div class="wb-review-sec-head"><div class="wb-review-sec-title">
     <h3>待收尾任务</h3>{summary.focus.length>0&&<span class="wb-review-stat">{summary.focus.length+' 项'}</span>}
    </div></div>
    {!summary.focus.length?<div class="wb-review-clear"><Icon name="check-circle-2"/><span>今天已收口，明天见</span></div>:<>
     <div class="wb-review-bulk">
      <span class="wb-review-bulk-label">批量处理</span>
      <div class="wb-review-actions">{bulkActions.map(action=>{
       const rows=summary.focus.filter(row=>this.applicable(row,action.key,tomorrow));
       return rows.length?this.actionButton('全部'+action.label+' ('+rows.length+')',rows,action.key,tomorrow,'review-all-'+action.key,true):null;
      })}</div>
     </div>
     <div class="wb-review-list">{summary.focus.map(row=>this.pendingTask(row,today,tomorrow,redraw))}</div>
    </>}
   </section>
   <details class="wb-review-section wb-review-panel wb-review-preview" open={expanded}>
    <summary class="wb-review-preview-head" data-wb-focus="review-records">
     <Icon name="chevron-right"/><span class="wb-review-preview-title">今日记录速览</span><span class="wb-review-stat">{records.length+' 条'}</span>
    </summary>
    {this.recordList(records,'今天还没有记录。',true)}
   </details>
  </>;
 }

 private pendingTask(row:WorkbenchRecord,today:string,tomorrow:string,redraw:()=>void){
  const subs=scopedDescendants(row);
  const hasDetail=!!(row.note.trim()||subs.length);
  const open=this.expandedTasks.has(row.id);
  const title=this.taskTitle(row);
  const progress=subtreeProgress(row);
  const sched=row.scheduled?scheduledDisplay(row.scheduled,today,false):undefined;
  const due=row.due?dueDisplay(row.due,today,false):undefined;
  const extras=secondaryActions.filter(action=>this.applicable(row,action.key,tomorrow));
  const openMore=(anchor:HTMLElement)=>{
   const menu=new Menu();
   for(const action of extras){
    menu.addItem(item=>item.setTitle(action.label).setIcon(action.icon).onClick(()=>void this.apply([row],action.key,tomorrow)));
   }
   showMenuAt(anchor,menu);
  };
  return <div key={taskKey(row)} class="wb-review-item">
   <div class="wb-review-task-main">
    <button type="button" class={'wb-checkbox-btn is-sm'+(row.state==='doing'?' is-doing':'')} data-wb-focus={'review-complete-'+row.id}
     role="checkbox" aria-checked="false" aria-label={'完成 '+title} onClick={()=>this.completeWithGate(row,tomorrow)}/>
    <div class="wb-review-task-info">
     {hasDetail?<button type="button" class="wb-review-name wb-review-name-btn" aria-expanded={open}
      data-wb-focus={'review-name-'+row.id} aria-description="展开备注与子任务"
      onClick={()=>{if(open)this.expandedTasks.delete(row.id);else this.expandedTasks.add(row.id);redraw();}}>
      <Icon name="chevron-right"/><span>{title}</span>
     </button>:<span class="wb-review-name">{title}</span>}
     <div class="wb-review-meta">
      {this.origin(row)}
      {row.state==='doing'&&<span class="wb-badge wb-badge-doing">进行中</span>}
      {progress.total>0&&<span class="wb-kcard-sub">{'子任务 '+progress.done+'/'+progress.total}</span>}
      {sched&&<span class="wb-badge wb-badge-sched">{sched.phrase||sched.text}</span>}
      {due&&<span class={'wb-badge wb-badge-due wb-due-'+due.level+(due.level==='overdue'?' is-overdue':'')}>{due.phrase||due.text}</span>}
      {row.priority!=='normal'&&<span class={'wb-badge wb-badge-prio wb-priority-'+row.priority}>{PRIORITY_SHORT[row.priority]}</span>}
      {row.focused&&<span class="wb-review-focus-tag"><Icon name="star"/><span>已关注</span></span>}
     </div>
     {hasDetail&&open&&<div class="wb-review-task-detail">
      {row.note.trim()&&<p class="wb-review-task-note">{row.note.trim()}</p>}
      {subs.length>0&&<ul class="wb-review-task-subs">{subs.map(sub=>{
       const subTitle=this.taskTitle(sub);
       const done=sub.state==='done',abandoned=sub.state==='abandoned';
       return <li key={taskKey(sub)} class={'wb-review-sub-row'+(done?' is-done':abandoned?' is-abandoned':'')}>
        <button type="button" class={'wb-checkbox-btn is-sm'+(done?' is-done':sub.state==='doing'?' is-doing':sub.state==='paused'?' is-paused':abandoned?' is-abandoned':'')}
         data-wb-focus={'review-sub-'+sub.id} role="checkbox" aria-checked={done} disabled={abandoned}
         aria-label={(done?'取消完成 ':'完成 ')+subTitle} onClick={()=>runAction(()=>this.toggleSubtask(sub))}>
         {done&&<Icon name="check"/>}{sub.state==='paused'&&<Icon name="pause"/>}{abandoned&&<Icon name="x"/>}
        </button>
        <span class="wb-review-sub-title">{subTitle}</span>
        {sub.state==='doing'&&<span class="wb-badge wb-badge-doing">进行中</span>}
        {sub.state==='paused'&&<span class="wb-badge wb-badge-due">已暂停</span>}
        {abandoned&&<span class="wb-badge wb-badge-due">已取消</span>}
       </li>;
      })}</ul>}
     </div>}
    </div>
   </div>
   <div class="wb-review-actions">
    {this.applicable(row,'tomorrow',tomorrow)&&this.actionButton('计划改明天',[row],'tomorrow',tomorrow,'review-tomorrow-'+row.id,false)}
    {this.applicable(row,'tomorrow-due',tomorrow)&&this.actionButton('改截止至明天',[row],'tomorrow-due',tomorrow,'review-tomorrow-due-'+row.id,false)}
    {extras.length>0&&<button type="button" class="wb-review-pill is-quiet wb-review-more" data-wb-focus={'review-more-'+row.id}
     aria-haspopup="menu" aria-label={'更多处理 '+title} ref={el=>{if(el)setTooltip(el,'更多处理 '+title);}}
     onClick={event=>runAction(()=>openMore(event.currentTarget))}><Icon name="more-horizontal"/></button>}
   </div>
  </div>;
 }
 private highlights(records:readonly RecordEntry[],heading:string,empty:string){
  return <section class="wb-review-section wb-review-panel">
   <div class="wb-review-sec-head">
    <div class="wb-review-sec-title"><h3>{heading}</h3><span class="wb-review-stat">{records.length+' 条'}</span></div>
    {records.length>1&&<button type="button" class="wb-review-pill" onClick={()=>this.distill(records)}>
     <Icon name="sparkles"/><span>一键合成笔记</span>
    </button>}
   </div>
   {this.recordList(records,empty,false)}
  </section>;
 }

 private distill(records:readonly RecordEntry[],key?:string){
  new RecordDistillModal(this.plugin,[...records],{
   onDistilled:res=>{
    if(key)this.distilled.add(key);
    this.undoKinds.push({distillKey:key});
    this.host.rememberUndo(res.undo);
    this.hasUndo=true;
    const label=key?'已沉淀到':'已合成到';
    this.setStatus(this.plugin.recordPrivacy?(key?'已沉淀到笔记':'已合成笔记'):label+' '+res.path.replace(/\.md$/i,''),'ok');
    void this.load();
   }
  }).open();
 }

 private recordList(records:readonly RecordEntry[],empty:string,daily:boolean){
  if(!records.length)return <p class="wb-review-empty-line">{empty}</p>;
  return <div class="wb-review-list">{records.map(record=>{
   const key=record.path+'#'+record.line+'#'+record.heading;
   const promoted=this.promoted.has(key);
   const distilled=this.distilled.has(key)||!!record.distilled?.length;
   const excerpt=this.recordText(record);
   return <div key={key} class="wb-review-item wb-review-rec-item">
    <span class="wb-related-time">{(daily?'':record.date.slice(5)+' ')+record.time.slice(0,5)}</span>
    <span class="wb-review-rec-excerpt" aria-label={excerpt}>{excerpt}</span>
    {daily&&<button type="button" class={'wb-review-pill'+(promoted?' is-done':'')} disabled={promoted}
     data-wb-locked={promoted?'1':undefined} aria-label={(promoted?'已转任务 ':'转任务 ')+excerpt} onClick={()=>runAction(()=>this.promote(record))}>
     <Icon name={promoted?'check':'list-todo'}/><span>{promoted?'已转任务':'转任务'}</span>
    </button>}
    <button type="button" class={'wb-review-pill'+(distilled?' is-done':'')} onClick={()=>this.distill([record],key)}>
     <Icon name={distilled?'check':'sparkles'}/><span>{distilled?'已沉淀':'沉淀'}</span>
    </button>
   </div>;
  })}</div>;
 }

 private formatGoalLine(item:PeriodGoalItem):string {
  const locale=this.plugin.resolvedLocale();
  const t=this.plugin.t.bind(this.plugin);
  const parts:string[]=[];
  if(item.goal.checkinEnabled||item.stats.count>0){
   const dayText=t('goalShortDays').replace('{n}',String(item.stats.days));
   const metric=metricSummary(this.plugin,item.stats);
   parts.push([dayText,metric].filter(Boolean).join(' · '));
  }
  if(item.completed>0||!parts.length){
   parts.push(t('goalCompleted').replace('{n}',String(item.completed)));
  }
  if(item.planEvaluation?.applicable){
   const prog=planProgress(item.planEvaluation,locale,true);
   if(prog)parts.push(prog);
  }
  return parts.join(' · ');
 }
 private async openWritePeriodNote(summary:PeriodSummary){
  const locale=this.plugin.resolvedLocale();
  const visibleGoals=summary.goals.filter(item=>this.plugin.goals.owns(item.goal.path));
  const goalLines=visibleGoals.map(item=>({title:item.goal.title,summary:this.formatGoalLine(item)}));
  const content=formatPeriodMarkdown(summary,row=>this.taskTitle(row),{
   forSection:true,
   locale,
   goalLines,
   includeHighlights:!this.plugin.recordPrivacy,
  });
  const resolved=await this.plugin.periodNotes.resolveTarget(summary.period,summary.from,this.plugin.settings);
  new PeriodNoteWriteModal(this.plugin,{
   resolved,
   content,
   anchorDate:summary.from,
   onWritten:res=>{
    this.undoKinds.push({});
    this.host.rememberUndo(res.undo);
    this.hasUndo=true;
    const label=this.plugin.recordPrivacy
     ?this.plugin.t('periodWriteDone')
     :this.plugin.t('periodWriteDone')+' · '+res.path.replace(/\.md$/i,'');
    this.setStatus(label,'ok');
    void this.load();
   },
  }).open();
 }
 private sourceFor(row:WorkbenchRecord){return this.plugin.goals.owns(row.path)?this.plugin.goalTasks(row.path):this.plugin.workbench;}
 private taskTitle(row:WorkbenchRecord){return this.plugin.workbench.display(row)||'未命名任务';}
 private recordText(row:RecordEntry){return recordExcerpt(this.plugin.data.sanitize(row.text,row.path).text)||'记录';}
 private applicable(row:WorkbenchRecord,action:ReviewAction,tomorrow:string){
  if(action==='tomorrow')return row.scheduled!==tomorrow||!!row.focused||row.state==='doing';
  if(action==='tomorrow-due')return !!row.due&&row.due<tomorrow;
  if(action==='stop')return row.state==='doing';
  if(action==='unfocus')return row.focused;
  return true;
 }
 private actionButton(label:string,rows:WorkbenchRecord[],action:ReviewAction,tomorrow:string,key:string,bulk:boolean){
  const cls=bulk?'wb-review-pill is-bulk'+(action==='pause'?' is-quiet':''):action==='tomorrow-due'?'wb-review-pill is-quiet':'wb-review-pill';
  const apply=()=>{
   if(bulk&&rows.length>1){
    const hint=action==='tomorrow'?'将计划日期顺延至明天（保留原截止日期）、移出今日聚焦并退出进行中，可通过撤销恢复。':'批量更新后可通过撤销恢复。';
    new ProposalModal(this.plugin,{
     title:'确认批量处理',body:'将对 '+rows.length+' 项待收尾任务执行「'+label.replace(/ \(\d+\)$/,'')+'」。',hint,confirm:'确认执行',
     onConfirm:()=>this.apply(rows,action,tomorrow)
    }).open();
    return;
   }
   void this.apply(rows,action,tomorrow);
  };
  const tip=action==='tomorrow'?'将计划日期顺延至明天（保留原截止日期），同时移出今日聚焦并退出进行中':action==='tomorrow-due'?'仅将截止日期延至明天':'';
  return <button type="button" key={key} class={cls} data-wb-focus={key} onClick={()=>runAction(apply)}
   ref={el=>{if(el&&tip)setTooltip(el,tip);}}
   aria-label={rows.length===1?label+' '+this.taskTitle(rows[0]):undefined}
   aria-description={tip||undefined}>{label}</button>;
 }
 private async toggleSubtask(sub:WorkbenchRecord){
  if(this.busy||sub.state==='abandoned')return;
  const next=sub.state==='done'?'pending':'done';
  this.setBusy(true);
  try{
   const change=await this.sourceFor(sub).setStage(sub,next);
   this.undoKinds.push({});
   this.host.rememberUndo(change.undo);
   this.hasUndo=true;
   this.message=(next==='done'?'已完成子任务：':'已恢复子任务：')+this.taskTitle(sub);
   this.messageTone='ok';
   await this.load();
  }catch(error){
   this.message=errorText(error);
   this.messageTone='error';
   await this.load();
  }finally{this.setBusy(false);}
 }
 private completeWithGate(row:WorkbenchRecord,tomorrow:string){
  const openSubs=unresolvedDescendants(row);
  if(!openSubs.length){void this.apply([row],'complete',tomorrow);return;}
  new ProposalModal(this.plugin,{
   title:'还有未完成子任务',
   body:'「'+this.taskTitle(row)+'」下还有 '+openSubs.length+' 项未完成子任务，确认仍然直接完成它吗？',
   hint:'仅标记当前任务为已完成，下属子任务状态保持不变。',
   confirm:'仍然完成',
   onConfirm:()=>this.apply([row],'complete',tomorrow),
  }).open();
 }
 private async writeTask(row:WorkbenchRecord,action:ReviewAction,tomorrow:string){
  const source=this.sourceFor(row);
  if(action==='complete')return source.setStage(row,'done');
  if(action==='tomorrow')return source.postpone(row,tomorrow);
  if(action==='tomorrow-due')return source.postpone(row,tomorrow,{moveDue:true});
  if(action==='unfocus')return source.setFocused(row,false);
  return source.setStage(row,action==='stop'?'pending':'paused');
 }
 private setBusy(busy:boolean){
  this.busy=busy;
  this.contentEl.setAttribute('aria-busy',String(busy));
  if(busy){
   this.locked=Array.from(this.contentEl.querySelectorAll<HTMLButtonElement>('button:enabled'));
   for(const control of this.locked)control.disabled=true;
  }else{
   for(const control of this.locked)if(control.isConnected&&control.dataset.wbLocked!=='1')control.disabled=false;
   this.locked=[];
   this.paint?.();
  }
 }
 private async apply(rows:WorkbenchRecord[],action:ReviewAction,tomorrow:string){
  if(this.busy)return;
  this.setBusy(true);
  try{
   const result=await applyTaskBatch(rows,async(row,remember)=>{
    const change=await this.writeTask(row,action,tomorrow);
    remember(change.undo);
   },(done,total)=>this.setStatus('正在处理 '+done+'/'+total));
   if(result.undo){this.undoKinds.push({});this.host.rememberUndo(result.undo);this.hasUndo=true;}
   const failed=result.failed.map(({row,error})=>(this.taskTitle(row)+'（'+errorText(error)+'）'));
   this.message='已处理 '+result.changed.length+' 项'+(failed.length?'，以下任务未处理：'+failed.join('、'):'');
   this.messageTone=failed.length?'error':'ok';
   await this.load();
  }finally{this.setBusy(false);}
 }
 private async undo(){
  if(this.busy||!this.hasUndo)return;
  this.setBusy(true);
  const meta=this.undoKinds.pop();
  this.hasUndo=this.undoKinds.length>0;
  try{
   await this.host.undo();
   if(meta?.promoteKey)this.promoted.delete(meta.promoteKey);
   if(meta?.distillKey)this.distilled.delete(meta.distillKey);
   this.message='已撤销上次操作';
   this.messageTone='ok';
  }catch(error){
   if(meta){this.undoKinds.push(meta);this.hasUndo=true;}
   this.message=errorText(error);this.messageTone='error';
  }
  finally{await this.load();this.setBusy(false);}
 }
 private async promote(record:RecordEntry){
  if(this.busy)return;
  this.setBusy(true);
  const recKey=record.path+'#'+record.line+'#'+record.heading;
  try{
   const ok=await this.host.promote(record);
   if(ok){
    this.promoted.add(recKey);
    this.undoKinds.push({promoteKey:recKey});
    this.hasUndo=true;
    this.message=this.plugin.recordPrivacy?'已转为任务':'已转为任务：'+this.recordText(record);
    this.messageTone='ok';
   }else{
    this.message='转为任务失败，请检查日记来源后重试。';
    this.messageTone='error';
   }
   await this.load();
  }catch(error){
   this.message='转为任务失败：'+errorText(error);
   this.messageTone='error';
   await this.load();
  }finally{this.setBusy(false);}
 }
}
