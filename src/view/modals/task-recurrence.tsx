import type { App } from 'obsidian';
import { createRef } from 'preact';
import { parseRecurrenceRule } from '../../workbench/recurrence';
import { WorkbenchModal } from '../modal';

const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const dayOrdinals=new Intl.PluralRules('en',{type:'ordinal'});
const ordinalSuffix:Record<string,string>={one:'st',two:'nd',few:'rd',other:'th'};

export class TaskRecurrenceModal extends WorkbenchModal {
 constructor(app:App,private readonly current:string,private readonly pick:(rule:string)=>void){super(app);}

 onOpen(){
  this.titleEl.classList.add('wb-modal-title');
  const current=parseRecurrenceRule(this.current);
  const unit=createRef<HTMLSelectElement>();
  let period:string=current?.unit??'day';
  let weekday=WEEKDAYS[current?.weekday??-1]??'';
  let monthDay=String(current?.monthDay??'');
  let interval=String(current?.interval??1);
  let anchor=current?.whenDone?'done':'due';

  const save=()=>{
   const count=Number(interval);
   const frequency=period==='weekday'?'weekday':count===1?period:count+' '+period+'s';
   const day=Number(monthDay);
   const fixed=period==='week'&&weekday?' on '+weekday:
    period==='month'&&monthDay?' on the '+day+ordinalSuffix[dayOrdinals.select(day)]:'';
   const rule='every '+frequency+fixed+(anchor==='done'?' when done':'');
   if(!parseRecurrenceRule(rule)){this.error='请输入有效的重复规则';this.update();return;}
   this.close();
   this.pick(rule);
  };
  this.present('自定义重复',()=>{
   const week=period==='week',month=period==='month',workday=period==='weekday';
   return <form onInput={()=>{this.error='';this.update();}} onSubmit={event=>{event.preventDefault();save();}}>
    <label class="wb-field">单位<select ref={unit} name="unit" value={period} onInput={e=>{period=e.currentTarget.value;}}>
     <option value="day">天</option><option value="weekday">工作日</option><option value="week">周</option>
     <option value="month">月</option><option value="year">年</option>
    </select></label>
    <div hidden={workday}><label class="wb-field">间隔<input name="interval" type="number" min="1" required
     max={week&&weekday?52:month&&monthDay?60:366} disabled={workday} value={interval} onInput={e=>{interval=e.currentTarget.value;}}/></label></div>
    <div hidden={!week}><label class="wb-field">星期<select name="weekday" disabled={!week} value={weekday} onInput={e=>{weekday=e.currentTarget.value;}}>
     <option value="">按起算日期</option>{WEEKDAYS.map((day,i)=><option key={day} value={day}>{'星期'+'日一二三四五六'[i]}</option>)}
    </select></label></div>
    <div hidden={!month}><label class="wb-field">每月日期<input name="month-day" type="number" min="1" max="31" placeholder="按起算日期"
     disabled={!month} value={monthDay} onInput={e=>{monthDay=e.currentTarget.value;}}/></label></div>
    <label class="wb-field">起算日期<select name="anchor" value={anchor} onInput={e=>{anchor=e.currentTarget.value;}}>
     <option value="due">按截止日期（无日期时按完成日）</option><option value="done">按完成日期</option>
    </select></label>
    <p class="wb-form-status" role="status">{this.error}</p>
    <div class="wb-modal-actions">
     <button type="button" class="wb-quiet" onClick={()=>this.close()}>取消</button>
     <button type="submit" class="wb-primary">保存</button>
    </div>
   </form>;
  });
  unit.current?.focus();
 }
}
