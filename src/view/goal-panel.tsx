import type { RecordRefCard } from './hover-card';
import { createRef } from 'preact';
import { useState } from 'preact/hooks';
import { Icon } from './modal';
import { Menu, Platform, setTooltip } from 'obsidian';
import { calendarDate, calendarShiftParts } from '../capture-service';
import { wikiLinks } from '../markdown-tokens';
import type { MessageKey } from '../i18n';
import type HomePlugin from '../main';
import type { FlashTone } from './flash';
import { recordExcerpt, type RecordEntry, type RecordSnapshot } from '../record-service';
import { currentCheckin, goalActivity, goalMetricStats, goalRelatedNotes, parseGoalValue, summarizeCheckins, type GoalRange, type GoalCheckinInput, type GoalActivityFilter, type GoalCheckinEntry } from '../workbench/goal-checkins';
import { PIN_LIMIT, type LongTermGoal } from '../workbench/long-term-goals';
import { errorText, node, runAction, showMenuAt } from './dom';
import { checkinCount, metricSummary, quantity, weekSummary } from './goal-summary';
import { GoalHistory } from './goal-history';
import { mountRegion } from './region';
import { evaluateGoalPlan, lastWeekPending, planPeriodBounds, planProgress, recentReviews, type GoalReviewSnapshot } from '../workbench/goal-reviews';
import { GoalPlanModal } from './modals/goal-plan';
import { GoalReviewModal } from './modals/goal-review';
import { ProposalModal } from './modals/confirm';
import { canCheckin, GoalFormModal } from './modals/goal-checkin';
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
 previewProgress(record:RecordEntry,text:string):ReturnType<RecordRefCard['events']>;
 revealRecord(record:RecordEntry):void;
}

