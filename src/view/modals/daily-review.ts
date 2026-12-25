import { Modal } from 'obsidian';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { recordExcerpt, type RecordEntry } from '../../record-service';
import type { Priority } from '../../task-view-settings';
import { applyTaskBatch } from '../../workbench/batch';
import { GoalReviewModal } from './goal-review';
import { weeklyReview } from '../../workbench/goal-reviews';
import { projectGoalTasks, weeklyGoals, type LongTermGoal } from '../../workbench/long-term-goals';
import { checkinCount, weeklyGoalLines, weeklyGoalMarkdown } from '../goal-summary';
import { dueDisplay, scheduledDisplay } from '../../workbench/metadata';
import { subtreeProgress, unresolvedDescendants, type WorkbenchRecord } from '../../workbench/parse';
import { dailyTaskSummary } from '../../workbench/query';
import { buildWeeklySummary, formatWeeklyMarkdown, type WeeklySummary } from '../../workbench/triage';
import { scopedDescendants } from '../../workbench/tree';
import { button, copyText, errorText, icon, node } from '../dom';
import { ProposalModal } from './confirm';
import { RecordDistillModal } from './record-distill';

type ReviewAction='complete'|'tomorrow'|'tomorrow-due'|'stop'|'unfocus'|'pause';
const bulkActions:readonly {key:Exclude<ReviewAction,'complete'|'tomorrow-due'>; label:string; icon:string}[]=[
 {key:'tomorrow',label:'顺延到明天',icon:'calendar-arrow-up'},
 {key:'stop',label:'退出进行中',icon:'pause-circle'},
 {key:'unfocus',label:'移出聚焦',icon:'star-off'},
 {key:'pause',label:'暂停',icon:'pause'},
];
const PRIORITY_SHORT:Record<Priority,string>={highest:'最高',high:'高',medium:'中',normal:'无',low:'低',lowest:'最低'};

interface ReviewHost {
 returnWeekly():void;
 openGoal(goal:LongTermGoal):void;
 promote(record:RecordEntry):Promise<boolean>;
 openTriage?():void;
 rememberUndo(undo:()=>Promise<void>):void;
 undo():Promise<void>;
 closed():void;
}

export class DailyReviewModal extends Modal {
 private closed=false;
 private busy=false;
 private generation=0;
 private hasUndo=false;
 private message='';
 private messageTone:'ok'|'error'='ok';
 private mode:'daily'|'weekly';
 private contributions:ReturnType<typeof weeklyGoals>=[];
 private checkedGoals:{goal:LongTermGoal;count:number}[]=[];
 private goalsByPath=new Map<string,LongTermGoal>();
 private readonly promoted=new Set<string>();
 private readonly distilled=new Set<string>();
 private readonly expandedTasks=new Set<string>();
 private readonly undoKinds:{promoteKey?:string;distillKey?:string}[]=[];
 private unbindPrivacy?:()=>void;

