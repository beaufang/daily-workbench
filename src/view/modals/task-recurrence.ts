import { Modal, type App } from 'obsidian';
import { parseRecurrenceRule } from '../../workbench/recurrence';
import { button, node } from '../dom';

const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dayOrdinals=new Intl.PluralRules('en',{type:'ordinal'});
const ordinalSuffix:Record<string,string>={one:'st',two:'nd',few:'rd',other:'th'};

export class TaskRecurrenceModal extends Modal {
 constructor(app:App,private readonly current:string,private readonly pick:(rule:string)=>void){super(app);}

 onOpen(){
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.textContent='自定义重复';
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-modal');
  const form=node('form',this.contentEl);
  const current=parseRecurrenceRule(this.current);
  const field=(label:string,parent:HTMLElement=form)=>node('label',parent,'wb-field',label);
  const select=(name:string,label:string,options:readonly (readonly [string,string])[],value:string,parent:HTMLElement=form)=>{
   const input=node('select',field(label,parent));input.name=name;
   for(const [key,text] of options)node('option',input,'',text).value=key;
   input.value=value;
   return input;
  };
  const unit=select('unit','单位',[['day','天'],['weekday','工作日'],['week','周'],['month','月'],['year','年']],current?.unit??'day');
  const intervalSlot=node('div',form);
  const interval=node('input',field('间隔',intervalSlot));
  interval.name='interval';interval.type='number';interval.min='1';interval.required=true;
  interval.value=String(current?.interval??1);
  const weekdaySlot=node('div',form);
  const weekday=select('weekday','星期',[['','按起算日期'],...WEEKDAYS.map((day,index)=>[day,'星期'+'日一二三四五六'[index]] as const)],WEEKDAYS[current?.weekday??-1]??'',weekdaySlot);
  const monthDaySlot=node('div',form);
  const monthDay=node('input',field('每月日期',monthDaySlot));
  monthDay.name='month-day';monthDay.type='number';monthDay.min='1';monthDay.max='31';monthDay.placeholder='按起算日期';
  monthDay.value=current?.monthDay===undefined?'':String(current.monthDay);
  const anchor=select('anchor','起算日期',[['due','按截止日期（无日期时按完成日）'],['done','按完成日期']],current?.whenDone?'done':'due');
  const status=node('p',form,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  button(actions,'取消',()=>this.close(),'wb-quiet');
  const save=node('button',actions,'wb-primary','保存');save.type='submit';
  const sync=()=>{
   interval.disabled=intervalSlot.hidden=unit.value==='weekday';
   weekday.disabled=weekdaySlot.hidden=unit.value!=='week';
   monthDay.disabled=monthDaySlot.hidden=unit.value!=='month';
   interval.max=!weekday.disabled&&weekday.value?'52':!monthDay.disabled&&monthDay.value?'60':'366';
   status.textContent='';
  };
  form.addEventListener('input',sync);
  form.addEventListener('submit',event=>{
   event.preventDefault();
   const count=Number(interval.value);
   const period=unit.value==='weekday'?'weekday':count===1?unit.value:count+' '+unit.value+'s';
   const day=Number(monthDay.value);
   const fixed=!weekday.disabled&&weekday.value?' on '+weekday.value:
    !monthDay.disabled&&monthDay.value?' on the '+day+ordinalSuffix[dayOrdinals.select(day)]:'';
   const rule='every '+period+fixed+(anchor.value==='done'?' when done':'');
   if(!parseRecurrenceRule(rule)){status.textContent='请输入有效的重复规则';return;}
   this.close();
   this.pick(rule);
  });
  sync();
  unit.focus();
 }
}
