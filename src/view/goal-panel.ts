import { Menu, setTooltip } from 'obsidian';
import { calendarDate, calendarShiftParts } from '../capture-service';
import type { MessageKey } from '../i18n';
import type HomePlugin from '../main';
import type { FlashTone } from './flash';
import { recordExcerpt, type RecordEntry, type RecordSnapshot } from '../record-service';
import { currentCheckin, goalActivity, summarizeCheckins, type GoalActivityFilter, type GoalCheckinEntry } from '../workbench/goal-checkins';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { button, errorText, icon, node, showMenuAt } from './dom';
import { ProposalModal } from './modals/confirm';
import { canCheckin, CheckinDateModal } from './modals/goal-checkin';

export interface GoalPanelHost {
 render():Promise<void>;
 notify(text:string,tone?:FlashTone):void;
 focusAfterRender(key:string):void;
 goalProgress(goal:LongTermGoal):Promise<void>;
 goalRecords():RecordSnapshot|undefined;
 previewProgress(el:HTMLElement,record:RecordEntry,text:string):void;
 revealRecord(record:RecordEntry):void;
}

export function checkinCount(plugin:HomePlugin,count:number){
 return plugin.t(count===1?'goalOnce':'goalTimes').replace('{n}',String(count));
}

function hint(el:HTMLElement,label:string){
 el.setAttribute('aria-label',label);
 setTooltip(el,label);
}

