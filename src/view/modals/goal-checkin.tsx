import { FuzzySuggestModal, Notice } from 'obsidian';
import { calendarDay } from '../../calendar';
import type HomePlugin from '../../main';
import { countRecordDates, shiftDate } from '../../record-calendar';
import { CheckinDate, selectedDate, type DateSelection } from './goal-checkin-date';
import { currentCheckin, parseGoalValue, validMetric, type GoalCheckinInput, type GoalMetric } from '../../workbench/goal-checkins';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { createRef, type ComponentChildren } from 'preact';
import { Icon, WorkbenchModal } from '../modal';
import { checkinCount } from '../goal-summary';
import { errorText, node } from '../dom';

export function canCheckin(goal:LongTermGoal){
 return goal.status==='active'&&goal.checkinEnabled;
}

class QuickCheckinModal extends FuzzySuggestModal<LongTermGoal>{
 constructor(private readonly plugin:HomePlugin,private readonly goals:LongTermGoal[]){
  super(plugin.app);
  this.setPlaceholder(plugin.t('goalPick'));
 }
 getItems(){return this.goals;}
 getItemText(goal:LongTermGoal){return goal.title+' · '+goal.path;}
 onChooseItem(goal:LongTermGoal){
  void this.plugin.goals.addCheckin(goal,currentCheckin(this.plugin.capture.environment.now())).then(()=>{
   new Notice(goal.title+' · '+this.plugin.t('goalChecked'));
   this.plugin.refresh(goal.path);
  }).catch(error=>new Notice(errorText(error)));
 }
}

export async function quickCheckin(plugin:HomePlugin){
 try{
  const goals=(await plugin.goals.list()).filter(canCheckin);
  if(!goals.length){new Notice(plugin.t('goalNone'));return;}
  new QuickCheckinModal(plugin,goals).open();
 }catch(error){new Notice(errorText(error));}
}

export function goalValueInput(host:HTMLElement,metric:GoalMetric,value=''){
 const input=node('input',host,'wb-goal-value');
 input.type='text';input.inputMode='decimal';input.value=value;
 input.placeholder=metric.name+' · '+metric.unit;
 input.setAttribute('aria-label',input.placeholder);
 return input;
}

type Save<T>=(value:T)=>Promise<boolean|void>;
interface GoalFields {
 inputs:ComponentChildren;
 summary?:ComponentChildren;
 confirm:string;
}

export class GoalFormModal extends WorkbenchModal {
 constructor(private readonly plugin:HomePlugin){super(plugin.app);}

 private form(title:ComponentChildren,fields:()=>GoalFields,save:()=>Promise<boolean|void>){
  this.present(title,()=>{
   const {inputs,summary,confirm}=fields();
   return <form onInput={()=>{if(this.error){this.error='';this.update();}}} onSubmit={event=>{
    event.preventDefault();
    this.submit(async()=>{
     if(await save()===false)throw Error('目标正在保存中，请稍候重试');
    });
   }}>
    {inputs}
    <p class="wb-form-status" role="status">{this.error}</p>
    <div class="wb-modal-actions">
     {summary}
     <button type="button" disabled={this.busy} onClick={()=>this.close()}>{this.plugin.t('goalCancel')}</button>
     <button type="submit" disabled={this.busy} class="wb-primary">{confirm}</button>
    </div>
   </form>;
  });
  this.open();
 }

 replace(goal:LongTermGoal,pinned:LongTermGoal[],save:Save<LongTermGoal>){
  const t=this.plugin.t.bind(this.plugin);
  const field=createRef<HTMLSelectElement>();
  this.form(t('goalReplace'),()=>({
   confirm:t('goalReplaceConfirm'),
   inputs:<label class="wb-field">{t('goalReplaceHint').replace('{goal}',goal.title)}
    <select required ref={field}><option value="">—</option>
     {pinned.map(item=><option key={item.path} value={item.path}>{item.title}</option>)}
    </select>
   </label>
  }),()=>save(pinned.find(item=>item.path===field.current!.value)!));
 }

