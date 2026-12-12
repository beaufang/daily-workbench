import { FuzzySuggestModal, Modal, Notice } from 'obsidian';
import { calendarDay } from '../../calendar';
import type HomePlugin from '../../main';
import { currentCheckin, parseGoalValue, validMetric, type GoalCheckinInput, type GoalMetric } from '../../workbench/goal-checkins';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { button, errorText, node } from '../dom';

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
 constructor(private readonly plugin:HomePlugin){super(plugin.app);}
 private form(title:string,confirm:string,fields:(form:HTMLFormElement)=>()=>Promise<void>){
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.textContent=title;
  this.contentEl.classList.add('wb-modal');
  const form=node('form',this.contentEl);
  const save=fields(form);
  const status=node('p',form,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  button(actions,this.plugin.t('goalCancel'),()=>this.close());
  const submit=node('button',actions,'wb-primary',confirm);submit.type='submit';
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(submit.disabled)return;
   submit.disabled=true;
   void save().then(()=>this.close()).catch(error=>{
    status.textContent=errorText(error);submit.disabled=false;
   });
  });
  this.open();
 }
 replace(goal:LongTermGoal,pinned:LongTermGoal[],save:(previous:LongTermGoal)=>Promise<void>){
  const t=this.plugin.t.bind(this.plugin);
  this.form(t('goalReplace'),t('goalReplaceConfirm'),form=>{
   const select=node('select',node('label',form,'wb-field',t('goalReplaceHint').replace('{goal}',goal.title)));
   select.required=true;
   node('option',select,'','—').value='';
   for(const item of pinned)node('option',select,'',item.title).value=item.path;
   return async()=>save(pinned.find(item=>item.path===select.value)!);
  });
 }
 metric(goal:LongTermGoal,save:(metric:GoalMetric|null)=>Promise<void>){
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
    await save(clear?null:metric);
   };
  });
 }
 checkin(today:string,save:(entry:GoalCheckinInput)=>Promise<void>,metric?:GoalMetric){
  const t=this.plugin.t.bind(this.plugin);
  this.form(t(metric?'goalWithValue':'goalBackdate'),t('goalCheck'),form=>{
   const date=node('input',node('label',form,'wb-field',t('goalDate')));
   date.type='date';date.required=true;date.max=today;
   if(metric)date.value=today;
   const amount=metric?goalValueInput(node('label',form,'wb-field',metric.name+' · '+metric.unit),metric):undefined;
   const note=metric?node('input',node('label',form,'wb-field',t('goalComment'))):undefined;
   return async()=>{
    if(!calendarDay(date.value)||date.value>today)throw Error(t('goalInvalidDate'));
    const value=parseGoalValue(amount?.value??'');
    if(metric&&!value)throw Error(t('goalInvalidValue'));
    const input=metric&&date.value===today?currentCheckin(this.plugin.capture.environment.now()):{date:date.value};
    await save({...input,note:note?.value,metric:metric&&value?{...metric,value}:undefined});
   };
  });
 }
}