type GoalMenu=(anchor:HTMLButtonElement,goal:LongTermGoal)=>void;
function tip(label:string){
 return {'aria-label':label,ref:(el:HTMLElement|null)=>{if(el)setTooltip(el,label);}};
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
 reconcileTab(goal:LongTermGoal){if(!goal.checkinEnabled&&!goal.checkins.length&&this.tab==='stats')this.tab='tasks';}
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
  const saved=this.plugin.settings?.layout?.goalShortcutsCollapsed;
  const collapsed=this.collapsed??saved??(Platform.isPhone||!!parent.closest('.is-phone'));
  const bar=node('nav',parent,'wb-goal-shortcuts');
  bar.setAttribute('aria-label',this.t('goalShortcuts'));
  const rail=createRef<HTMLDivElement>();
  const step=(left:boolean)=>{
   const side=left?'left':'right';
   return <button type="button" class={'wb-goal-step is-'+side} {...tip(this.t(left?'goalScrollLeft':'goalScrollRight'))}
    onClick={()=>{if(rail.current)rail.current.scrollLeft+=rail.current.clientWidth*.65*(left?-1:1);}}>
    <Icon name={'chevron-'+side}/>
   </button>;
  };
  mountRegion(bar,signal,<>
   <button type="button" class="wb-icon-button" data-wb-focus="goal-collapse" aria-expanded={!collapsed}
    {...tip(this.t('goalShortcuts'))} onClick={()=>runAction(()=>{
     const next=!collapsed;
     this.collapsed=next;
     if(this.plugin.settings?.layout){
      if(next)this.plugin.settings.layout.goalShortcutsCollapsed=true;
      else delete this.plugin.settings.layout.goalShortcutsCollapsed;
      void this.plugin.savePrefs?.();
     }
     return this.host.render();
    })}>
    <Icon name={collapsed?'chevron-right':'chevron-down'}/>
   </button>
   {step(true)}
   <div class="wb-goal-quick-rail" ref={rail}>
    {collapsed?<span>{this.t('goalShortcuts')+' · '+pinned.length}</span>:pinned.map(goal=>{
     let summary=goal.done+'/'+goal.total;
     if(canCheckin(goal)){
      const stats=goalMetricStats(goal.checkins,'week',today,goal.metric);
      summary='· '+[this.t('goalShortDays').replace('{n}',String(stats.days)),metricSummary(this.plugin,stats)].filter(Boolean).join(' ');
     }
     return <div class="wb-goal-quick" key={goal.path}>
      {this.dot(goal,today)}
      <button type="button" class="wb-goal-direct" data-wb-goal-path={goal.path} {...tip(goal.title+' '+summary)} onClick={()=>select(goal.path)}>
       <span class="wb-goal-pill-title">{goal.title}</span><span class="wb-goal-quick-meta">{summary}</span>
      </button>
      {this.addButton(goal,false)}
     </div>;
    })}
   </div>
   {step(false)}
   <button type="button" class="wb-text-button" data-wb-focus="goal-overview" onClick={()=>select()}>{this.t('goalOverview')}</button>
  </>);
  if(rail.current)this.enhanceRail(bar,rail.current,signal);
 }
 private addButton(goal:LongTermGoal,overview:boolean){
  return <button type="button" class={overview?'wb-icon-button wb-goal-row-add':'wb-goal-quick-add'}
   data-wb-focus={'goal-add-task-'+encodeURIComponent(goal.path)} {...tip(this.t('goalAddTaskTo').replace('{title}',goal.title))}
   onClick={()=>this.host.addGoalTask(goal,overview)}><Icon name="plus"/></button>;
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
 overview(goals:LongTermGoal[],today:string,select:(goal:LongTermGoal)=>void,menu:GoalMenu){
  const dates=this.progressDates(today);
  return goals.map(goal=>{
   const stats=summarizeCheckins(goal.checkins,today);
   const week=stats.rhythm14.slice(-7);
   const last=[dates.get(goal.path),stats.lastDate,goal.closedOn,...goal.completedDates,...goal.taskDates]
    .reduce<string>((latest,date)=>date&&date<=today&&date>latest?date:latest,'');
   const days=(Date.parse(today)-Date.parse(last))/86400000;
   const ago=!last?this.t('goalNoActivity'):days===0?this.t('goalToday'):days===1?this.t('goalPrevious'):this.t('goalAgo').replace('{n}',String(days));
   const summary=goal.checkinEnabled?weekSummary(this.plugin,goalMetricStats(goal.checkins,'week',today,goal.metric)):this.t('goalTasks')+' '+goal.done+'/'+goal.total;
   const plan=this.plan(goal,today,true);
   return <li key={goal.path} class="wb-goal-row">
    <button type="button" class="wb-goal-pick" data-wb-goal-path={goal.path} onClick={()=>select(goal)}>
     <div class="wb-goal-pick-main">
      {goal.pinned&&<Icon name="pin"/>}<span class="wb-goal-title">{goal.title}</span>
      {goal.checkinEnabled&&<span class="wb-goal-mini" {...tip(week.map(day=>day.date+' · '+checkinCount(this.plugin,day.count)).join('\n'))}>
       {week.map(day=><span key={day.date} class={day.count?'is-checked':''}/>)}
      </span>}
      <span class="wb-goal-count">{ago}</span>
     </div>
     <div class="wb-goal-pick-meta">
      <span>{summary}</span>
      {plan&&<span class="wb-goal-plan-state">{(goal.plan?.cadence==='monthly'?this.t('goalMonth')+' ':'')+plan}</span>}
      {goal.status!=='active'&&<span>{this.t(goal.status==='invalid'?'goalBadStatus':goal.status==='completed'?'goalFinished':'goalAbandoned')}</span>}
     </div>
    </button>
    {this.dot(goal,today)}
    {goal.status==='active'&&<>
     {this.addButton(goal,true)}
     <button type="button" class="wb-icon-button" data-wb-focus={'goal-progress-'+encodeURIComponent(goal.path)} {...tip(this.t('nowProgress'))}
      onClick={()=>runAction(()=>this.host.goalProgress(goal))}><Icon name="notebook-pen"/></button>
    </>}
    {this.menuButton(menu,goal,true)}
   </li>;
  });
 }
 private menuButton(menu:GoalMenu,goal:LongTermGoal,inList=false){
  return <button type="button" class="wb-icon-button" data-wb-focus={inList?'goal-menu-'+encodeURIComponent(goal.path):'goal-menu'}
   aria-haspopup="menu" {...tip(inList?goal.title+'的目标操作':'目标操作')} onClick={e=>menu(e.currentTarget,goal)}><Icon name="ellipsis"/></button>;
 }
 private dot(goal:LongTermGoal,today:string){
  if(!canCheckin(goal))return null;
  const checked=goal.checkins.some(entry=>entry.date===today);
  const show=(el:HTMLButtonElement)=>this.openCheckinMenu(el,goal,today,el.parentElement!,true);
  return <button type="button" class={'wb-goal-dot'+(checked?' is-checked':'')} disabled={this.busy.has(goal.path)}
   data-wb-focus={'goal-dot-'+encodeURIComponent(goal.path)} {...tip(goal.title+' · '+this.t(checked?'goalCheckedHint':'goalCheck'))}
   onClick={e=>{const el=e.currentTarget;if(checked)show(el);else if(goal.metric)this.openBackdate(goal,today,el.parentElement!,{initialDate:today,quick:true});else runAction(()=>this.add(goal,el.parentElement!,undefined,true));}}
   onContextMenu={e=>{e.preventDefault();if(!this.busy.has(goal.path))show(e.currentTarget);}}/>;
 }
 actions(goal:LongTermGoal,today:string,readOnly:boolean,reopen:()=>void,menu:GoalMenu){
  const checked=goal.checkins.some(item=>item.date===today);
  const busy=this.busy.has(goal.path);
  const show=(el:HTMLButtonElement)=>this.openCheckinMenu(el,goal,today,el.parentElement!);
  return <>
   {goal.status==='active'&&<button type="button" class="wb-text-button" data-wb-focus="goal-progress"
    onClick={()=>runAction(()=>this.host.goalProgress(goal))}>{this.t('nowProgress')}</button>}
   {canCheckin(goal)&&<div class="wb-goal-check-actions">
    <button type="button" class={checked?'wb-review-pill is-accent':'wb-primary'} data-wb-focus="goal-checkin" disabled={busy}
     {...(checked?tip(this.t('goalCheckedHint')):{})}
     onClick={e=>{const el=e.currentTarget;if(checked)show(el);else if(goal.metric)this.openBackdate(goal,today,el.parentElement!,{initialDate:today});else runAction(()=>this.add(goal,el.parentElement!));}}>
     {this.t(checked?'goalChecked':'goalCheck')}
    </button>
    <button type="button" class="wb-icon-button" data-wb-focus="goal-checkin-more" aria-haspopup="menu"
     disabled={busy} {...tip(this.t('goalMore'))} onClick={e=>show(e.currentTarget)}><Icon name="chevron-down"/></button>
   </div>}
   {readOnly&&<>
    <span class="wb-goal-count">{goal.status==='invalid'?'状态无效':goal.status==='completed'?'已完成':'已废弃'}</span>
    {goal.status!=='invalid'&&<button type="button" class="wb-pill-trigger wb-goal-reopen" onClick={reopen}>
     <Icon name="rotate-ccw"/><span>重新开启</span>
    </button>}
   </>}
   <button type="button" class="wb-icon-button" {...tip('打开原笔记')} onClick={()=>runAction(()=>this.plugin.openTarget({kind:'note',path:goal.path}))}>
    <Icon name="file-text"/>
   </button>
   {this.menuButton(menu,goal)}
  </>;
 }
 private remove(goal:LongTermGoal,entry:GoalCheckinEntry,host:HTMLElement){
  return this.write(goal,async()=>{
   await this.plugin.goals.removeCheckin(goal,entry);
   this.receipt=undefined;this.edit=undefined;
  },host);
 }
 private editor(goal:LongTermGoal,entry:GoalCheckinEntry,inline:boolean){
  const metric=entry.metric??goal.metric;
  const edit=this.edit;
  if(!edit||edit.inline!==inline||edit.entry.path!==goal.path||edit.entry.line!==entry.line){
   const inlineLabel=metric?(entry.metric?'改数值 / 短注':'补数值 / 短注'):this.t('goalNote');
   return <button type="button" class={inline?'wb-text-button':'wb-icon-button'} data-wb-focus={inline?'goal-add-note':'goal-edit-'+entry.line}
    {...(!inline?tip(this.t(metric?'goalEditValue':'goalEdit')):{})} onClick={()=>runAction(()=>{
     this.edit={entry,text:entry.note,inline,amount:entry.metric?String(entry.metric.value):'',changed:false};
     this.host.focusAfterRender('goal-note-'+entry.line);
     return this.host.render();
    })}>{inline?inlineLabel:<Icon name="pencil"/>}</button>;
  }
  const form=createRef<HTMLDivElement>();
  const amount=createRef<HTMLInputElement>();
  const save=()=>this.write(goal,async()=>{
   const value=parseGoalValue(edit.amount);
   if(edit.changed&&edit.amount.trim()&&!value)throw Error(this.t('goalInvalidValue'));
   const patch=edit.changed?{metric:metric&&value?{...metric,value}:null}:{};
   const updated=await this.plugin.goals.updateCheckin(goal,edit.entry,{...patch,note:edit.text});
   this.receipt=this.receipt?.line===entry.line&&this.receipt.path===entry.path?updated:undefined;
   this.edit=undefined;
  },form.current!);
  const cancel=()=>{this.edit=undefined;return this.host.render();};
  return <div class="wb-goal-editor" ref={form} onKeyDown={e=>{
   if(e.isComposing||(e.target as HTMLElement).tagName!=='INPUT'||!['Enter','Escape'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   if(!this.busy.has(goal.path))runAction(e.key==='Enter'?save:cancel);
  }}>
   {metric&&<input class="wb-goal-value" type="text" inputMode="decimal" ref={amount} defaultValue={edit.amount}
    placeholder={metric.name+' · '+metric.unit} aria-label={metric.name+' · '+metric.unit} data-wb-focus={'goal-value-'+entry.line}
    onInput={e=>{edit.amount=e.currentTarget.value;edit.changed=true;}}/>}
   {entry.metricInvalid&&<button type="button" class="wb-text-button" onClick={()=>{
    if(amount.current)amount.current.value='';
    edit.amount='';edit.changed=true;
   }}>{this.t('goalClearValue')}</button>}
   <input type="text" defaultValue={edit.text} placeholder={this.t('goalNote')} aria-label={this.t('goalEdit')}
    data-wb-focus={'goal-note-'+entry.line} onInput={e=>{edit.text=e.currentTarget.value;}}/>
   <button type="button" class="wb-text-button" onClick={()=>runAction(save)}>{this.t('goalSave')}</button>
   <button type="button" class="wb-text-button" onClick={()=>runAction(cancel)}>{this.t('goalCancel')}</button>
  </div>;
 }
 private feedback(panel:HTMLElement,goal:LongTermGoal,today:string,signal:AbortSignal){
  const entry=this.receipt;
  if(!entry||entry.path!==goal.path||goal.status!=='active')return;
  const bar=node('div',panel,'wb-goal-feedback');
  bar.setAttribute('role','status');
  mountRegion(bar,signal,<>
   <span class="wb-goal-feedback-badge"><Icon name="check"/>
    <span>{entry.date===today?this.t('goalChecked'):entry.date+' '+this.t('goalAdded')}</span>
   </span>
   {this.editor(goal,entry,true)}
   <button type="button" class="wb-text-button" data-wb-focus="goal-write-progress" onClick={()=>runAction(()=>this.host.goalProgress(goal))}>{this.t('goalWrite')}</button>
   <button type="button" class="wb-text-button" data-wb-focus="goal-undo" onClick={()=>runAction(()=>this.remove(goal,entry,bar))}>{this.t('goalUndo')}</button>
   <button type="button" class="wb-icon-button" {...tip(this.t('goalDismiss'))} onClick={()=>{
    this.receipt=undefined;if(this.edit?.inline)this.edit=undefined;bar.remove();
   }}><Icon name="x"/></button>
  </>);
 }
 private dayMenu(anchor:HTMLElement,goal:LongTermGoal,today:string,date:string,count:number){
  const menu=new Menu();
  if(canCheckin(goal))menu.addItem(item=>item.setTitle(this.t('goalBackdateDay').replace('{date}',date)).setIcon('calendar-plus')
   .onClick(()=>this.openBackdate(goal,today,undefined,{initialDate:date})));
  if(count>0)menu.addItem(item=>item.setTitle(this.t('goalViewDay')).setIcon('list').onClick(()=>this.show('activity',date,'checkin')));
  showMenuAt(anchor,menu);
 }
 private rhythm(parent:HTMLElement,goal:LongTermGoal,today:string,signal:AbortSignal){
  const stats=summarizeCheckins(goal.checkins,today);
  const days=stats.daysSinceLast;
  const last=days===undefined?'':days===0?this.t('goalToday'):days===1?this.t('goalPrevious'):this.t('goalAgo').replace('{n}',String(days));
  const totals=this.t('goalStats').replace('{w}',String(stats.weekDays)).replace('{m}',String(stats.last30Days)).replace('{n}',String(stats.totalCount));
  mountRegion(parent,signal,<>
   <div class="wb-goal-rhythm">{stats.rhythm14.map(({date,count})=>{
    const backdate=count===0&&canCheckin(goal);
    const label=date+' · '+checkinCount(this.plugin,count)+(backdate?' · '+this.t('goalBackdateTap'):'');
    return <button type="button" key={date} class={'wb-goal-day is-heat-'+Math.min(count,4)} data-wb-focus={'goal-day-'+date}
     aria-pressed={date===this.day} {...tip(label)}
     onClick={()=>backdate?this.openBackdate(goal,today,undefined,{initialDate:date}):this.show('activity',this.day===date?undefined:date)}
     onContextMenu={event=>{if(canCheckin(goal)){event.preventDefault();this.dayMenu(event.currentTarget,goal,today,date,count);}}}/>;
   })}</div>
   <span class="wb-goal-stats">{totals+(last?' · '+this.t('goalLast')+last:'')}</span>
  </>);
 }
 render(panel:HTMLElement,goal:LongTermGoal,today:string,signal:AbortSignal){
  this.feedback(panel,goal,today,signal);
  const history=goal.checkinEnabled||goal.checkins.length>0;
  const progress=this.plan(goal,today);
  const active=goal.status==='active';
  const pending=active&&lastWeekPending(goal,today,this.host.goalRecords()?.items??[],this.plugin.data);
  const tabs=[['tasks','modeTasks'],['activity','goalActivity'],['stats','goalStatistics']] as const;
  mountRegion(node('div',panel,'wb-goal-summary'),signal,<>
   <div class="wb-goal-seg">
    {tabs.map(([key,label])=>key==='stats'&&!history?null:<button type="button" key={key}
     class={'wb-goal-seg-btn'+(this.tab===key?' is-active':'')} data-wb-focus={'goal-'+key}
     aria-pressed={this.tab===key} onClick={()=>this.show(key)}>{this.t(label)}</button>)}
   </div>
   {!!(progress||active)&&<div class="wb-goal-summary-end">
    {progress&&<span class="wb-goal-plan-state">{progress}</span>}
    {active&&<button type="button" class="wb-goal-review-btn" data-wb-focus="goal-review-write"
     onClick={()=>new GoalReviewModal(this.plugin,goal,{initialRange:pending?'last':'week'}).open()}>
     <Icon name="notebook-pen"/><span>{this.t('reviewWrite')}</span>
     {pending&&<span class="wb-goal-pending">{'· '+this.t('reviewLastPending')}</span>}
    </button>}
   </div>}
  </>);
  const reviews=recentReviews(goal.reviews);
  const latest=reviews.find(item=>item.nextAdjustment);
  if(active&&latest)this.commitment(panel,goal,latest,signal);
  if(this.tab==='stats')this.statistics(panel,goal,today,signal);
  else if(history)this.rhythm(node('div',panel,'wb-goal-rhythm-row'),goal,today,signal);
  if(this.activity)this.timeline(panel,goal,signal);
  if(!this.tasks)this.history(panel,goal,signal,reviews);
 }
 private commitment(panel:HTMLElement,goal:LongTermGoal,review:GoalReviewSnapshot,signal:AbortSignal){
  const key=goal.path+'\0'+review.heading;
  const decision=this.plugin.data.sanitize(review.nextAdjustment!,goal.path).text;
  const count=goal.reviews.filter(item=>item.heading===review.heading).length;
  const remembered=this.commitments.get(key);
  const initial=remembered?.decision===decision&&remembered.count===count?remembered.state:'short';
  const plugin=this.plugin;
  const remember=(state:typeof initial)=>this.commitments.set(key,{decision,count,state});
  function Commitment(){
   const [state,setState]=useState(initial);
   const closed=state==='closed',full=state==='full';
   const change=(next:typeof initial)=>{remember(next);setState(next);};
   return <>
    <button type="button" class="wb-text-button wb-goal-commitment-toggle" aria-expanded={!closed}
     {...tip(plugin.t(closed?'reviewExpand':'reviewCollapse'))} onClick={()=>change(closed?'short':'closed')}>
     <Icon name={closed?'chevron-right':'chevron-down'}/><span class="wb-label">{plugin.t('reviewCommitment')}</span>
    </button>
    {!closed&&<>
     <button type="button" class="wb-text-button wb-goal-commitment-text" aria-expanded={full}
      {...tip(plugin.t(full?'reviewCollapse':'reviewExpand'))} onClick={()=>change(full?'short':'full')}>
      {full?decision:decision.split('\n')[0]+(decision.includes('\n')?' …':'')}
     </button>
     <button type="button" class="wb-text-button" onClick={()=>runAction(()=>plugin.openTarget(plugin.goals.reviewTarget(review)))}>{plugin.t('reviewView')}</button>
    </>}
   </>;
  }
  remember(initial);
  mountRegion(node('div',panel,'wb-goal-commitment'),signal,<Commitment/>);
 }
 history(panel:HTMLElement,goal:LongTermGoal,signal:AbortSignal,reviews=recentReviews(goal.reviews)){
  if(!reviews.length)return;
  const list=node('details',panel,'wb-goal-history');
  list.open=!this.tasks||this.openHistory.has(goal.path);
  list.addEventListener('toggle',()=>{
   if(!list.isConnected||!this.tasks)return;
   if(list.open)this.openHistory.add(goal.path);else this.openHistory.delete(goal.path);
  });
  mountRegion(list,signal,<GoalHistory plugin={this.plugin} goal={goal} notify={text=>this.host.notify(text)} reviews={reviews} host={list}/>);
 }
 private statistics(panel:HTMLElement,goal:LongTermGoal,today:string,signal:AbortSignal){
  const {range}=this;
  const stats=goalMetricStats(goal.checkins,range,today,goal.metric);
  const card=(label:string,value:string)=><div class="wb-goal-card"><span>{label}</span><span class="wb-kpi-value">{value}</span></div>;
  mountRegion(node('div',panel,'wb-goal-cards'),signal,<>
   {card(this.t('goalDays'),String(stats.days))}
   {card(this.t('goalCount'),String(stats.count))}
   {stats.metric&&card(stats.metric.name+' · '+stats.metric.unit,metricSummary(this.plugin,stats))}
  </>);
  if(stats.otherGroups.length||stats.invalidCount)mountRegion(node('div',panel,'wb-goal-filters'),signal,<>
   {stats.otherGroups.length>0&&<span class="wb-hint">{this.t('goalOtherMetrics')}</span>}
   {stats.otherGroups.map(group=><span key={group.name+group.unit} class="wb-goal-amount">
    {group.name+' '+quantity(group.sum,group.unit)+' · '+checkinCount(this.plugin,group.filledCount)}
   </span>)}
   {stats.invalidCount>0&&<span class="wb-goal-amount is-invalid">{this.t('goalInvalid')+' · '+checkinCount(this.plugin,stats.invalidCount)}</span>}
  </>);
  const share=()=>{
   const planText=goal.plan?planProgress(evaluateGoalPlan(goal.checkins,goal.plan,{...planPeriodBounds(goal.plan.cadence,today),kind:goal.plan.cadence==='weekly'?'week':'month'},goal.metric,today),this.plugin.resolvedLocale(),true):'';
   openCustomShare(this.plugin,buildGoalShareCard({goal,range,today,stats,planText,locale:this.plugin.resolvedLocale()}));
  };
  const heat=range==='last90';
  const maxCount=stats.buckets.reduce((n,bucket)=>Math.max(n,bucket.count),2);
  const ranges=[['week','goalWeek'],['month','goalMonth'],['last90','goalLast90'],['all','goalAll']] as const;
  mountRegion(node('section',panel,'wb-goal-trend'),signal,<>
   <div class="wb-goal-chart-head">
    <span class="wb-chart-title">{this.t('goalTrend')}</span><span>{this.t('goalDrill')}</span>
    <div class="wb-goal-chart-controls">
     {ranges.map(([key,label])=><button type="button" key={key} class={'wb-sub-pill'+(range===key?' is-active':'')}
      data-wb-focus={'goal-range-'+key} aria-pressed={range===key} onClick={()=>runAction(()=>{this.range=key;return this.host.render();})}>{this.t(label)}</button>)}
     <button type="button" class="wb-sub-pill wb-goal-share-btn" data-wb-focus="goal-share-card" onClick={()=>runAction(share)}>
      <Icon name="image"/><span>{this.t('shareBattleCard')}</span>
     </button>
    </div>
   </div>
   <div class={heat?'wb-goal-heatmap':'wb-goal-bars is-'+range}>
    {stats.buckets.map((bucket,i)=>{
     const canBackdate=range!=='all'&&bucket.key<=today&&canCheckin(goal);
     const backdate=bucket.count===0&&canBackdate;
     let label=bucket.key+' · '+checkinCount(this.plugin,bucket.count);
     if(stats.metric&&bucket.count)label+=' · '+metricSummary(this.plugin,{metric:stats.metric,sum:bucket.primaryValue,missingCount:bucket.missingCount});
     if(backdate)label+=' · '+this.t('goalBackdateTap');
     const show=range!=='month'||i%5===0&&i<stats.buckets.length-2||i===stats.buckets.length-1;
     return <button type="button" key={bucket.key} class={heat?'wb-goal-heat-cell is-heat-'+bucket.level:'wb-goal-column'}
      data-wb-focus={'goal-bucket-'+bucket.key} {...tip(label)}
      onClick={()=>backdate?this.openBackdate(goal,today,undefined,{initialDate:bucket.key}):this.show('activity',bucket.key,'checkin')}
      onContextMenu={e=>{if(canBackdate){e.preventDefault();this.dayMenu(e.currentTarget,goal,today,bucket.key,bucket.count);}}}>
      {!heat&&<>
       <span class="wb-goal-track">
        {bucket.count>0&&<span class="wb-goal-fill" style={{'--wb-bar':bucket.count/maxCount*100+'%'}}>
         {range!=='month'&&<span class="wb-goal-bar-count">{bucket.count}</span>}
        </span>}
       </span>
       <span class="wb-goal-label">{show?bucket.label:''}</span>
      </>}
     </button>;
    })}
   </div>
   {heat&&<div class="wb-goal-chart-head"><span>{stats.buckets[0].key}</span><span>{today}</span></div>}
  </>);
 }
 private timeline(panel:HTMLElement,goal:LongTermGoal,signal:AbortSignal){
  const filters=[['all','goalAll'],['checkin','goalSection'],['progress','goalProgress']] as const;
  mountRegion(node('div',panel,'wb-goal-filters'),signal,<>
   {filters.map(([key,label])=><button type="button" key={key} class={'wb-sub-pill'+(this.filter===key?' is-active':'')}
    data-wb-focus={'goal-filter-'+key} aria-pressed={this.filter===key}
    onClick={()=>runAction(()=>{this.filter=key;this.relatedPath=undefined;return this.host.render();})}>{this.t(label)}</button>)}
   {this.day&&<button type="button" class="wb-sub-pill is-active" data-wb-focus="goal-clear-date" {...tip(this.t('goalClear'))}
    onClick={()=>runAction(()=>{this.day=undefined;this.filter='all';return this.host.render();})}>{this.day+' ×'}</button>}
  </>);
  const records=this.host.goalRecords();
  if(this.filter!=='checkin'&&(!records||records.failures))node('p',panel,'wb-hint',this.t('goalUnavailable'));
  const all=goalActivity(goal.path,goal.checkins,records?.items??[],this.plugin.data);
  const notes=goalRelatedNotes(all.flatMap(item=>item.kind==='progress'?[item.entry]:[]),goal.path,this.plugin.data)
   .filter(note=>this.plugin.app.vault.getFileByPath(note.path));
  const selected=notes.find(note=>note.path===this.relatedPath);
  if(notes.length)mountRegion(node('div',panel,'wb-goal-filters wb-goal-related'),signal,<>
   <span class="wb-hint">{this.t('goalRelated')}</span>
   {notes.map(note=><button type="button" key={note.path} class={'wb-sub-pill'+(selected===note?' is-active':'')}
    aria-pressed={selected===note} {...tip(note.path)} onClick={()=>runAction(()=>{
     this.relatedPath=selected===note?undefined:note.path;
     this.filter='all';this.day=undefined;
     return this.host.render();
    })}>{note.title+' · '+note.count}</button>)}
  </>);
  const items=all.filter(item=>(this.filter==='all'||item.kind===this.filter)&&(!this.day||item.entry.date.startsWith(this.day))
   &&(!selected||item.kind==='progress'&&selected.records.includes(item.entry)));
  if(!items.length){node('p',panel,'wb-hint',this.t('goalEmpty'));return;}
  const labels={checkin:'goalSection',issue:'goalIssue',lesson:'goalLesson',progress:'goalProgress'} as const;
  mountRegion(node('ol',panel,'wb-goal-timeline'),signal,items.map(item=>{
   const stamp=item.entry.date+(item.entry.time?' '+item.entry.time:'');
   const kind=item.kind==='checkin'?'checkin':item.signal;
   return <li class="wb-goal-event" key={item.entry.path+'#'+item.entry.line}>
    <time class="wb-goal-stamp">{stamp}</time>
    <span class="wb-goal-kind" data-signal={kind}>{this.t(labels[kind])}</span>
    {item.kind==='progress'?this.progressItem(item.entry):this.checkinItem(goal,item.entry,stamp)}
   </li>;
  }));
 }
 private progressItem(record:RecordEntry){
  const text=this.plugin.data.sanitize(record.text,record.path).text;
  return <>
   <button type="button" class="wb-goal-excerpt" {...this.host.previewProgress(record,text)}
    onClick={()=>this.host.revealRecord(record)}>{recordExcerpt(text.replace(/\r?\n/g,' '))||record.heading}</button>
   <button type="button" class="wb-icon-button" {...tip(this.t('goalDiary'))}
    onClick={()=>runAction(()=>this.plugin.openTarget({kind:'note',path:record.path,line:record.line}))}><Icon name="file-pen-line"/></button>
  </>;
 }
 private checkinItem(goal:LongTermGoal,entry:GoalCheckinEntry,stamp:string){
  const label=this.t('goalDelete');
  return <>
   <span class="wb-goal-excerpt">
    {entry.metric&&<span class="wb-goal-amount">{entry.metric.name+' '+quantity(entry.metric.value,entry.metric.unit)}</span>}
    {entry.metricInvalid&&<span class="wb-goal-amount is-invalid">{this.t('goalInvalid')+' '+this.plugin.data.sanitize(entry.metricRaw??'',goal.path).text}</span>}
    {this.plugin.data.sanitize(entry.note,goal.path).text}
   </span>
   {goal.status==='active'&&<>
    {this.editor(goal,entry,false)}
    <button type="button" class="wb-icon-button" {...tip(label)} onClick={event=>{
     const row=event.currentTarget.parentElement!;
     new ProposalModal(this.plugin,{title:label,body:goal.title+' · '+stamp,confirm:label,danger:true,onConfirm:async()=>{await this.remove(goal,entry,row);}}).open();
    }}><Icon name="trash-2"/></button>
   </>}
  </>;
 }
}
