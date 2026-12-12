import { FuzzySuggestModal, Modal, Notice } from 'obsidian';
import { calendarDay } from '../../calendar';
import type HomePlugin from '../../main';
import { currentCheckin } from '../../workbench/goal-checkins';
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

export class CheckinDateModal extends Modal {
 constructor(private readonly plugin:HomePlugin,private readonly today:string,private readonly save:(date:string)=>Promise<void>){super(plugin.app);}
 onOpen(){
  const t=this.plugin.t.bind(this.plugin);
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.textContent=t('goalBackdate');
  this.contentEl.classList.add('wb-modal');
  const form=node('form',this.contentEl);
  const date=node('input',node('label',form,'wb-field',t('goalDate')));
  date.type='date';date.required=true;date.max=this.today;
  const status=node('p',form,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  const cancel=button(actions,t('goalCancel'),()=>this.close());
  const submit=node('button',actions,'wb-primary',t('goalCheck'));submit.type='submit';
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(submit.disabled)return;
   if(!calendarDay(date.value)||date.value>this.today){status.textContent=t('goalInvalidDate');return;}
   submit.disabled=cancel.disabled=date.readOnly=true;
   void this.save(date.value).then(()=>this.close()).catch(error=>{
    status.textContent=errorText(error);
    submit.disabled=cancel.disabled=date.readOnly=false;
   });
  });
  date.focus();
 }
}
