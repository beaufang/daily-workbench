import { FuzzySuggestModal, Modal, Notice } from 'obsidian';
import { calendarDay } from '../../calendar';
import type HomePlugin from '../../main';
import { shiftDate } from '../../record-calendar';
import { checkinDatePicker } from './goal-checkin-date';
import { currentCheckin, parseGoalValue, validMetric, type GoalCheckinInput, type GoalMetric } from '../../workbench/goal-checkins';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { button, errorText, icon, node } from '../dom';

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

export class GoalFormModal extends Modal {
 private busy=false;
 constructor(private readonly plugin:HomePlugin){super(plugin.app);}
 close(){if(!this.busy)super.close();}
 private form(title:string,confirm:string,fields:(form:HTMLFormElement,actions:HTMLElement,submit:HTMLButtonElement)=>()=>Promise<boolean|void>){
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.textContent=title;
  this.contentEl.classList.add('wb-modal');
  const form=node('form',this.contentEl);
  const status=node('p',form,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  const cancel=button(actions,this.plugin.t('goalCancel'),()=>this.close());
  const submit=node('button',actions,'wb-primary',confirm);submit.type='submit';
  const save=fields(form,actions,submit);
  form.append(status,actions);
  form.addEventListener('input',()=>{status.textContent='';});
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(this.busy||submit.disabled)return;
   this.busy=true;submit.disabled=true;cancel.disabled=true;status.textContent='';
   void save().then(ok=>{
    this.busy=false;
    if(ok===false){
     status.textContent='目标正在保存中，请稍候重试';
     submit.disabled=false;cancel.disabled=false;
     return;
    }
    super.close();
   }).catch(error=>{
    this.busy=false;
    status.textContent=errorText(error);submit.disabled=false;cancel.disabled=false;
   });
  });
  this.open();
 }
 replace(goal:LongTermGoal,pinned:LongTermGoal[],save:(previous:LongTermGoal)=>Promise<boolean|void>){
  const t=this.plugin.t.bind(this.plugin);
  this.form(t('goalReplace'),t('goalReplaceConfirm'),form=>{
   const select=node('select',node('label',form,'wb-field',t('goalReplaceHint').replace('{goal}',goal.title)));
   select.required=true;
   node('option',select,'','—').value='';
   for(const item of pinned)node('option',select,'',item.title).value=item.path;
   return async()=>save(pinned.find(item=>item.path===select.value)!);
  });
 }
 metric(goal:LongTermGoal,save:(metric:GoalMetric|null)=>Promise<boolean|void>){
  const t=this.plugin.t.bind(this.plugin);
  this.form(t('goalMetricSetup'),t('goalSave'),form=>{
   const name=node('input',node('label',form,'wb-field',t('goalMetricName')));
   const unit=node('input',node('label',form,'wb-field',t('goalUnit')));
   name.value=goal.metric?.name??'';unit.value=goal.metric?.unit??'';
   name.placeholder=t('goalDuration');unit.placeholder=t('goalMinutes');
   if(goal.checkins.some(entry=>entry.metric))node('p',form,'wb-hint',t('goalMetricHint'));
   let clear=false;
   if(goal.metric)button(form,t('goalMetricClear'),()=>{
    clear=true;form.requestSubmit();clear=false;
   },'wb-text-button');
   return async()=>{
    const metric={name:name.value.trim(),unit:unit.value.trim()};
    if(!clear&&!validMetric(metric))throw Error(t('goalInvalidMetric'));
    return save(clear?null:metric);
   };
  });
 }
 checkin(goal:LongTermGoal,today:string,save:(entry:GoalCheckinInput)=>Promise<boolean|void>,options?:{requireMetric?:boolean;initialDate?:string}){
  const t=this.plugin.t.bind(this.plugin);
  const metric=goal.metric;
  const requireMetric=!!(options?.requireMetric&&metric);
  const initial=options?.initialDate??(requireMetric?today:shiftDate(today,-1));
  const expanded=!options?.initialDate&&!requireMetric;
  this.modalEl.classList.add('wb-checkin-modal');
  this.titleEl.classList.add('wb-modal-title');
  this.form(t(requireMetric?'goalCheck':'goalBackdateTitle'),t('goalCheck'),(form,actions,submit)=>{
   this.titleEl.prepend(icon(this.titleEl,'calendar-check'));
   node('span',this.titleEl,'wb-checkin-goal',goal.title);
   const date=checkinDatePicker(this.plugin,form,goal,today,initial,expanded,actions,submit);
   const fields=node('div',form,'wb-checkin-fields');
   const amountLabel=metric?metric.name+' · '+metric.unit+(requireMetric?'':' ('+t('goalOptional')+')'):'';
   const amount=metric?goalValueInput(node('label',fields,'wb-field',amountLabel),metric):undefined;
   if(amount)amount.placeholder=metric?.unit??'';
   const note=node('input',node('label',fields,'wb-field',t('goalComment')),'wb-checkin-note');
   note.type='text';note.placeholder=t('goalNotePlaceholder');
   return async()=>{
    const selected=date();
    if(!calendarDay(selected)||selected>today)throw Error(t('goalInvalidDate'));
    const rawAmount=amount?.value.trim()??'';
    const value=parseGoalValue(rawAmount);
    if((rawAmount||requireMetric)&&!value){amount?.focus();throw Error(t('goalInvalidValue'));}
    const now=currentCheckin(this.plugin.capture.environment.now());
    return save({...(selected===now.date?now:{date:selected}),note:note.value,metric:metric&&value?{...metric,value}:undefined});
   };
  });
  if(!expanded)this.contentEl.querySelector<HTMLInputElement>('.wb-goal-value,.wb-checkin-note')?.focus();
 }
}
