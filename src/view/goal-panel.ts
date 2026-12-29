import { Menu, Platform, setTooltip } from 'obsidian';
import { calendarDate, calendarShiftParts } from '../capture-service';
import { wikiLinks } from '../markdown-tokens';
import type { MessageKey } from '../i18n';
import type HomePlugin from '../main';
import type { FlashTone } from './flash';
import { recordExcerpt, type RecordEntry, type RecordSnapshot } from '../record-service';
import { currentCheckin, goalActivity, goalMetricStats, goalRelatedNotes, parseGoalValue, summarizeCheckins, type GoalRange, type GoalCheckinInput, type GoalActivityFilter, type GoalCheckinEntry } from '../workbench/goal-checkins';
import { GOAL_TASK_SECTION, scanWorkbench } from '../workbench/parse';
import { PIN_LIMIT, type LongTermGoal } from '../workbench/long-term-goals';
import { button, errorText, icon, node, showMenuAt } from './dom';
import { checkinCount, metricSummary, quantity, weekSummary } from './goal-summary';
import { reviewBody } from './goal-review-actions';
import { evaluateGoalPlan, lastWeekPending, planPeriodBounds, planProgress, recentReviews, splitReviewTasks, type GoalReviewSnapshot } from '../workbench/goal-reviews';
import { GoalPlanModal } from './modals/goal-plan';
import { GoalReviewModal } from './modals/goal-review';
import { ProposalModal } from './modals/confirm';
import { canCheckin, GoalFormModal, goalValueInput } from './modals/goal-checkin';
import { openCustomShare } from './modals/share-note';
import { buildGoalShareCard } from '../share/cards';

export interface GoalPanelHost {
 render():Promise<void>;
 notify(text:string,tone?:FlashTone):void;
 notifyUndo?(text:string,undo:()=>Promise<void>):void;
 focusAfterRender(key:string):void;
 goalProgress(goal:LongTermGoal):Promise<void>;
 addGoalTask(goal:LongTermGoal,openModal?:boolean):void;
 batchAddGoalTasks(goal:LongTermGoal):void;
 goalRecords():RecordSnapshot|undefined;
 previewProgress(el:HTMLElement,record:RecordEntry,text:string):void;
 revealRecord(record:RecordEntry):void;
}

function hint(el:HTMLElement,label:string){
 el.setAttribute('aria-label',label);
 setTooltip(el,label);
}