export class GoalPanel {
 private filter:GoalActivityFilter='all';
 private day?:string;
 private receipt?:GoalCheckinEntry;
 private edit?:{entry:GoalCheckinEntry;text:string;inline:boolean};
 private busy=new Set<string>();
 activity=false;
 constructor(private readonly plugin:HomePlugin,private readonly host:GoalPanelHost,private readonly switchView:(apply:()=>void)=>void){}
 private t(key:MessageKey){return this.plugin.t(key);}
 reset(){
  this.filter='all';this.day=undefined;this.activity=false;
  this.receipt=undefined;this.edit=undefined;
 }
 private show(activity:boolean,day?:string){
  this.switchView(()=>{
   this.activity=activity;this.day=day;this.filter='all';
  });
 }
 private async write(goal:LongTermGoal,apply:()=>Promise<void>,controls?:HTMLElement){
  if(this.busy.has(goal.path))return;
  this.busy.add(goal.path);
  const buttons=Array.from(controls?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);
  for(const btn of buttons)btn.disabled=true;
  try{await apply();}
  finally{
   this.busy.delete(goal.path);
   for(const btn of buttons)btn.disabled=false;
  }
  await this.host.render();
 }
 private add(goal:LongTermGoal,controls?:HTMLElement,date?:string,quick=false){
  return this.write(goal,async()=>{
   const entry=await this.plugin.goals.addCheckin(goal,date?{date}:currentCheckin(this.plugin.capture.environment.now()));
   if(quick)this.host.notify(goal.title+' · '+this.t('goalChecked'));
   this.receipt=entry;this.edit=undefined;
   if(this.activity){this.day=undefined;this.filter='all';}
  },controls);
 }
 quickMenu(menu:Menu,goals:LongTermGoal[]){
  const enabled=goals.filter(canCheckin);
  if(enabled.length)menu.addSeparator();
  for(const goal of enabled)menu.addItem(item=>item.setTitle(this.t('goalQuickFor')+goal.title).setIcon('circle-check')
   .setDisabled(this.busy.has(goal.path)).onClick(()=>void this.add(goal,undefined,undefined,true).catch(error=>this.host.notify(errorText(error),'error'))));
 }
 toggleMenu(menu:Menu,goal:LongTermGoal){
  menu.addItem(item=>item.setTitle(this.t(goal.checkinEnabled?'goalDisable':'goalEnable')).setIcon('calendar-check')
   .setDisabled(this.busy.has(goal.path)).onClick(()=>void this.write(goal,async()=>{
    await this.plugin.goals.setCheckinEnabled(goal,!goal.checkinEnabled);
    if(this.receipt?.path===goal.path)this.receipt=undefined;
   }).catch(error=>this.host.notify(errorText(error),'error'))));
 }
 dot(row:HTMLElement,goal:LongTermGoal,today:string){
  if(!canCheckin(goal))return;
  const checked=goal.checkins.some(entry=>entry.date===today);
  const dot=button(row,'',()=>this.add(goal,row,undefined,true),'wb-goal-dot'+(checked?' is-checked':''));
  dot.dataset.wbFocus='goal-dot-'+encodeURIComponent(goal.path);
  dot.disabled=checked||this.busy.has(goal.path);
  hint(dot,goal.title+' · '+this.t(checked?'goalChecked':'goalCheck'));
 }
 actions(parent:HTMLElement,goal:LongTermGoal,today:string){
  if(goal.status!=='active')return;
  button(parent,this.t('nowProgress'),()=>this.host.goalProgress(goal),'wb-text-button').dataset.wbFocus='goal-progress';
  if(!canCheckin(goal))return;
  const group=node('div',parent,'wb-goal-check-actions');
  const checked=goal.checkins.some(item=>item.date===today);
  const main=button(group,this.t(checked?'goalChecked':'goalCheck'),()=>this.add(goal,group),checked?'wb-review-pill is-accent':'wb-primary');
  main.dataset.wbFocus='goal-checkin';main.disabled=checked||this.busy.has(goal.path);
  const more=button(group,'',()=>{
   const menu=new Menu();
   const run=(date?:string)=>void this.add(goal,group,date).catch(error=>this.host.notify(errorText(error),'error'));
   menu.addItem(item=>item.setTitle(this.t('goalAgain')).onClick(()=>run()));
   menu.addItem(item=>item.setTitle(this.t('goalYesterday')).onClick(()=>run(calendarDate(calendarShiftParts(this.plugin.capture.environment.now(),-1)))));
   menu.addItem(item=>item.setTitle(this.t('goalBackdate')).onClick(()=>new CheckinDateModal(this.plugin,today,date=>this.add(goal,group,date)).open()));
   showMenuAt(more,menu);
  },'wb-icon-button');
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
  const edit=this.edit;
  if(!edit||edit.inline!==inline||edit.entry.path!==goal.path||edit.entry.line!==entry.line){
   const start=button(host,inline?this.t('goalNote'):'',()=>{
    this.edit={entry,text:entry.note,inline};
    this.host.focusAfterRender('goal-note-'+entry.line);
    return this.host.render();
   },inline?'wb-text-button':'wb-icon-button');
   if(!inline){icon(start,'pencil');hint(start,this.t('goalEdit'));}
   start.dataset.wbFocus=inline?'goal-add-note':'goal-edit-'+entry.line;
   return;
  }
  const form=node('div',host,'wb-goal-editor');
  const input=node('input',form);
  input.type='text';input.value=edit.text;input.placeholder=this.t('goalNote');
  input.setAttribute('aria-label',this.t('goalEdit'));input.dataset.wbFocus='goal-note-'+entry.line;
  input.addEventListener('input',()=>{edit.text=input.value;});
  const save=button(form,this.t('goalSave'),()=>this.write(goal,async()=>{
   const updated=await this.plugin.goals.updateCheckin(goal,edit.entry,{note:input.value});
   this.receipt=this.receipt?.line===entry.line&&this.receipt.path===entry.path?updated:undefined;
   this.edit=undefined;
  },form),'wb-text-button');
  const cancel=button(form,this.t('goalCancel'),()=>{this.edit=undefined;return this.host.render();},'wb-text-button');
  input.addEventListener('keydown',event=>{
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
  node('span',bar,'',entry.date===today?this.t('goalChecked'):entry.date+' '+this.t('goalAdded'));
  this.editor(bar,goal,entry,true);
  button(bar,this.t('goalWrite'),()=>this.host.goalProgress(goal),'wb-text-button').dataset.wbFocus='goal-write-progress';
  button(bar,this.t('goalUndo'),()=>this.remove(goal,entry,bar),'wb-text-button').dataset.wbFocus='goal-undo';
  const close=button(bar,'',()=>{this.receipt=undefined;if(this.edit?.inline)this.edit=undefined;bar.remove();},'wb-icon-button');
  icon(close,'x');hint(close,this.t('goalDismiss'));
 }
 private rhythm(parent:HTMLElement,goal:LongTermGoal,today:string){
  const stats=summarizeCheckins(goal.checkins,today);
  const strip=node('div',parent,'wb-goal-rhythm');
  for(const {date,count} of stats.rhythm14){
   const cell=button(strip,'',()=>this.show(true,this.day===date?undefined:date),'wb-goal-day is-heat-'+Math.min(count,4));
   cell.dataset.wbFocus='goal-day-'+date;
   cell.setAttribute('aria-pressed',String(date===this.day));
   hint(cell,date+' · '+checkinCount(this.plugin,count));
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
  for(const activity of [false,true]){
   const selected=this.activity===activity;
   const tab=button(tabs,this.t(activity?'goalActivity':'modeTasks'),()=>this.show(activity),'wb-goal-seg-btn'+(selected?' is-active':''));
   tab.dataset.wbFocus=activity?'goal-activity':'goal-tasks';
   tab.setAttribute('aria-pressed',String(selected));
  }
  if(goal.checkinEnabled||goal.checkins.length)this.rhythm(row,goal,today);
  if(this.activity)this.timeline(panel,goal);
 }
 private timeline(panel:HTMLElement,goal:LongTermGoal){
  const filters=node('div',panel,'wb-goal-filters');
  for(const [key,label] of [['all','goalAll'],['checkin','goalSection'],['progress','goalProgress']] as const){
   const btn=button(filters,this.t(label),()=>{this.filter=key;return this.host.render();},'wb-sub-pill'+(this.filter===key?' is-active':''));
   btn.dataset.wbFocus='goal-filter-'+key;btn.setAttribute('aria-pressed',String(this.filter===key));
  }
  if(this.day){
   const clear=button(filters,this.day+' ×',()=>{this.day=undefined;return this.host.render();},'wb-text-button');
   hint(clear,this.t('goalClear'));
  }
  const records=this.host.goalRecords();
  if(this.filter!=='checkin'&&(!records||records.failures))node('p',panel,'wb-hint',this.t('goalUnavailable'));
  const items=goalActivity(goal.path,goal.checkins,records?.items??[],this.plugin.data,this.filter).filter(item=>!this.day||item.entry.date===this.day);
  if(!items.length){node('p',panel,'wb-hint',this.t('goalEmpty'));return;}
  const list=node('ol',panel,'wb-goal-timeline');
  for(const item of items){
   const row=node('li',list,'wb-goal-event');
   const stamp=item.entry.date+(item.entry.time?' '+item.entry.time:'');
   node('time',row,'wb-goal-stamp',stamp);
   node('span',row,'wb-goal-kind',this.t(item.kind==='checkin'?'goalSection':'goalProgress'));
   if(item.kind==='progress'){
    const record=item.entry;
    const text=this.plugin.data.sanitize(record.text,record.path).text;
    const open=button(row,recordExcerpt(text)||record.heading,()=>this.host.revealRecord(record),'wb-goal-excerpt');
    this.host.previewProgress(open,record,text);
    const diary=button(row,'',()=>this.plugin.openTarget({kind:'note',path:record.path,line:record.line}),'wb-icon-button');
    icon(diary,'file-pen-line');hint(diary,this.t('goalDiary'));
   }else{
    const entry=item.entry;
    node('span',row,'wb-goal-excerpt',this.plugin.data.sanitize([entry.metricRaw,entry.note].filter(Boolean).join(' '),goal.path).text);
    if(goal.status!=='active')continue;
    this.editor(row,goal,entry,false);
    const label=this.t('goalDelete');
    const remove=button(row,'',()=>new ProposalModal(this.plugin,{title:label,body:goal.title+' · '+stamp,confirm:label,danger:true,onConfirm:()=>this.remove(goal,entry,row)}).open(),'wb-icon-button');
    icon(remove,'trash-2');hint(remove,label);
   }
  }
 }
}