 constructor(readonly plugin:HomePlugin,private readonly host:ReviewHost,initialMode:'daily'|'weekly'='daily'){super(plugin.app);this.mode=initialMode;}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.mode==='weekly'?'本周复盘':'今日收口';
  this.contentEl.classList.add('wb-modal','wb-daily-review');
  this.unbindPrivacy=this.plugin.onRecordPrivacy(enabled=>this.syncPrivacy(enabled));
  this.syncPrivacy(this.plugin.recordPrivacy);
  this.modalEl.addEventListener('keydown',this.keys,true);
  const loading=node('div',this.contentEl,'wb-loading');
  icon(loading,'loader');node('p',loading,'wb-hint','正在读取收口数据…');
  void this.load();
 }
 private syncPrivacy(enabled:boolean){
  this.modalEl.classList.toggle('is-record-privacy',enabled);
  this.contentEl.classList.toggle('is-record-privacy',enabled);
 }
 close(){if(!this.busy)super.close();}
 onClose(){
  this.closed=true;
  this.unbindPrivacy?.();this.unbindPrivacy=undefined;
  this.modalEl.removeEventListener('keydown',this.keys,true);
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
  const status=this.contentEl.querySelector<HTMLElement>('.wb-review-status-text');
  const bar=this.contentEl.querySelector<HTMLElement>('.wb-review-status');
  if(status)status.textContent=text;
  if(bar){
   bar.classList.toggle('is-ok',tone==='ok'&&!!text);
   bar.classList.toggle('is-error',tone==='error'&&!!text);
   bar.hidden=!text&&!this.hasUndo;
  }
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
   let cachedWeekly:WeeklySummary|undefined;
   const getWeekly=()=>{
    if(!cachedWeekly){
     this.contributions=weeklyGoals(goals,today);
     cachedWeekly=buildWeeklySummary(tasks.items,records.items,today,this.plugin.settings.staleDays,this.plugin.data);
     cachedWeekly.pendingFocus=summary.focus;
    }
    return cachedWeekly;
   };
   this.draw(todayRecords,summary,getWeekly,today,tomorrow,!!(records.failures||tasks.failures));
  }catch(error){
   if(this.closed||revision!==this.generation)return;
   this.contentEl.replaceChildren();
   node('p',this.contentEl,'wb-warning',errorText(error));
   button(this.contentEl,'重新读取',()=>this.load(),'wb-text-button');
  }
 }
 private draw(records:RecordEntry[],summary:ReturnType<typeof dailyTaskSummary>,getWeekly:()=>WeeklySummary,today:string,tomorrow:string,incomplete:boolean){
  const el=this.contentEl;
  const prevScroll=el.scrollTop;
  const active=el.ownerDocument.activeElement;
  const focusKey=active&&el.contains(active)?active.getAttribute('data-wb-focus')??undefined:undefined;
  const expanded=el.querySelector('details')?.open??false;
  this.titleEl.textContent=this.mode==='weekly'?'本周复盘':'今日收口';
  el.replaceChildren();

  const modeHead=node('div',el,'wb-review-head');
  const modeTabs=node('div',modeHead,'wb-review-tabs');
  modeTabs.setAttribute('role','group');modeTabs.setAttribute('aria-label','复盘周期');
  for(const [id,label] of [['daily','今日收口'],['weekly','本周复盘']] as const){
   const on=this.mode===id;
   const tab=button(modeTabs,label,()=>{if(this.mode!==id){this.mode=id;this.draw(records,summary,getWeekly,today,tomorrow,incomplete);}},'wb-review-tab'+(on?' is-active':''));
   tab.dataset.wbFocus='review-period-'+id;
   tab.setAttribute('aria-pressed',String(on));
  }

  const status=node('div',el,'wb-form-status wb-review-status'+(this.message?(this.messageTone==='error'?' is-error':' is-ok'):''));
  status.setAttribute('role','status');
  status.hidden=!this.message&&!this.hasUndo;
  node('span',status,'wb-review-status-text',this.message);
  if(this.hasUndo){
   const undo=button(status,'',()=>this.undo(),'wb-review-pill wb-review-undo-btn');
   icon(undo,'undo-2');node('span',undo,'','撤销上次操作');
   undo.dataset.wbFocus='review-undo';
  }
  if(incomplete)node('p',el,'wb-warning','部分日记暂不可读，请重新读取后核对。');

  if(this.mode==='weekly'){
   this.drawWeekly(el,getWeekly(),focusKey);
   el.scrollTop=prevScroll;
   return;
  }

  const done=node('section',el,'wb-review-section wb-review-panel');
  const doneHead=node('div',done,'wb-review-sec-head');
  const doneTitle=node('div',doneHead,'wb-review-sec-title');
  node('h3',doneTitle,'','今日达成');
  const stats=node('div',doneTitle,'wb-review-stats');
  node('span',stats,'wb-review-stat','已记 '+records.length+' 条');
  node('span',stats,'wb-review-stat'+(summary.completed.length?' is-accent':''),'完成 '+summary.completed.length+' 项');
  const copy=button(doneHead,'',async()=>{
   const lines=['## 今日小结','已记 '+records.length+' 条，完成 '+summary.completed.length+' 项。'];
   const contributions=this.checkedGoals.filter(({goal})=>this.plugin.goals.owns(goal.path));
   if(contributions.length)lines.push(this.plugin.t('goalReview')+' · '+contributions.map(({goal,count})=>goal.title+' '+checkinCount(this.plugin,count)).join(' · '));
   if(summary.completed.length)lines.push('','### 已完成',...summary.completed.map(row=>'- '+this.taskTitle(row)+(row.goalTitle?'（'+row.goalTitle+'）':'')));
   if(records.length){
    const shown=records.slice(0,10);
    lines.push('','### 记录摘要',...shown.map(row=>'- '+row.time.slice(0,5)+' '+this.recordText(row)));
    if(records.length>shown.length)lines.push('- ……另有 '+(records.length-shown.length)+' 条记录');
   }
   const ok=await copyText(lines.join('\n'));
   this.setStatus(ok?'已复制今日小结':'复制失败',ok?'ok':'error');
  },'wb-review-pill');
  icon(copy,'copy');node('span',copy,'','复制今日小结');
  copy.dataset.wbFocus='review-copy';
  if(this.checkedGoals.length){
   const goals=node('div',done,'wb-goal-review');
   node('span',goals,'wb-hint',this.plugin.t('goalReview'));
   for(const {goal,count} of this.checkedGoals){
    const link=button(goals,goal.title+' · '+checkinCount(this.plugin,count),()=>{this.close();this.host.openGoal(goal);},'wb-review-pill');
    link.dataset.wbFocus='review-goal-'+encodeURIComponent(goal.path);
   }
  }
  if(summary.completed.length){
   const list=node('div',done,'wb-review-completed-list');
   for(const row of summary.completed){
    const item=node('div',list,'wb-review-completed-row');
    icon(item,'check-circle-2');
    node('span',item,'wb-review-completed-name',this.taskTitle(row));
    this.renderOriginBadge(item,row);
   }
  }else{
   node('p',done,'wb-review-empty-line','今天还没有已完成的任务。');
  }

  const follow=node('section',el,'wb-review-section wb-review-panel');
  const followHead=node('div',follow,'wb-review-sec-head');
  const followTitle=node('div',followHead,'wb-review-sec-title');
  node('h3',followTitle,'','待收尾任务');
  if(summary.focus.length)node('span',followTitle,'wb-review-stat',summary.focus.length+' 项');
  if(!summary.focus.length){
   const clear=node('div',follow,'wb-review-clear');
   icon(clear,'check-circle-2');
   node('span',clear,'','今天已收口，明天见');
  }else{
   const toolbar=node('div',follow,'wb-review-bulk');
   node('span',toolbar,'wb-review-bulk-label','批量处理');
   const bulkBtns=node('div',toolbar,'wb-review-actions');
   for(const action of bulkActions){
    const rows=summary.focus.filter(row=>this.applicable(row,action.key,tomorrow));
    if(rows.length)this.actionButton(bulkBtns,'全部'+action.label+' ('+rows.length+')',rows,action.key,tomorrow,'review-all-'+action.key,true);
   }
   const taskList=node('div',follow,'wb-review-list');
   for(const row of summary.focus){
    const line=node('div',taskList,'wb-review-item');
    const main=node('div',line,'wb-review-task-main');
    const check=button(main,'',()=>this.completeWithGate(row,tomorrow),'wb-checkbox-btn is-sm'+(row.state==='doing'?' is-doing':''));
    check.dataset.wbFocus='review-complete-'+row.id;
    check.setAttribute('role','checkbox');
    check.setAttribute('aria-checked','false');
    check.setAttribute('aria-label','完成 '+this.taskTitle(row));
    const info=node('div',main,'wb-review-task-info');
    const subs=scopedDescendants(row);
    const hasDetail=!!(row.note.trim()||subs.length);
    const openDetail=this.expandedTasks.has(row.id);
    if(hasDetail){
     const nameBtn=button(info,this.taskTitle(row),()=>{
      if(this.expandedTasks.has(row.id))this.expandedTasks.delete(row.id);
      else this.expandedTasks.add(row.id);
      this.draw(records,summary,getWeekly,today,tomorrow,incomplete);
     },'wb-review-name wb-review-name-btn');
     nameBtn.setAttribute('aria-expanded',String(openDetail));
     nameBtn.dataset.wbFocus='review-name-'+row.id;
     nameBtn.setAttribute('aria-description','展开备注与子任务');
    }else{
     node('span',info,'wb-review-name',this.taskTitle(row));
    }
    const meta=node('div',info,'wb-review-meta');
    this.renderOriginBadge(meta,row);
    if(row.state==='doing')node('span',meta,'wb-badge wb-badge-doing','进行中');
    const progress=subtreeProgress(row);
    if(progress.total){
     node('span',meta,'wb-kcard-sub','子任务 '+progress.done+'/'+progress.total);
    }
    if(row.scheduled){
     const sched=scheduledDisplay(row.scheduled,today,false);
     node('span',meta,'wb-badge wb-badge-sched',sched.phrase||sched.text);
    }
    if(row.due){
     const due=dueDisplay(row.due,today,false);
     node('span',meta,'wb-badge wb-badge-due wb-due-'+due.level+(due.level==='overdue'?' is-overdue':''),due.phrase||due.text);
    }
    if(row.priority!=='normal')node('span',meta,'wb-badge wb-badge-prio wb-priority-'+row.priority,PRIORITY_SHORT[row.priority]);
    if(row.focused){
     const star=node('span',meta,'wb-review-focus-tag');
     icon(star,'star');node('span',star,'','已关注');
    }
    if(hasDetail&&openDetail){
     const detail=node('div',info,'wb-review-task-detail');
     if(row.note.trim())node('p',detail,'wb-review-task-note',row.note.trim());
     if(subs.length){
      const subList=node('ul',detail,'wb-review-task-subs');
      for(const sub of subs){
       const li=node('li',subList,sub.state==='done'?'is-done':sub.state==='abandoned'?'is-abandoned':'');
       const tag=sub.state==='done'?'[已完成] ':sub.state==='abandoned'?'[已取消] ':sub.state==='paused'?'[已暂停] ':sub.state==='doing'?'[进行中] ':'[未完成] ';
       li.textContent=tag+this.taskTitle(sub);
      }
     }
    }
    const controls=node('div',line,'wb-review-actions');
    for(const action of bulkActions)if(this.applicable(row,action.key,tomorrow))
     this.actionButton(controls,action.label,[row],action.key,tomorrow,'review-'+action.key+'-'+row.id,false);
    if(this.applicable(row,'tomorrow-due',tomorrow))
     this.actionButton(controls,'改截止至明天',[row],'tomorrow-due',tomorrow,'review-tomorrow-due-'+row.id,false);
   }
  }

  const preview=node('details',el,'wb-review-section wb-review-panel wb-review-preview');
  preview.open=expanded;
  const toggle=node('summary',preview,'wb-review-preview-head');
  toggle.dataset.wbFocus='review-records';
  icon(toggle,'chevron-right');
  node('span',toggle,'wb-review-preview-title','今日记录速览');
  node('span',toggle,'wb-review-stat',records.length+' 条');
  if(!records.length)node('p',preview,'wb-review-empty-line','今天还没有记录。');
  else{
   const recList=node('div',preview,'wb-review-list');
   for(const record of records){
    const recKey=record.path+'#'+record.line+'#'+record.heading;
    const donePromote=this.promoted.has(recKey);
    const line=node('div',recList,'wb-review-item wb-review-rec-item');
    node('span',line,'wb-related-time',record.time.slice(0,5));
    const excerpt=this.recordText(record);
    const excerptEl=node('span',line,'wb-review-rec-excerpt',excerpt);
    excerptEl.setAttribute('aria-label',excerpt);
    const promote=button(line,'',()=>this.promote(record),'wb-review-pill'+(donePromote?' is-done':''));
    icon(promote,donePromote?'check':'list-todo');
    node('span',promote,'',donePromote?'已转任务':'转任务');
    if(donePromote){promote.disabled=true;promote.dataset.wbLocked='1';}
    promote.setAttribute('aria-label',(donePromote?'已转任务 ':'转任务 ')+excerpt);
    const doneDistill=this.distilled.has(recKey)||!!record.distilled?.length;
    const distillBtn=button(line,'',()=>{
     new RecordDistillModal(this.plugin,[record],{
      onDistilled:res=>{
       this.distilled.add(recKey);
       this.undoKinds.push({distillKey:recKey});
       this.host.rememberUndo(res.undo);
       this.hasUndo=true;
       this.setStatus(this.plugin.recordPrivacy?'已沉淀到笔记':'已沉淀到 '+res.path.replace(/\.md$/i,''),'ok');
       void this.load();
      }
     }).open();
    },'wb-review-pill'+(doneDistill?' is-done':''));
    icon(distillBtn,doneDistill?'check':'sparkles');
    node('span',distillBtn,'',doneDistill?'已沉淀':'沉淀');
   }
  }
  const controls=Array.from(el.querySelectorAll<HTMLElement>('[data-wb-focus]'));
  (controls.find(control=>control.dataset.wbFocus===focusKey)??(focusKey?copy:undefined))?.focus({preventScroll:true});
  el.scrollTop=prevScroll;
 }
 private drawWeekly(el:HTMLElement,weekly:WeeklySummary,focusKey?:string){
  const contributions=weeklyGoalLines(this.plugin,this.contributions.filter(({goal})=>this.plugin.goals.owns(goal.path)));
  const heading=this.plugin.t('goalWeekReview');
  const pulse=node('section',el,'wb-review-section wb-review-panel');
  const pulseHead=node('div',pulse,'wb-review-sec-head');
  const title=node('div',pulseHead,'wb-review-sec-title');
  node('h3',title,'','本周脉搏（'+weekly.from+' ~ '+weekly.to+'）');
  const copy=button(pulseHead,'',async()=>{
   const visible=contributions.filter(({goal})=>this.plugin.goals.owns(goal.path));
   const ok=await copyText(formatWeeklyMarkdown(weekly,row=>this.taskTitle(row))+weeklyGoalMarkdown(this.plugin,visible));
   this.setStatus(ok?'已复制本周复盘 Markdown':'复制失败',ok?'ok':'error');
  },'wb-review-pill');
  icon(copy,'copy');node('span',copy,'','复制周报');
  copy.dataset.wbFocus='weekly-copy';

  const stats=node('div',pulse,'wb-review-stats');
  node('span',stats,'wb-review-stat'+(weekly.completed.length?' is-accent':''),'完成 '+weekly.completed.length+' 项');
  node('span',stats,'wb-review-stat','新增 '+weekly.createdCount+' 项');
  node('span',stats,'wb-review-stat','记录 '+weekly.recordCount+' 条（活跃 '+weekly.activeDays+' 天）');
  if(weekly.stale.length)node('span',stats,'wb-review-stat','静置 '+weekly.stale.length+' 项');

  if(weekly.completedByList.length){
   const dist=node('div',pulse,'wb-weekly-chips');
   node('span',dist,'wb-hint','清单分布：');
   for(const [list,count] of weekly.completedByList)node('span',dist,'wb-chip',list+' · '+count);
  }
  if(weekly.topNotes.length||weekly.topTags.length){
   const topics=node('div',pulse,'wb-weekly-chips wb-weekly-topics');
   node('span',topics,'wb-hint','高频主题：');
   for(const [path,count] of weekly.topNotes)node('span',topics,'wb-chip',path.replace(/\.md$/i,'').split('/').pop()+' · '+count);
   for(const [tag,count] of weekly.topTags)node('span',topics,'wb-chip',tag+' · '+count);
  }

  if(contributions.length){
   const section=node('section',el,'wb-review-section wb-review-panel wb-goal-weekly');
   node('h3',section,'',heading);
   for(const {goal,summary} of contributions){
    const row=node('div',section,'wb-goal-review');
    const link=button(row,goal.title,()=>{this.close();this.host.openGoal(goal);},'wb-review-pill');
    link.dataset.wbFocus='weekly-goal-'+encodeURIComponent(goal.path);
    node('span',row,'wb-goal-weekly-summary',summary);
    const existing=weeklyReview(goal.reviews,weekly.from,weekly.to);
    if(existing){
     const reviewed=button(row,this.plugin.t('reviewReviewed'),()=>{
      const target=this.plugin.goals.reviewTarget(existing);
      this.close();return this.plugin.openTarget(target);
     },'wb-review-pill wb-goal-weekly-reviewed');
     reviewed.dataset.wbFocus='weekly-reviewed-'+encodeURIComponent(goal.path);
     continue;
    }
    const writeBtn=button(row,'',()=>{
     this.close();
     new GoalReviewModal(this.plugin,goal,{onReturn:()=>this.host.returnWeekly()}).open();
    },'wb-review-pill is-quiet wb-goal-weekly-write');
    writeBtn.dataset.wbFocus='weekly-write-'+encodeURIComponent(goal.path);
    icon(writeBtn,'notebook-pen');node('span',writeBtn,'',this.plugin.t('reviewWrite'));
   }
  }
  const distillSec=node('section',el,'wb-review-section wb-review-panel');
  const distillHead=node('div',distillSec,'wb-review-sec-head');
  const dTitle=node('div',distillHead,'wb-review-sec-title');
  node('h3',dTitle,'','本周值得沉淀的记录');
  node('span',dTitle,'wb-review-stat',weekly.highlightRecords.length+' 条');
  if(weekly.highlightRecords.length>1){
   const synth=button(distillHead,'',()=>{
    new RecordDistillModal(this.plugin,weekly.highlightRecords,{
     onDistilled:res=>{this.undoKinds.push({});this.host.rememberUndo(res.undo);this.hasUndo=true;this.setStatus(this.plugin.recordPrivacy?'已合成笔记':'已合成到 '+res.path.replace(/\.md$/i,''),'ok');void this.load();}
    }).open();
   },'wb-review-pill');
   icon(synth,'sparkles');node('span',synth,'','一键合成笔记');
  }
  if(!weekly.highlightRecords.length){
   node('p',distillSec,'wb-review-empty-line','本周还没有星标、长文或批注记录。');
  }else{
   const list=node('div',distillSec,'wb-review-list');
   for(const rec of weekly.highlightRecords){
    const recKey=rec.path+'#'+rec.line+'#'+rec.heading;
    const item=node('div',list,'wb-review-item wb-review-rec-item');
    node('span',item,'wb-related-time',rec.date.slice(5)+' '+rec.time.slice(0,5));
    const ex=this.recordText(rec);
    node('span',item,'wb-review-rec-excerpt',ex).setAttribute('aria-label',ex);
    const doneDistill=this.distilled.has(recKey)||!!rec.distilled?.length;
    const dBtn=button(item,'',()=>{
     new RecordDistillModal(this.plugin,[rec],{
      onDistilled:res=>{this.distilled.add(recKey);this.undoKinds.push({distillKey:recKey});this.host.rememberUndo(res.undo);this.hasUndo=true;this.setStatus(this.plugin.recordPrivacy?'已沉淀到笔记':'已沉淀到 '+res.path.replace(/\.md$/i,''),'ok');void this.load();}
     }).open();
    },'wb-review-pill'+(doneDistill?' is-done':''));
    icon(dBtn,doneDistill?'check':'sparkles');node('span',dBtn,'',doneDistill?'已沉淀':'沉淀');
   }
  }

  const debtSec=node('section',el,'wb-review-section wb-review-panel');
  const debtHead=node('div',debtSec,'wb-review-sec-head');
  const debtTitle=node('div',debtHead,'wb-review-sec-title');
  node('h3',debtTitle,'','下周待续与任务体检');
  if(weekly.stale.length&&this.host.openTriage){
   const triageBtn=button(debtHead,'',()=>{this.close();this.host.openTriage!();},'wb-review-pill');
   icon(triageBtn,'filter');node('span',triageBtn,'','分拣 '+weekly.stale.length+' 项静置任务');
  }
  if(!weekly.pendingFocus.length){
   node('p',debtSec,'wb-review-empty-line','当前没有积压的聚焦任务。');
  }else{
   const list=node('div',debtSec,'wb-review-completed-list');
   for(const row of weekly.pendingFocus.slice(0,10)){
    const r=node('div',list,'wb-review-completed-row');
    icon(r,'circle');
    node('span',r,'wb-review-completed-name',this.taskTitle(row));
    this.renderOriginBadge(r,row);
   }
  }
  const controls=Array.from(el.querySelectorAll<HTMLElement>('[data-wb-focus]'));
  (controls.find(control=>control.dataset.wbFocus===focusKey)??(focusKey?copy:undefined))?.focus({preventScroll:true});
 }
 private sourceFor(row:WorkbenchRecord){return this.plugin.goals.owns(row.path)?this.plugin.goalTasks(row.path):this.plugin.workbench;}
 private renderOriginBadge(parent:HTMLElement,row:WorkbenchRecord){
  if(row.goalPath&&row.goalTitle){
   const goal=this.goalsByPath.get(row.goalPath);
   const badge=button(parent,'',()=>{if(goal){this.close();this.host.openGoal(goal);}},'wb-meta-list wb-meta-goal');
   icon(badge,'target');node('span',badge,'',row.goalTitle);
   badge.dataset.wbFocus='review-goal-badge-'+row.id;
   badge.setAttribute('aria-label',this.plugin.t('openGoalDetail').replace('{title}',row.goalTitle));
   return;
  }
  node('span',parent,'wb-meta-list',row.list);
 }
 private taskTitle(row:WorkbenchRecord){return this.plugin.workbench.display(row)||'未命名任务';}
 private recordText(row:RecordEntry){return recordExcerpt(this.plugin.data.sanitize(row.text,row.path).text)||'记录';}
 private applicable(row:WorkbenchRecord,action:ReviewAction,tomorrow:string){
  if(action==='tomorrow')return row.scheduled!==tomorrow||!!row.focused||row.state==='doing';
  if(action==='tomorrow-due')return !!row.due&&row.due<tomorrow;
  if(action==='stop')return row.state==='doing';
  if(action==='unfocus')return row.focused;
  return true;
 }
 private actionButton(parent:HTMLElement,label:string,rows:WorkbenchRecord[],action:ReviewAction,tomorrow:string,key:string,bulk:boolean){
  const cls=bulk?'wb-review-pill is-bulk'+(action==='pause'?' is-quiet':''):action==='tomorrow-due'?'wb-review-pill is-quiet':'wb-review-pill';
  const control=button(parent,label,()=>{
   if(bulk&&rows.length>1){
    const hint=action==='tomorrow'?'将计划日期顺延至明天（保留原截止日期）、移出今日聚焦并退出进行中，可通过撤销恢复。':'批量更新后可通过撤销恢复。';
    new ProposalModal(this.plugin,{
     title:'确认批量处理',body:'将对 '+rows.length+' 项待收尾任务执行「'+label.replace(/ \(\d+\)$/,'')+'」。',hint,confirm:'确认执行',
     onConfirm:()=>this.apply(rows,action,tomorrow)
    }).open();
    return;
   }
   void this.apply(rows,action,tomorrow);
  },cls);
  control.dataset.wbFocus=key;
  if(rows.length===1)control.setAttribute('aria-label',label+' '+this.taskTitle(rows[0]));
  if(action==='tomorrow')control.setAttribute('aria-description','将计划日期顺延至明天（保留原截止日期），同时移出今日聚焦并退出进行中');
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
  for(const control of Array.from(this.contentEl.querySelectorAll('button'))){
   control.disabled=busy||control.dataset.wbLocked==='1';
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