 metric(goal:LongTermGoal,save:Save<GoalMetric|null>){
  const t=this.plugin.t.bind(this.plugin);
  const name=createRef<HTMLInputElement>(),unit=createRef<HTMLInputElement>();
  let clear=false;
  this.form(t('goalMetricSetup'),()=>({
   confirm:t('goalSave'),
   inputs:<>
    <label class="wb-field">{t('goalMetricName')}<input ref={name} defaultValue={goal.metric?.name??''} placeholder={t('goalDuration')}/></label>
    <label class="wb-field">{t('goalUnit')}<input ref={unit} defaultValue={goal.metric?.unit??''} placeholder={t('goalMinutes')}/></label>
    {goal.checkins.some(entry=>entry.metric)&&<p class="wb-hint">{t('goalMetricHint')}</p>}
    {goal.metric&&<button type="button" class="wb-text-button" onClick={event=>{
     clear=true;
     try{event.currentTarget.form!.requestSubmit();}finally{clear=false;}
    }}>{t('goalMetricClear')}</button>}
   </>
  }),async()=>{
   const metric={name:name.current!.value.trim(),unit:unit.current!.value.trim()};
   if(!clear&&!validMetric(metric))throw Error(t('goalInvalidMetric'));
   return save(clear?null:metric);
  });
 }

 checkin(goal:LongTermGoal,today:string,save:Save<GoalCheckinInput>,options?:{requireMetric?:boolean;initialDate?:string}){
  const t=this.plugin.t.bind(this.plugin);
  const metric=goal.metric;
  const required=!!(options?.requireMetric&&metric);
  const initial=options?.initialDate??(required?today:shiftDate(today,-1));
  const open=!options?.initialDate&&!required;
  let selection:DateSelection={value:initial,month:initial.slice(0,7),open};
  const counts=countRecordDates(goal.checkins);
  const locale=this.plugin.resolvedLocale();
  const weekday=new Intl.DateTimeFormat(locale,{weekday:'short',timeZone:'UTC'});
  const amount=createRef<HTMLInputElement>(),note=createRef<HTMLInputElement>();
  this.modalEl.classList.add('wb-checkin-modal');
  this.titleEl.classList.add('wb-modal-title');
  const title=<><Icon name="calendar-check"/>{t(required?'goalCheck':'goalBackdateTitle')}<span class="wb-checkin-goal">{goal.title}</span></>;
  this.form(title,()=>{
   const date=selectedDate(selection.value,today);
   const count=counts.get(date);
   const detail=count?(locale==='zh'?t('goalAdded')+' ':'')+checkinCount(this.plugin,count):t('goalNotLogged');
   return {
    confirm:t(count?'goalAgain':date&&date<today?'goalBackdateConfirm':'goalCheck'),
    summary:<span class="wb-checkin-summary" role="status">{date?weekday.format(Date.parse(date))+' · '+detail:''}</span>,
    inputs:<>
     <CheckinDate plugin={this.plugin} today={today} selection={selection} counts={counts}
      change={next=>{if(next.value!==selection.value)this.error='';selection=next;this.update();}}/>
     <div class="wb-checkin-fields">
      {metric&&<label class="wb-field">{metric.name+' · '+metric.unit+(required?'':' ('+t('goalOptional')+')')}
       <input ref={amount} type="text" class="wb-goal-value" inputMode="decimal" aria-label={metric.name+' · '+metric.unit} placeholder={metric.unit}/>
      </label>}
      <label class="wb-field">{t('goalComment')}<input ref={note} type="text" class="wb-checkin-note" placeholder={t('goalNotePlaceholder')}/></label>
     </div>
    </>
   };
  },async()=>{
   const date=selectedDate(selection.value,today);
   if(!calendarDay(date)||date>today)throw Error(t('goalInvalidDate'));
   const raw=amount.current?.value.trim()??'';
   const value=parseGoalValue(raw);
   if((raw||required)&&!value){amount.current?.focus();throw Error(t('goalInvalidValue'));}
   const now=currentCheckin(this.plugin.capture.environment.now());
   return save({...(date===now.date?now:{date}),note:note.current!.value,metric:metric&&value?{...metric,value}:undefined});
  });
  if(!open)(amount.current??note.current)?.focus();
 }
}