export class GoalPanel {
 private filter:GoalActivityFilter='all';
 private day?:string;
 private relatedPath?:string;
 private range:GoalRange='week';
 private collapsed?:boolean;
 private commitments=new Map<string,{decision:string;count:number;state:'closed'|'short'|'full'}>();
 private openHistory=new Set<string>();
 private tab:'tasks'|'activity'|'stats'='tasks';
 get activity(){return this.tab==='activity';}
 get tasks(){return this.tab==='tasks';}
 private receipt?:GoalCheckinEntry;
 private edit?:{entry:GoalCheckinEntry;text:string;inline:boolean;amount:string;changed:boolean};
 private busy=new Set<string>();
 constructor(private readonly plugin:HomePlugin,private readonly host:GoalPanelHost,private readonly switchView:(apply:()=>void)=>void){}
 private t(key:MessageKey){return this.plugin.t(key);}
 reset(){
  this.filter='all';this.day=undefined;this.relatedPath=undefined;this.tab='tasks';this.range='week';
  this.receipt=undefined;this.edit=undefined;
 }
 private show(tab:GoalPanel['tab'],day?:string,filter:GoalActivityFilter='all'){
  this.switchView(()=>{
   this.tab=tab;this.day=day;this.filter=filter;this.relatedPath=undefined;
  });
 }
 private async write(goal:LongTermGoal,apply:()=>Promise<void>,controls?:HTMLElement):Promise<boolean>{
  if(this.busy.has(goal.path))return false;
  this.busy.add(goal.path);
  const buttons=Array.from(controls?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);
  for(const btn of buttons)btn.disabled=true;
  try{await apply();}
  finally{
   this.busy.delete(goal.path);
   for(const btn of buttons)btn.disabled=false;
  }
  await this.host.render();
  return true;
 }
 private add(goal:LongTermGoal,controls?:HTMLElement,input?:GoalCheckinInput,quick=false):Promise<boolean>{
  return this.write(goal,async()=>{
   const entry=await this.plugin.goals.addCheckin(goal,input??currentCheckin(this.plugin.capture.environment.now()));
   if(quick){
    const label=goal.title+' · '+(input&&input.date!==currentCheckin(this.plugin.capture.environment.now()).date?input.date+' '+this.t('goalAdded'):this.t('goalChecked'));
    const undo=async()=>{
     await this.plugin.goals.removeCheckin(goal,entry);
     if(this.receipt?.path===goal.path&&this.receipt.line===entry.line)this.receipt=undefined;
    };
    if(this.host.notifyUndo)this.host.notifyUndo(label,undo);
    else this.host.notify(label);
   }
   this.receipt=entry;this.edit=undefined;
   if(this.activity){this.day=undefined;this.relatedPath=undefined;this.filter='all';}
  },controls);
 }
 private openBackdate(goal:LongTermGoal,today:string,controls?:HTMLElement,options?:{requireMetric?:boolean;initialDate?:string;quick?:boolean}){
  new GoalFormModal(this.plugin).checkin(goal,today,input=>this.add(goal,controls,input,!!options?.quick),options);
 }
 private undoToday(goal:LongTermGoal,today:string,controls?:HTMLElement){
  const entries=goal.checkins.filter(item=>item.date===today);
  const target=entries[0];
  if(!target)return;
  const run=()=>this.write(goal,async()=>{
   await this.plugin.goals.removeCheckin(goal,target);
   if(this.receipt?.path===goal.path&&this.receipt.line===target.line)this.receipt=undefined;
   this.edit=undefined;
   this.host.notify(goal.title+' · '+this.t('goalUndone'));
  },controls);
  if(target.note||target.metric||target.metricInvalid){
   const detail=[target.date,target.time,target.metric?target.metric.name+' '+quantity(target.metric.value,target.metric.unit):'',target.note].filter(Boolean).join(' · ');
   new ProposalModal(this.plugin,{
    title:this.t(entries.length>1?'goalUndoLatest':'goalUndoToday'),
    body:goal.title+' · '+detail,
    confirm:this.t('goalUndo'),
    danger:true,
    onConfirm:async()=>{await run();}
   }).open();
  }else void run().catch(error=>this.host.notify(errorText(error),'error'));
 }
 private openCheckinMenu(anchor:HTMLElement,goal:LongTermGoal,today:string,controls?:HTMLElement,quick=false){
  const menu=new Menu();
  const failed=(error:unknown)=>this.host.notify(errorText(error),'error');
  const run=(date?:string)=>void this.add(goal,controls,date?{date}:undefined,quick).catch(failed);
  const todayEntries=goal.checkins.filter(item=>item.date===today);
  const checked=todayEntries.length>0;
  if(!checked)menu.addItem(item=>item.setTitle(this.t('goalCheck')).setIcon('circle-check').onClick(()=>run()));
  if(goal.metric)menu.addItem(item=>item.setTitle(this.t('goalWithValue')).setIcon('hash').onClick(()=>this.openBackdate(goal,today,controls,{requireMetric:true,quick})));
  if(checked)menu.addItem(item=>item.setTitle(this.t('goalAgain')).setIcon('plus').onClick(()=>run()));
  menu.addItem(item=>item.setTitle(this.t('goalYesterday')).setIcon('history').onClick(()=>run(calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),-1)))));
  menu.addItem(item=>item.setTitle(this.t('goalBackdate')).setIcon('calendar-plus').onClick(()=>this.openBackdate(goal,today,controls,{quick})));
  if(checked){
   menu.addSeparator();
   menu.addItem(item=>item.setTitle(this.t(todayEntries.length>1?'goalUndoLatest':'goalUndoToday')).setIcon('undo-2').onClick(()=>this.undoToday(goal,today,controls)));
  }
  showMenuAt(anchor,menu);
 }
 quickMenu(menu:Menu,goals:LongTermGoal[]){
  const enabled=goals.filter(canCheckin);
  if(enabled.length)menu.addSeparator();
  for(const goal of enabled)menu.addItem(item=>item.setTitle(this.t('goalQuickFor')+goal.title).setIcon('circle-check')
   .setDisabled(this.busy.has(goal.path)).onClick(()=>void this.add(goal,undefined,undefined,true).catch(error=>this.host.notify(errorText(error),'error'))));
 }
 toggleMenu(menu:Menu,goal:LongTermGoal,goals:LongTermGoal[]){
  const failed=(error:unknown)=>this.host.notify(errorText(error),'error');
  menu.addItem(item=>item.setTitle(this.t('goalAddTask')+'…').setIcon('list-plus').onClick(()=>this.host.addGoalTask(goal,true)));
  menu.addItem(item=>item.setTitle(this.t('goalBatchAddTask')+'…').setIcon('list-checks').onClick(()=>this.host.batchAddGoalTasks(goal)));
  menu.addItem(item=>item.setTitle(this.t(goal.pinned?'goalUnpin':'goalPin')).setIcon(goal.pinned?'pin-off':'pin')
   .setDisabled(this.busy.has(goal.path)).onClick(()=>{
    const pinned=goals.filter(item=>item.status==='active'&&item.pinned);
    if(!goal.pinned&&pinned.length>=PIN_LIMIT){
     new GoalFormModal(this.plugin).replace(goal,pinned,previous=>this.write(goal,()=>this.plugin.goals.replacePinned(previous,goal)));
    }else void this.write(goal,()=>this.plugin.goals.setPinned(goal,!goal.pinned)).catch(failed);
   }));
  menu.addItem(item=>item.setTitle(this.t('planSetup')).setIcon('calendar-days').onClick(()=>new GoalPlanModal(this.plugin,goal).open()));
  menu.addItem(item=>item.setTitle(this.t('reviewWrite')).setIcon('notebook-pen').onClick(()=>new GoalReviewModal(this.plugin,goal).open()));
  if(goal.checkinEnabled){
   const today=calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),0));
   const yesterday=calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),-1));
   menu.addItem(item=>item.setTitle(this.t('goalYesterday')).setIcon('history')
    .setDisabled(this.busy.has(goal.path)).onClick(()=>void this.add(goal,undefined,{date:yesterday},true).catch(failed)));
   menu.addItem(item=>item.setTitle(this.t('goalBackdate')).setIcon('calendar-plus')
    .setDisabled(this.busy.has(goal.path)).onClick(()=>this.openBackdate(goal,today,undefined,{quick:true})));
   if(goal.checkins.some(item=>item.date===today))menu.addItem(item=>item.setTitle(this.t('goalUndoToday')).setIcon('undo-2')
    .setDisabled(this.busy.has(goal.path)).onClick(()=>this.undoToday(goal,today)));
   menu.addItem(item=>item.setTitle(this.t('goalMetricSetup')).setIcon('ruler').onClick(()=>{
    new GoalFormModal(this.plugin).metric(goal,metric=>this.write(goal,async()=>{
     await this.plugin.goals.setMetric(goal,metric);
     this.receipt=undefined;this.edit=undefined;
    }));
   }));
  }
  menu.addItem(item=>item.setTitle(this.t(goal.checkinEnabled?'goalDisable':'goalEnable')).setIcon('calendar-check')
   .setDisabled(this.busy.has(goal.path)).onClick(()=>void this.write(goal,async()=>{
    await this.plugin.goals.setCheckinEnabled(goal,!goal.checkinEnabled);
    if(this.receipt?.path===goal.path)this.receipt=undefined;
   }).catch(error=>this.host.notify(errorText(error),'error'))));
 }
 private enhanceRail(bar:HTMLElement,rail:HTMLElement,signal:AbortSignal){
  const win=rail.win;
  const sync=()=>{
   const remaining=rail.scrollWidth-rail.clientWidth;
   bar.classList.toggle('has-left',remaining>1&&rail.scrollLeft>1);
   bar.classList.toggle('has-right',remaining>1&&rail.scrollLeft<remaining-1);
  };
  for(const side of ['left','right'] as const){
   const left=side==='left';
   const step=button(bar,'',()=>{
    rail.scrollLeft+=rail.clientWidth*.65*(left?-1:1);
    sync();
   },'wb-goal-step is-'+side);
   if(left)rail.before(step);
   icon(step,'chevron-'+side);
   hint(step,this.t(left?'goalScrollLeft':'goalScrollRight'));
  }
  rail.addEventListener('wheel',event=>{
   if(rail.scrollWidth<=rail.clientWidth+1||Math.abs(event.deltaY)<=Math.abs(event.deltaX))return;
   event.preventDefault();
   rail.scrollLeft+=event.deltaY;
  },{passive:false,signal});
  rail.addEventListener('scroll',sync,{passive:true,signal});
  const observer=new ResizeObserver(sync);
  observer.observe(rail);
  const frame=win.requestAnimationFrame(sync);
  signal.addEventListener('abort',()=>{
   win.cancelAnimationFrame(frame);
   observer.disconnect();
  },{once:true});
 }
 shortcuts(parent:HTMLElement,goals:LongTermGoal[],today:string,signal:AbortSignal,select:(path?:string)=>void){
  const pinned=goals.filter(goal=>goal.status==='active'&&goal.pinned).slice(0,PIN_LIMIT);
  if(!pinned.length)return;
  const phone=Platform.isPhone||!!parent.closest('.is-phone');
  const collapsed=this.collapsed??phone;
  const bar=node('nav',parent,'wb-goal-shortcuts');
  bar.setAttribute('aria-label',this.t('goalShortcuts'));
  const toggle=button(bar,'',()=>{this.collapsed=!collapsed;return this.host.render();},'wb-icon-button');
  toggle.dataset.wbFocus='goal-collapse';
  toggle.setAttribute('aria-expanded',String(!collapsed));
  icon(toggle,collapsed?'chevron-right':'chevron-down');hint(toggle,this.t('goalShortcuts'));
  const rail=node('div',bar,'wb-goal-quick-rail');
  if(collapsed)node('span',rail,'',this.t('goalShortcuts')+' · '+pinned.length);
  else for(const goal of pinned){
   const pill=node('div',rail,'wb-goal-quick');
   this.dot(pill,goal,today);
   const pick=button(pill,'',()=>select(goal.path),'wb-goal-direct');
   pick.dataset.wbGoalPath=goal.path;
   node('span',pick,'wb-goal-pill-title',goal.title);
   let summary=goal.done+'/'+goal.total;
   if(canCheckin(goal)){
    const stats=goalMetricStats(goal.checkins,'week',today,goal.metric);
    summary='· '+[this.t('goalShortDays').replace('{n}',String(stats.days)),metricSummary(this.plugin,stats)].filter(Boolean).join(' ');
   }
   node('span',pick,'wb-goal-quick-meta',summary);
   hint(pick,goal.title+' '+summary);
   const add=button(pill,'',()=>this.host.addGoalTask(goal,false),'wb-goal-quick-add');
   icon(add,'plus');
   add.dataset.wbFocus='goal-add-task-'+encodeURIComponent(goal.path);
   hint(add,this.t('goalAddTaskTo').replace('{title}',goal.title));
  }
  this.enhanceRail(bar,rail,signal);
  button(bar,this.t('goalOverview'),()=>select(),'wb-text-button').dataset.wbFocus='goal-overview';
 }
 progressDates(today:string){
  const dates=new Map<string,string>();
  for(const record of this.host.goalRecords()?.items??[]){
   if(record.date>today||!this.plugin.data.allowed(record.path))continue;
   for(const link of wikiLinks(record.text)){
    const path=this.plugin.data.resolveLink(link.target,record.path)?.path;
    if(path&&record.date>(dates.get(path)??''))dates.set(path,record.date);
   }
  }
  return dates;
 }
 private plan(goal:LongTermGoal,today:string,compact=false){
  if(!goal.plan||goal.status!=='active')return '';
  const range=planPeriodBounds(goal.plan.cadence,today);
  return planProgress(evaluateGoalPlan(goal.checkins,goal.plan,{...range,kind:'custom'},goal.metric,today),this.plugin.resolvedLocale(),compact);
 }
 overview(pick:HTMLElement,row:HTMLElement,goal:LongTermGoal,today:string,progress?:string){
  const main=node('div',pick,'wb-goal-pick-main');
  if(goal.pinned)icon(main,'pin');
  node('span',main,'wb-goal-title',goal.title);
  const stats=summarizeCheckins(goal.checkins,today);
  if(goal.checkinEnabled){
   const rhythm=node('span',main,'wb-goal-mini');
   for(const day of stats.rhythm14.slice(-7))node('span',rhythm,day.count?'is-checked':'');
   hint(rhythm,stats.rhythm14.slice(-7).map(day=>day.date+' · '+checkinCount(this.plugin,day.count)).join('\n'));
  }
  const last=[progress,stats.lastDate,goal.closedOn,...goal.completedDates,...goal.taskDates]
   .reduce<string>((latest,date)=>date&&date<=today&&date>latest?date:latest,'');
  const days=(Date.parse(today)-Date.parse(last))/86400000;
  const ago=!last?this.t('goalNoActivity'):days===0?this.t('goalToday'):days===1?this.t('goalPrevious'):this.t('goalAgo').replace('{n}',String(days));
  node('span',main,'wb-goal-count',ago);
  const meta=node('div',pick,'wb-goal-pick-meta');
  const summary=goal.checkinEnabled?weekSummary(this.plugin,goalMetricStats(goal.checkins,'week',today,goal.metric)):this.t('goalTasks')+' '+goal.done+'/'+goal.total;
  node('span',meta,'',summary);
  const plan=this.plan(goal,today,true);
  if(plan)node('span',meta,'wb-goal-plan-state',(goal.plan?.cadence==='monthly'?this.t('goalMonth')+' ':'')+plan);
  if(goal.status!=='active')node('span',meta,'',this.t(goal.status==='invalid'?'goalBadStatus':goal.status==='completed'?'goalFinished':'goalAbandoned'));
  this.dot(row,goal,today);
  if(goal.status==='active'){
   const addTask=button(row,'',()=>this.host.addGoalTask(goal,true),'wb-icon-button wb-goal-row-add');
   addTask.dataset.wbFocus='goal-add-task-'+encodeURIComponent(goal.path);
   icon(addTask,'plus');hint(addTask,this.t('goalAddTaskTo').replace('{title}',goal.title));
   const log=button(row,'',()=>this.host.goalProgress(goal),'wb-icon-button');
   log.dataset.wbFocus='goal-progress-'+encodeURIComponent(goal.path);
   icon(log,'notebook-pen');hint(log,this.t('nowProgress'));
  }
 }
 dot(row:HTMLElement,goal:LongTermGoal,today:string){
  if(!canCheckin(goal))return;
  const checked=goal.checkins.some(entry=>entry.date===today);
  const dot=button(row,'',()=>{
   if(checked){this.openCheckinMenu(dot,goal,today,row,true);return;}
   return this.add(goal,row,undefined,true);
  },'wb-goal-dot'+(checked?' is-checked':''));
  dot.dataset.wbFocus='goal-dot-'+encodeURIComponent(goal.path);
  dot.disabled=this.busy.has(goal.path);
  dot.addEventListener('contextmenu',event=>{
   event.preventDefault();
   if(!this.busy.has(goal.path))this.openCheckinMenu(dot,goal,today,row,true);
  });
  hint(dot,goal.title+' · '+this.t(checked?'goalCheckedHint':'goalCheck'));
 }
 actions(parent:HTMLElement,goal:LongTermGoal,today:string){
  if(goal.status!=='active')return;
  button(parent,this.t('nowProgress'),()=>this.host.goalProgress(goal),'wb-text-button').dataset.wbFocus='goal-progress';
  if(!canCheckin(goal))return;
  const group=node('div',parent,'wb-goal-check-actions');
  const checked=goal.checkins.some(item=>item.date===today);
  const main=button(group,this.t(checked?'goalChecked':'goalCheck'),()=>{
   if(checked){this.openCheckinMenu(main,goal,today,group);return;}
   return this.add(goal,group);
  },checked?'wb-review-pill is-accent':'wb-primary');
  main.dataset.wbFocus='goal-checkin';main.disabled=this.busy.has(goal.path);
  if(checked)hint(main,this.t('goalCheckedHint'));
  const more=button(group,'',()=>this.openCheckinMenu(more,goal,today,group),'wb-icon-button');
  icon(more,'chevron-down');hint(more,this.t('goalMore'));more.setAttribute('aria-haspopup','menu');
  more.dataset.wbFocus='goal-checkin-more';more.disabled=this.busy.has(goal.path);
 }
 private remove(goal:LongTermGoal,entry:GoalCheckinEntry,host:HTMLElement){
  return this.write(goal,async()=>{
   await this.plugin.goals.removeCheckin(goal,entry);
   this.receipt=undefined;this.edit=undefined;
  },host);
 }
 private editor(host:HTMLElement,goal:LongTermGoal,entry:GoalCheckinEntry,inline:boolean){
  const metric=entry.metric??goal.metric;
  const edit=this.edit;
  if(!edit||edit.inline!==inline||edit.entry.path!==goal.path||edit.entry.line!==entry.line){
   const start=button(host,inline?this.t('goalNote'):'',()=>{
    this.edit={entry,text:entry.note,inline,amount:entry.metric?String(entry.metric.value):'',changed:false};
    this.host.focusAfterRender('goal-note-'+entry.line);
    return this.host.render();
   },inline?'wb-text-button':'wb-icon-button');
   if(!inline){icon(start,'pencil');hint(start,this.t(metric?'goalEditValue':'goalEdit'));}
   start.dataset.wbFocus=inline?'goal-add-note':'goal-edit-'+entry.line;
   return;
  }
  const form=node('div',host,'wb-goal-editor');
  const amount=metric?goalValueInput(form,metric,edit.amount):undefined;
  if(amount){
   amount.dataset.wbFocus='goal-value-'+entry.line;
   amount.addEventListener('input',()=>{edit.amount=amount.value;edit.changed=true;});
  }
  if(entry.metricInvalid)button(form,this.t('goalClearValue'),()=>{
   if(amount)amount.value='';
   edit.amount='';edit.changed=true;
  },'wb-text-button');
  const input=node('input',form);
  input.type='text';input.value=edit.text;input.placeholder=this.t('goalNote');
  input.setAttribute('aria-label',this.t('goalEdit'));input.dataset.wbFocus='goal-note-'+entry.line;
  input.addEventListener('input',()=>{edit.text=input.value;});
  const save=button(form,this.t('goalSave'),()=>this.write(goal,async()=>{
   const value=parseGoalValue(edit.amount);
   if(edit.changed&&edit.amount.trim()&&!value)throw Error(this.t('goalInvalidValue'));
   const patch=edit.changed?{metric:metric&&value?{...metric,value}:null}:{};
   const updated=await this.plugin.goals.updateCheckin(goal,edit.entry,{...patch,note:input.value});
   this.receipt=this.receipt?.line===entry.line&&this.receipt.path===entry.path?updated:undefined;
   this.edit=undefined;
  },form),'wb-text-button');
  const cancel=button(form,this.t('goalCancel'),()=>{this.edit=undefined;return this.host.render();},'wb-text-button');
  form.addEventListener('keydown',event=>{
   if(event.target!==input&&event.target!==amount)return;
   if(event.isComposing||!['Enter','Escape'].includes(event.key))return;
   event.preventDefault();event.stopPropagation();
   (event.key==='Enter'?save:cancel).click();
  });
 }
 private feedback(panel:HTMLElement,goal:LongTermGoal,today:string){
  const entry=this.receipt;
  if(!entry||entry.path!==goal.path||goal.status!=='active')return;
  const bar=node('div',panel,'wb-goal-feedback');
  bar.setAttribute('role','status');
  const badge=node('span',bar,'wb-goal-feedback-badge');
  icon(badge,'check');
  node('span',badge,'',entry.date===today?this.t('goalChecked'):entry.date+' '+this.t('goalAdded'));
  this.editor(bar,goal,entry,true);
  button(bar,this.t('goalWrite'),()=>this.host.goalProgress(goal),'wb-text-button').dataset.wbFocus='goal-write-progress';
  button(bar,this.t('goalUndo'),()=>this.remove(goal,entry,bar),'wb-text-button').dataset.wbFocus='goal-undo';
  const close=button(bar,'',()=>{this.receipt=undefined;if(this.edit?.inline)this.edit=undefined;bar.remove();},'wb-icon-button');
  icon(close,'x');hint(close,this.t('goalDismiss'));
 }
 private dayMenu(anchor:HTMLElement,goal:LongTermGoal,today:string,date:string,count:number){
  const menu=new Menu();
  if(canCheckin(goal))menu.addItem(item=>item.setTitle(this.t('goalBackdateDay').replace('{date}',date)).setIcon('calendar-plus')
   .onClick(()=>this.openBackdate(goal,today,undefined,{initialDate:date})));
  if(count>0)menu.addItem(item=>item.setTitle(this.t('goalViewDay')).setIcon('list').onClick(()=>this.show('activity',date,'checkin')));
  showMenuAt(anchor,menu);
 }
 private rhythm(parent:HTMLElement,goal:LongTermGoal,today:string){
  const stats=summarizeCheckins(goal.checkins,today);
  const strip=node('div',parent,'wb-goal-rhythm');
  for(const {date,count} of stats.rhythm14){
   const backdate=count===0&&canCheckin(goal);
   const cell=button(strip,'',()=>{
    if(backdate){this.openBackdate(goal,today,undefined,{initialDate:date});return;}
    this.show('activity',this.day===date?undefined:date);
   },'wb-goal-day is-heat-'+Math.min(count,4));
   cell.dataset.wbFocus='goal-day-'+date;
   cell.setAttribute('aria-pressed',String(date===this.day));
   if(canCheckin(goal))cell.addEventListener('contextmenu',event=>{
    event.preventDefault();
    this.dayMenu(cell,goal,today,date,count);
   });
   hint(cell,date+' · '+checkinCount(this.plugin,count)+(backdate?' · '+this.t('goalBackdateTap'):''));
  }
  const days=stats.daysSinceLast;
  const last=days===undefined?'':days===0?this.t('goalToday'):days===1?this.t('goalPrevious'):this.t('goalAgo').replace('{n}',String(days));
  const totals=this.t('goalStats').replace('{w}',String(stats.weekDays)).replace('{m}',String(stats.last30Days)).replace('{n}',String(stats.totalCount));
  node('span',parent,'wb-goal-stats',totals+(last?' · '+this.t('goalLast')+last:''));
 }
 render(panel:HTMLElement,goal:LongTermGoal,today:string){
  this.feedback(panel,goal,today);
  const row=node('div',panel,'wb-goal-summary');
  const tabs=node('div',row,'wb-goal-seg');
  const history=goal.checkinEnabled||goal.checkins.length>0;
  if(!history&&this.tab==='stats')this.tab='tasks';
  for(const [key,label] of [['tasks','modeTasks'],['activity','goalActivity'],['stats','goalStatistics']] as const){
   if(key==='stats'&&!history)continue;
   const selected=this.tab===key;
   const tab=button(tabs,this.t(label),()=>this.show(key),'wb-goal-seg-btn'+(selected?' is-active':''));
   tab.dataset.wbFocus='goal-'+key;
   tab.setAttribute('aria-pressed',String(selected));
  }
  const progress=this.plan(goal,today);
  if(progress||goal.status==='active'){
   const end=node('div',row,'wb-goal-summary-end');
   if(progress)node('span',end,'wb-goal-plan-state',progress);
   if(goal.status==='active'){
    const pending=lastWeekPending(goal,today,this.host.goalRecords()?.items??[],this.plugin.data);
    const review=button(end,'',()=>new GoalReviewModal(this.plugin,goal,{initialRange:pending?'last':'week'}).open(),'wb-goal-review-btn');
    review.dataset.wbFocus='goal-review-write';
    icon(review,'notebook-pen');
    node('span',review,'',this.t('reviewWrite'));
    if(pending)node('span',review,'wb-goal-pending','· '+this.t('reviewLastPending'));
   }
  }
  const reviews=recentReviews(goal.reviews);
  const latest=reviews.find(item=>item.nextAdjustment);
  if(goal.status==='active'&&latest)this.commitment(panel,goal,latest);
  if(this.tab==='stats')this.statistics(panel,goal,today);
  else if(history){
   const rhythmRow=node('div',panel,'wb-goal-rhythm-row');
   this.rhythm(rhythmRow,goal,today);
  }
  if(this.activity)this.timeline(panel,goal);
  if(!this.tasks)this.history(panel,goal,reviews);
 }
 private commitment(panel:HTMLElement,goal:LongTermGoal,review:GoalReviewSnapshot){
  const key=goal.path+'\0'+review.heading;
  const decision=this.plugin.data.sanitize(review.nextAdjustment!,goal.path).text;
  const count=goal.reviews.filter(item=>item.heading===review.heading).length;
  const remembered=this.commitments.get(key);
  let state=remembered?.decision===decision&&remembered.count===count?remembered.state:'short';
  const bar=node('div',panel,'wb-goal-commitment');
  const draw=()=>{
   bar.replaceChildren();
   const closed=state==='closed';
   const toggle=button(bar,'',()=>{
    state=closed?'short':'closed';draw();
   },'wb-text-button wb-goal-commitment-toggle');
   icon(toggle,closed?'chevron-right':'chevron-down');
   node('span',toggle,'wb-label',this.t('reviewCommitment'));
   hint(toggle,this.t(closed?'reviewExpand':'reviewCollapse'));toggle.setAttribute('aria-expanded',String(!closed));
   this.commitments.set(key,{decision,count,state});
   if(closed)return;
   const full=state==='full';
   const summary=button(bar,full?decision:decision.split('\n')[0],()=>{
    state=full?'short':'full';draw();
   },'wb-text-button wb-goal-commitment-text');
   summary.setAttribute('aria-expanded',String(full));
   if(!full&&decision.includes('\n'))summary.appendText(' …');
   hint(summary,this.t(full?'reviewCollapse':'reviewExpand'));
   button(bar,this.t('reviewView'),()=>this.plugin.openTarget(this.plugin.goals.reviewTarget(review)),'wb-text-button');
  };
  draw();
 }
 history(panel:HTMLElement,goal:LongTermGoal,reviews=recentReviews(goal.reviews)){
  if(!reviews.length)return;
  const list=node('details',panel,'wb-goal-history');
  list.open=!this.tasks||this.openHistory.has(goal.path);
  list.addEventListener('toggle',()=>{
   if(!list.isConnected||!this.tasks)return;
   if(list.open)this.openHistory.add(goal.path);else this.openHistory.delete(goal.path);
  });
  node('summary',list,'',this.t('reviewSection')+' · '+reviews.length);
  const clean=(value:string)=>this.plugin.data.sanitize(value,goal.path).text;
  const titlesInGoal=new Set([...scanWorkbench(goal.version,goal.path,GOAL_TASK_SECTION).byId.values()].map(task=>clean(task.title)));
  for(const review of reviews){
   const card=node('article',list,'wb-goal-review-card');
   const head=node('div',card,'wb-goal-decision-head');
   node('span',head,'wb-label wb-goal-review-heading',review.heading);
   const status=node('span',head,'wb-goal-review-badge');
   const open=button(head,'',()=>this.plugin.openTarget(this.plugin.goals.reviewTarget(review)),'wb-icon-button');
   icon(open,'external-link');hint(open,this.t('reviewOriginal'));
   const summary=node('div',card,'wb-goal-review-abstract');
   const metadata=(snapshot:GoalReviewSnapshot)=>{
    status.textContent=clean(snapshot.status??'');
    summary.textContent=clean(snapshot.summaryLine??(review.noteLink?this.t('reviewNote'):''));
   };
   metadata(review);
   if(review.noteLink){
    const load=()=>{
     if(!list.open)return;
     list.removeEventListener('toggle',load);
     void this.plugin.goals.fullReview(review).then(metadata).catch(()=>{summary.textContent=this.t('goalUnavailable');});
    };
    if(list.open)load();else list.addEventListener('toggle',load);
   }
   const adjustment=clean(review.nextAdjustment??'');
   if(adjustment)node('div',card,'wb-goal-review-next',this.t('reviewAdjustment')+' · '+adjustment);
   reviewBody(this.plugin,card,review,this.t('reviewRead'));
   if(adjustment&&goal.status==='active'){
    const titles=splitReviewTasks(adjustment);
    const converted=titles.every(title=>titlesInGoal.has(title));
    const add=button(card,this.t(converted?'reviewCreated':'reviewConvert'),async()=>{
     add.disabled=true;
     try{
      await this.plugin.goals.convertReviewTasks(this.plugin.goalTasks(goal.path),titles);
      this.plugin.refresh(goal.path);
      add.textContent=this.t('reviewCreated');this.host.notify(this.t('reviewCreated'));
     }catch(error){add.disabled=false;throw error;}
    },'wb-text-button wb-goal-review-convert');
    add.disabled=converted;
   }
  }
 }
 private statistics(panel:HTMLElement,goal:LongTermGoal,today:string){
  const stats=goalMetricStats(goal.checkins,this.range,today,goal.metric);
  const cards=node('div',panel,'wb-goal-cards');
  const card=(label:string,value:string)=>{
   const cell=node('div',cards,'wb-goal-card');
   node('span',cell,'',label);node('span',cell,'wb-kpi-value',value);
  };
  card(this.t('goalDays'),String(stats.days));card(this.t('goalCount'),String(stats.count));
  if(stats.metric)card(stats.metric.name+' · '+stats.metric.unit,metricSummary(this.plugin,stats));
  if(stats.otherGroups.length||stats.invalidCount){
   const history=node('div',panel,'wb-goal-filters');
   if(stats.otherGroups.length)node('span',history,'wb-hint',this.t('goalOtherMetrics'));
   for(const group of stats.otherGroups)node('span',history,'wb-goal-amount',group.name+' '+quantity(group.sum,group.unit)+' · '+checkinCount(this.plugin,group.filledCount));
   if(stats.invalidCount)node('span',history,'wb-goal-amount is-invalid',this.t('goalInvalid')+' · '+checkinCount(this.plugin,stats.invalidCount));
  }
  const chart=node('section',panel,'wb-goal-trend');
  const head=node('div',chart,'wb-goal-chart-head');
  node('span',head,'wb-chart-title',this.t('goalTrend'));
  node('span',head,'',this.t('goalDrill'));
  const controls=node('div',head,'wb-goal-chart-controls');
  for(const [range,label] of [['week','goalWeek'],['month','goalMonth'],['last90','goalLast90'],['all','goalAll']] as const){
   const tab=button(controls,this.t(label),()=>{this.range=range;return this.host.render();},'wb-sub-pill'+(this.range===range?' is-active':''));
   tab.dataset.wbFocus='goal-range-'+range;
   tab.setAttribute('aria-pressed',String(this.range===range));
  }
  const shareBtn=button(controls,'',()=>{
   const planText=goal.plan?planProgress(evaluateGoalPlan(goal.checkins,goal.plan,{...planPeriodBounds(goal.plan.cadence,today),kind:goal.plan.cadence==='weekly'?'week':'month'},goal.metric,today),this.plugin.resolvedLocale(),true):'';
   openCustomShare(this.plugin,buildGoalShareCard({
    goal,range:this.range,today,stats,planText,locale:this.plugin.resolvedLocale(),
   }));
  },'wb-sub-pill wb-goal-share-btn');
  shareBtn.dataset.wbFocus='goal-share-card';
  icon(shareBtn,'image');
  node('span',shareBtn,'',this.t('shareBattleCard'));
  const heat=this.range==='last90';
  const plot=node('div',chart,heat?'wb-goal-heatmap':'wb-goal-bars is-'+this.range);
  const maxCount=stats.buckets.reduce((n,bucket)=>Math.max(n,bucket.count),2);
  for(const [i,bucket] of stats.buckets.entries()){
   const canBackdate=this.range!=='all'&&bucket.key<=today&&canCheckin(goal);
   const backdate=bucket.count===0&&canBackdate;
   const cell=button(plot,'',()=>{
    if(backdate){this.openBackdate(goal,today,undefined,{initialDate:bucket.key});return;}
    this.show('activity',bucket.key,'checkin');
   },heat?'wb-goal-heat-cell is-heat-'+bucket.level:'wb-goal-column');
   cell.dataset.wbFocus='goal-bucket-'+bucket.key;
   let label=bucket.key+' · '+checkinCount(this.plugin,bucket.count);
   if(stats.metric&&bucket.count)label+=' · '+metricSummary(this.plugin,{metric:stats.metric,sum:bucket.primaryValue,missingCount:bucket.missingCount});
   if(backdate)label+=' · '+this.t('goalBackdateTap');
   if(canBackdate)cell.addEventListener('contextmenu',event=>{
    event.preventDefault();
    this.dayMenu(cell,goal,today,bucket.key,bucket.count);
   });
   hint(cell,label);
   if(!heat){
    const track=node('span',cell,'wb-goal-track');
    if(bucket.count){
     const pct=bucket.count/maxCount*100;
     const fill=node('span',track,'wb-goal-fill');
     fill.setCssProps({'--wb-bar':pct+'%'});
     if(this.range!=='month')node('span',fill,'wb-goal-bar-count',String(bucket.count));
    }
    const show=this.range!=='month'||i%5===0&&i<stats.buckets.length-2||i===stats.buckets.length-1;
    node('span',cell,'wb-goal-label',show?bucket.label:'');
   }
  }
  if(heat){
   const dates=node('div',chart,'wb-goal-chart-head');
   node('span',dates,'',stats.buckets[0].key);node('span',dates,'',today);
  }
 }
 private timeline(panel:HTMLElement,goal:LongTermGoal){
  const filters=node('div',panel,'wb-goal-filters');
  for(const [key,label] of [['all','goalAll'],['checkin','goalSection'],['progress','goalProgress']] as const){
   const btn=button(filters,this.t(label),()=>{this.filter=key;this.relatedPath=undefined;return this.host.render();},'wb-sub-pill'+(this.filter===key?' is-active':''));
   btn.dataset.wbFocus='goal-filter-'+key;btn.setAttribute('aria-pressed',String(this.filter===key));
  }
  if(this.day){
   const clear=button(filters,this.day+' ×',()=>{this.day=undefined;this.filter='all';return this.host.render();},'wb-sub-pill is-active');
   clear.dataset.wbFocus='goal-clear-date';hint(clear,this.t('goalClear'));
  }
  const records=this.host.goalRecords();
  if(this.filter!=='checkin'&&(!records||records.failures))node('p',panel,'wb-hint',this.t('goalUnavailable'));
  const all=goalActivity(goal.path,goal.checkins,records?.items??[],this.plugin.data);
  const notes=goalRelatedNotes(all.flatMap(item=>item.kind==='progress'?[item.entry]:[]),goal.path,this.plugin.data)
   .filter(note=>this.plugin.app.vault.getFileByPath(note.path));
  const selected=notes.find(note=>note.path===this.relatedPath);
  if(notes.length){
   const chips=node('div',panel,'wb-goal-filters wb-goal-related');
   node('span',chips,'wb-hint',this.t('goalRelated'));
   for(const note of notes){
    const chip=button(chips,note.title+' · '+note.count,()=>{
     this.relatedPath=selected===note?undefined:note.path;
     this.filter='all';this.day=undefined;
     return this.host.render();
    },'wb-sub-pill'+(selected===note?' is-active':''));
    chip.setAttribute('aria-pressed',String(selected===note));hint(chip,note.path);
   }
  }
  const items=all.filter(item=>(this.filter==='all'||item.kind===this.filter)&&(!this.day||item.entry.date.startsWith(this.day))
   &&(!selected||item.kind==='progress'&&selected.records.includes(item.entry)));
  if(!items.length){node('p',panel,'wb-hint',this.t('goalEmpty'));return;}
  const list=node('ol',panel,'wb-goal-timeline');
  for(const item of items){
   const row=node('li',list,'wb-goal-event');
   const stamp=item.entry.date+(item.entry.time?' '+item.entry.time:'');
   node('time',row,'wb-goal-stamp',stamp);
   const signal=item.kind==='checkin'?'checkin':item.signal;
   const labelKey={checkin:'goalSection',issue:'goalIssue',lesson:'goalLesson',progress:'goalProgress'} as const;
   node('span',row,'wb-goal-kind',this.t(labelKey[signal])).dataset.signal=signal;
   if(item.kind==='progress'){
    const record=item.entry;
    const text=this.plugin.data.sanitize(record.text,record.path).text;
    const open=button(row,recordExcerpt(text.replace(/\r?\n/g,' '))||record.heading,()=>this.host.revealRecord(record),'wb-goal-excerpt');
    this.host.previewProgress(open,record,text);
    const diary=button(row,'',()=>this.plugin.openTarget({kind:'note',path:record.path,line:record.line}),'wb-icon-button');
    icon(diary,'file-pen-line');hint(diary,this.t('goalDiary'));
   }else{
    const entry=item.entry;
    const excerpt=node('span',row,'wb-goal-excerpt');
    if(entry.metric)node('span',excerpt,'wb-goal-amount',entry.metric.name+' '+quantity(entry.metric.value,entry.metric.unit));
    if(entry.metricInvalid)node('span',excerpt,'wb-goal-amount is-invalid',this.t('goalInvalid')+' '+this.plugin.data.sanitize(entry.metricRaw??'',goal.path).text);
    excerpt.appendText(this.plugin.data.sanitize(entry.note,goal.path).text);
    if(goal.status!=='active')continue;
    this.editor(row,goal,entry,false);
    const label=this.t('goalDelete');
    const remove=button(row,'',()=>new ProposalModal(this.plugin,{title:label,body:goal.title+' · '+stamp,confirm:label,danger:true,onConfirm:async()=>{await this.remove(goal,entry,row);}}).open(),'wb-icon-button');
    icon(remove,'trash-2');hint(remove,label);
   }
  }
 }
}
