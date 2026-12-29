import { setTooltip } from 'obsidian';
import type HomePlugin from '../../main';
import { calendarGrid, countRecordDates, parseDateJump, shiftDate, shiftMonth } from '../../record-calendar';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { button, icon, node } from '../dom';
import { checkinCount } from '../goal-summary';

export function checkinDatePicker(plugin:HomePlugin,form:HTMLFormElement,goal:LongTermGoal,today:string,initial:string,expanded:boolean,actions:HTMLElement,submit:HTMLButtonElement){
 const t=plugin.t.bind(plugin);
 const locale=plugin.resolvedLocale();
 const counts=countRecordDates(goal.checkins);
 const weekday=new Intl.DateTimeFormat(locale,{weekday:'short',timeZone:'UTC'});
 const monthName=new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',timeZone:'UTC'});
 const row=node('div',form,'wb-checkin-dates');
 const shortcuts=node('div',row,'wb-checkin-shortcuts');
 const chips=(['goalToday','goalPrevious','goalDayBefore'] as const).map((key,index)=>{
  const date=shiftDate(today,-index);
  const chip=button(shortcuts,t(key),()=>select(date));
  chip.dataset.date=date;
  setTooltip(chip,date);
  return chip;
 });
 const manual=node('div',row,'wb-checkin-manual');
 const input=node('input',manual,'wb-checkin-date');
 input.value=initial;input.autocomplete='off';input.placeholder='YYYY-MM-DD';
 input.setAttribute('aria-label',t('goalDate'));
 const toggle=button(manual,'',()=>show(panel.hidden));
 icon(toggle,'calendar-days');toggle.setAttribute('aria-label',t('goalDate'));
 const panel=node('div',form,'wb-checkin-calendar');
 const header=node('div',panel,'wb-checkin-month');
 const heading=node('span',header,'wb-label');
 heading.setAttribute('aria-live','polite');
 node('span',header,'wb-checkin-legend',t('goalAdded'));
 const nav=(offset:number)=>{
  const btn=button(header,'',()=>browse(shiftMonth(month,offset)));
  icon(btn,offset<0?'chevron-left':'chevron-right');
  btn.setAttribute('aria-label',t(offset<0?'goalPrevMonth':'goalNextMonth'));
  return btn;
 };
 const prev=nav(-1),next=nav(1);
 const grid=node('div',panel,'wb-calendar-grid');
 grid.setAttribute('role','group');grid.setAttribute('aria-label',t('goalDate'));
 const summary=node('span',actions,'wb-checkin-summary');
 summary.setAttribute('role','status');actions.prepend(summary);
 let month=initial.slice(0,7);
 function show(open:boolean){
  panel.hidden=!open;
  toggle.setAttribute('aria-expanded',String(open));
  update();
 }
 function selected(){
  const date=parseDateJump(input.value,today);
  return date&&date<=today&&date>='1000-01-01'?date:null;
 }
 function select(date:string){
  input.value=date;
  input.dispatchEvent(new input.ownerDocument.defaultView!.Event('input',{bubbles:true}));
 }
 function update(){
  const date=selected();
  const count=date?counts.get(date):0;
  input.setAttribute('aria-invalid',String(!date));
  for(const chip of chips)chip.setAttribute('aria-pressed',String(date===chip.dataset.date));
  const detail=count?(locale==='zh'?t('goalAdded')+' ':'')+checkinCount(plugin,count):t('goalNotLogged');
  summary.textContent=date?weekday.format(Date.parse(date))+' · '+detail:'';
  submit.textContent=t(count?'goalAgain':date&&date<today?'goalBackdateConfirm':'goalCheck');
  if(!panel.hidden)browse(date?.slice(0,7)??month);
 }
 function browse(target:string,focus?:string){
  month=target;
  heading.textContent=monthName.format(Date.parse(month+'-01'));
  prev.disabled=month==='1000-01';next.disabled=month===today.slice(0,7);
  const date=selected();
  const active=focus??(date?.startsWith(month)?date:month+'-01');
  grid.replaceChildren();
  for(const label of locale==='zh'?'一二三四五六日':['Mo','Tu','We','Th','Fr','Sa','Su'])node('span',grid,'wb-calendar-weekday',label);
  const cells=calendarGrid(+month.slice(0,4),+month.slice(5));
  while(cells.at(-7)?.outside)cells.splice(-7);
  for(const cell of cells){
   const day=cell.date;
   const count=counts.get(day);
   const btn=button(grid,String(+day.slice(8)),()=>{
    select(day);
    grid.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});
   },'wb-checkin-day');
   btn.dataset.date=day;
   btn.disabled=day>today||day<'1000-01-01';
   btn.tabIndex=day===active?0:-1;
   btn.classList.toggle('is-outside',cell.outside);
   btn.classList.toggle('has-checkin',!!count);
   if(day===today)btn.setAttribute('aria-current','date');
   btn.setAttribute('aria-pressed',String(day===date));
   const label=day+(count?' · '+checkinCount(plugin,count):'');
   btn.setAttribute('aria-label',label);
   if(count)setTooltip(btn,label);
  }
  if(focus)grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({preventScroll:true});
 }
 grid.addEventListener('keydown',event=>{
  if(event.isComposing||event.altKey||event.metaKey||event.ctrlKey)return;
  const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:0;
  if(!delta)return;
  event.preventDefault();event.stopPropagation();
  const current=grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.dataset.date;
  if(!current)return;
  const day=shiftDate(current,delta);
  if(day<=today&&day>='1000-01-01')browse(day.slice(0,7),day);
 });
 input.addEventListener('input',update);
 input.addEventListener('change',()=>{const date=selected();if(date)input.value=date;});
 show(expanded);
 return ()=>selected()??'';
}
