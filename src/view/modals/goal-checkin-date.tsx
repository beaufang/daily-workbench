import { setTooltip } from 'obsidian';
import { useMemo } from 'preact/hooks';
import type HomePlugin from '../../main';
import { calendarGrid, parseDateJump, shiftDate, shiftMonth } from '../../record-calendar';
import { checkinCount } from '../goal-summary';
import { Icon } from '../modal';

export function selectedDate(value:string,today:string){
 const date=parseDateJump(value,today);
 return date&&date<=today&&date>='1000-01-01'?date:'';
}

export interface DateSelection {value:string;month:string;open:boolean;cursor?:string}
interface DateProps {
 plugin:HomePlugin;
 today:string;
 selection:DateSelection;
 counts:ReadonlyMap<string,number>;
 change:(next:DateSelection)=>void;
}

export function CheckinDate({plugin,today,selection,counts,change}:DateProps){
 const t=plugin.t.bind(plugin);
 const locale=plugin.resolvedLocale();
 const {value,month,open,cursor}=selection;
 const date=selectedDate(value,today);
 const active=cursor??(date.startsWith(month)?date:month+'-01');
 const cells=calendarGrid(+month.slice(0,4),+month.slice(5));
 while(cells.at(-7)?.outside)cells.splice(-7);
 const tooltip=useMemo(()=>{
  const refs=new Map<string,(el:HTMLButtonElement|null)=>void>();
  return (label:string)=>{
   if(!refs.has(label))refs.set(label,el=>{if(el)setTooltip(el,label);});
   return refs.get(label);
  };
 },[]);
 const select=(raw:string)=>{
  const day=selectedDate(raw,today);
  change({value:raw,month:day.slice(0,7)||month,open});
 };
 const nav=(offset:number)=><button type="button" aria-label={t(offset<0?'goalPrevMonth':'goalNextMonth')}
  disabled={month===(offset<0?'1000-01':today.slice(0,7))}
  onClick={()=>change({...selection,month:shiftMonth(month,offset),cursor:undefined})}>
  <Icon name={offset<0?'chevron-left':'chevron-right'}/>
 </button>;
 const focusDay=(grid:HTMLElement)=>grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({preventScroll:true});
 return <>
  <div class="wb-checkin-dates">
   <div class="wb-checkin-shortcuts">
    {(['goalToday','goalPrevious','goalDayBefore'] as const).map((key,index)=>{
     const day=shiftDate(today,-index);
     return <button type="button" key={day} data-date={day} aria-pressed={date===day}
      ref={tooltip(day)} onClick={()=>select(day)}>{t(key)}</button>;
    })}
   </div>
   <div class="wb-checkin-manual">
    <input class="wb-checkin-date" value={value} autoComplete="off" placeholder="YYYY-MM-DD"
     aria-label={t('goalDate')} aria-invalid={!date} onInput={e=>select(e.currentTarget.value)}
     onChange={e=>{const day=selectedDate(e.currentTarget.value,today);if(day)select(day);}}/>
    <button type="button" aria-label={t('goalDate')} aria-expanded={open}
     onClick={()=>change({value,open:!open,month:date.slice(0,7)||month})}><Icon name="calendar-days"/></button>
   </div>
  </div>
  <div class="wb-checkin-calendar" hidden={!open}>
   <div class="wb-checkin-month">
    <span class="wb-label" aria-live="polite">{new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',timeZone:'UTC'}).format(Date.parse(month+'-01'))}</span>
    <span class="wb-checkin-legend">{t('goalAdded')}</span>{nav(-1)}{nav(1)}
   </div>
   <div class="wb-calendar-grid" role="group" aria-label={t('goalDate')} onKeyDown={event=>{
    if(event.isComposing||event.altKey||event.metaKey||event.ctrlKey)return;
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:0;
    if(!delta)return;
    event.preventDefault();event.stopPropagation();
    const day=shiftDate(active,delta);
    if(day>today||day<'1000-01-01')return;
    change({...selection,month:day.slice(0,7),cursor:day});
    focusDay(event.currentTarget);
   }}>
    {(locale==='zh'?[...'一二三四五六日']:['Mo','Tu','We','Th','Fr','Sa','Su']).map(label=>
     <span key={label} class="wb-calendar-weekday">{label}</span>)}
    {cells.map(({date:day,outside})=>{
     const count=counts.get(day);
     const label=day+(count?' · '+checkinCount(plugin,count):'');
     return <button key={day} type="button" data-date={day} disabled={day>today||day<'1000-01-01'}
      tabIndex={day===active?0:-1} class={'wb-checkin-day'+(outside?' is-outside':'')+(count?' has-checkin':'')}
      aria-current={day===today?'date':undefined} aria-pressed={day===date} aria-label={label}
      ref={count?tooltip(label):undefined}
      onClick={event=>{const grid=event.currentTarget.parentElement!;select(day);focusDay(grid);}}>{+day.slice(8)}</button>;
    })}
   </div>
  </div>
 </>;
}
