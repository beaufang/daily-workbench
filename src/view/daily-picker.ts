import { calendarGrid, parseDateJump, shiftDate, shiftMonth } from '../record-calendar';
import { button, icon, isNodeTarget, node, ringStep } from './dom';

interface DailyPickerOptions {
 host:HTMLElement;
 anchor:HTMLButtonElement;
 today:string;
 noteDates:ReadonlySet<string>;
 onPick:(date:string)=>unknown;
}

const WEEKDAYS='日一二三四五六';
const SHORTCUTS:readonly {label:string;offset:number}[]=[
 {label:'前天',offset:-2},
 {label:'昨天',offset:-1},
 {label:'今天',offset:0},
 {label:'明天',offset:1}
];

function dateHint(date:string){
 const [,month,day]=date.split('-');
 const weekday='周'+WEEKDAYS[new Date(date+'T00:00:00').getDay()];
 return (+month)+'月'+(+day)+'日 '+weekday;
}

export class DailyPicker {
 private open=false;
 private month?:string;
 private mode:'days'|'months'='days';
 private year?:number;
 private dismiss?:()=>void;
 private options?:DailyPickerOptions;
 private popup?:HTMLElement;

 get isOpen(){return this.open;}

 toggle(options:DailyPickerOptions){
  if(this.open){this.close(false);return;}
  this.open=true;
  this.mode='days';
  this.month=options.today.slice(0,7);
  this.year=+options.today.slice(0,4);
  this.options=options;
  this.render(options.today);
 }

 close(focusAnchor=false){
  if(!this.open)return;
  const anchor=this.options?.anchor;
  this.open=false;
  this.mode='days';
  this.month=undefined;
  this.year=undefined;
  this.dismiss?.();
  this.dismiss=undefined;
  this.popup?.remove();
  this.popup=undefined;
  if(anchor){
   anchor.setAttribute('aria-expanded','false');
   anchor.closest('.wb-date-group')?.classList.remove('is-open');
   if(focusAnchor)anchor.focus();
  }
  this.options=undefined;
 }

 dispose(){this.close(false);}

 private pick(date:string){
  const handler=this.options?.onPick;
  this.close(false);
  if(handler)void handler(date);
 }

 private render(focusedDate?:string,focusControl?:string){
  const options=this.options;
  if(!options)return;
  this.dismiss?.();
  this.dismiss=undefined;
  this.popup?.remove();
  const {host,anchor,today,noteDates}=options;
  anchor.setAttribute('aria-expanded','true');
  anchor.closest('.wb-date-group')?.classList.add('is-open');

  const month=this.month??today.slice(0,7);
  const [year,monthNumber]=[+month.slice(0,4),+month.slice(5,7)];
  if(this.year===undefined)this.year=year;

  const popup=node('div',host,'wb-calendar-popup wb-daily-popup');
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-modal','true');
  popup.setAttribute('aria-label','选择日期打开日记');
  popup.setAttribute('popover','manual');
  popup.tabIndex=-1;
  this.popup=popup;

  const shortcuts=node('div',popup,'wb-daily-shortcuts');
  shortcuts.setAttribute('role','group');
  shortcuts.setAttribute('aria-label','快捷跳转');
  for(const item of SHORTCUTS){
   const date=shiftDate(today,item.offset);
   const chip=button(shortcuts,item.label,()=>this.pick(date),'wb-daily-chip'+(item.offset===0?' is-today':''));
   chip.dataset.date=date;
   chip.setAttribute('aria-label',`打开${item.label}日记，${dateHint(date)}`);
  }

  const head=node('div',popup,'wb-calendar-head');
  if(this.mode==='days'){
   const prev=button(head,'',()=>{this.month=shiftMonth(month,-1);this.year=+this.month.slice(0,4);this.render(undefined,'prev');},'wb-icon-button wb-calendar-nav');
   icon(prev,'chevron-left');prev.setAttribute('aria-label','上个月');prev.dataset.wbPicker='prev';
   const ym=button(head,'',()=>{this.mode='months';this.year=year;this.render(undefined,'ym');},'wb-calendar-ym');
   node('span',ym,'wb-calendar-title',year+'年'+monthNumber+'月');icon(ym,'chevron-down');
   ym.setAttribute('aria-label','切换年份和月份');ym.dataset.wbPicker='ym';
   const next=button(head,'',()=>{this.month=shiftMonth(month,1);this.year=+this.month.slice(0,4);this.render(undefined,'next');},'wb-icon-button wb-calendar-nav');
   icon(next,'chevron-right');next.setAttribute('aria-label','下个月');next.dataset.wbPicker='next';
   const back=button(head,'本月',()=>{this.month=today.slice(0,7);this.year=+today.slice(0,4);this.render(today);},'wb-text-button wb-calendar-today');
   back.setAttribute('aria-label','回到本月');back.dataset.wbPicker='today';

   const grid=node('div',popup,'wb-calendar-grid');
   for(const name of '一二三四五六日')node('span',grid,'wb-calendar-weekday',name);
   const cells=calendarGrid(year,monthNumber);
   const focusDate=focusedDate??(cells.some(cell=>cell.date===today)?today:month+'-01');
   for(const cell of cells){
    const hasNote=noteDates.has(cell.date);
    const hint=dateHint(cell.date)+(hasNote?' · 已有日记':' · 新建日记');
    const day=button(grid,'',()=>this.pick(cell.date),'wb-calendar-day'+(hasNote?' has-note':''));
    node('span',day,'wb-daily-num',String(+cell.date.slice(8)));
    if(hasNote){const dot=node('i',day,'wb-daily-dot');dot.setAttribute('aria-hidden','true');}
    day.dataset.date=cell.date;
    day.setAttribute('aria-label',hint);
    day.tabIndex=cell.date===focusDate?0:-1;
    if(cell.outside)day.classList.add('is-outside');
    if(cell.date===today){day.classList.add('is-today');day.setAttribute('aria-current','date');}
   }
   grid.addEventListener('keydown',event=>{
    if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    const current=event.target as HTMLElement;const date=current.dataset.date;if(!date)return;
    if(event.key==='PageUp'||event.key==='PageDown'){
     event.preventDefault();event.stopPropagation();
     const step=(event.key==='PageUp'?-1:1)*(event.shiftKey?12:1);
     const nextMonth=shiftMonth(date.slice(0,7),step);
     const maxDay=new Date(Date.UTC(+nextMonth.slice(0,4),+nextMonth.slice(5,7),0)).getUTCDate();
     const target=nextMonth+'-'+String(Math.min(+date.slice(8),maxDay)).padStart(2,'0');
     this.month=nextMonth;this.year=+nextMonth.slice(0,4);this.render(target);
     return;
    }
    if(event.shiftKey)return;
    const index=cells.findIndex(cell=>cell.date===date);
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:event.key==='Home'?-(index%7):event.key==='End'?6-index%7:undefined;
    if(delta===undefined)return;event.preventDefault();event.stopPropagation();
    const target=shiftDate(date,delta);
    const match=grid.querySelector<HTMLButtonElement>('[data-date="'+target+'"]');
    if(match){for(const cellEl of Array.from(grid.querySelectorAll<HTMLElement>('.wb-calendar-day')))cellEl.tabIndex=cellEl===match?0:-1;match.focus({preventScroll:true});}
    else{this.month=target.slice(0,7);this.year=+target.slice(0,4);this.render(target);}
   });
  }else{
   const activeYear=this.year;
   const prevYear=button(head,'',()=>{this.year=activeYear-1;this.render(undefined,'prev-year');},'wb-icon-button wb-calendar-nav');
   icon(prevYear,'chevron-left');prevYear.setAttribute('aria-label','上一年');prevYear.dataset.wbPicker='prev-year';
   const ym=button(head,'',()=>{this.mode='days';this.render(undefined,'ym');},'wb-calendar-ym is-open');
   node('span',ym,'wb-calendar-title',activeYear+'年');icon(ym,'chevron-up');
   ym.setAttribute('aria-label','返回日期网格');ym.dataset.wbPicker='ym';
   const nextYear=button(head,'',()=>{this.year=activeYear+1;this.render(undefined,'next-year');},'wb-icon-button wb-calendar-nav');
   icon(nextYear,'chevron-right');nextYear.setAttribute('aria-label','下一年');nextYear.dataset.wbPicker='next-year';
   const thisYear=button(head,'今年',()=>{this.year=+today.slice(0,4);this.render(undefined,'ym');},'wb-text-button wb-calendar-today');
   thisYear.setAttribute('aria-label','回到今年');

   const months=node('div',popup,'wb-calendar-months');
   months.setAttribute('role','group');months.setAttribute('aria-label',activeYear+'年月份');
   const noteMonths=new Set<string>();
   for(const d of noteDates)noteMonths.add(d.slice(0,7));
   const todayMonth=today.slice(0,7);
   for(let m=1;m<=12;m++){
    const key=activeYear+'-'+String(m).padStart(2,'0');
    const hasNote=noteMonths.has(key);
    const cell=button(months,'',()=>{this.month=key;this.mode='days';this.render(key===todayMonth?today:key+'-01');},'wb-calendar-month'+(key===month?' is-active':'')+(key===todayMonth?' is-today':'')+(hasNote?' has-note':''));
    node('span',cell,'',m+'月');
    if(hasNote){const dot=node('i',cell,'wb-daily-dot');dot.setAttribute('aria-hidden','true');}
    cell.dataset.month=key;
    cell.setAttribute('aria-label',`${activeYear}年${m}月${hasNote?'，有日记':''}`);
   }
  }

  const jump=node('div',popup,'wb-daily-jump');
  const jumpRow=node('div',jump,'wb-daily-jump-row');
  const input=node('input',jumpRow,'wb-daily-jump-input');
  input.type='text';input.placeholder='如 2026-05-01 / 10-12 / 昨天';
  input.setAttribute('aria-label','输入日期跳转日记');
  input.autocomplete='off';input.spellcheck=false;
  button(jumpRow,'跳转',()=>{submitJump();},'wb-daily-jump-go');
  const errorEl=node('p',jump,'wb-daily-jump-error');errorEl.setAttribute('role','status');errorEl.setAttribute('aria-live','polite');
  const submitJump=()=>{
   const resolved=parseDateJump(input.value,today);
   if(!resolved){errorEl.textContent='日期无效，试试 2026-11-28、11-28 或昨天';input.setAttribute('aria-invalid','true');input.focus();return;}
   this.pick(resolved);
  };
  input.addEventListener('input',()=>{errorEl.textContent='';input.removeAttribute('aria-invalid');});
  input.addEventListener('keydown',event=>{
   if(event.key==='Enter'&&!event.isComposing){event.preventDefault();event.stopPropagation();submitJump();}
  });

  const foot=node('div',popup,'wb-daily-foot');
  const legend=node('span',foot,'wb-daily-legend');
  const legendDot=node('i',legend,'wb-daily-dot');legendDot.setAttribute('aria-hidden','true');
  legend.append('已有日记');
  node('span',foot,'wb-daily-foot-hint','点击日期打开');

  popup.showPopover();
  const doc=host.ownerDocument;const viewport=doc.defaultView!;const gap=6;
  const position=()=>{
   const group=anchor.closest<HTMLElement>('.wb-date-group')??anchor;
   const rect=group.getBoundingClientRect();const box=popup.getBoundingClientRect();
   popup.style.left=Math.max(8,Math.min(rect.left,viewport.innerWidth-box.width-8))+'px';
   const below=rect.bottom+gap;const above=rect.top-box.height-gap;
   popup.style.top=Math.max(8,Math.min(below+box.height<=viewport.innerHeight-8?below:above,viewport.innerHeight-box.height-8))+'px';
  };
  position();

  if(focusControl)popup.querySelector<HTMLElement>(`[data-wb-picker="${focusControl}"]`)?.focus({preventScroll:true});
  else if(this.mode==='days')popup.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});

  const keydown=(event:KeyboardEvent)=>{
   if(event.isComposing)return;
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.close(true);return;}
   if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&popup.contains(doc.activeElement)){
    const controls=Array.from(popup.querySelectorAll<HTMLElement>('button,input,select,[tabindex]')).filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&el.getClientRects().length>0);
    if(!controls.length)return;
    const idx=controls.indexOf(doc.activeElement as HTMLElement);
    event.preventDefault();
    controls[idx<0?(event.shiftKey?controls.length-1:0):ringStep(idx,!event.shiftKey,controls.length)].focus();
   }
  };
  doc.addEventListener('keydown',keydown,true);
  const onDown=(event:PointerEvent)=>{
   const target=event.target as Node|null;if(!target)return;
   if(anchor.contains(target)||popup.contains(target))return;
   this.close(false);
  };
  doc.addEventListener('pointerdown',onDown,true);
  const onScroll=(event:Event)=>{if(isNodeTarget(event.target)&&popup.contains(event.target))return;this.close(false);};
  const onResize=()=>this.close(false);
  const observer=new ResizeObserver(position);observer.observe(host);
  doc.addEventListener('scroll',onScroll,true);viewport.addEventListener('resize',onResize);
  this.dismiss=()=>{
   observer.disconnect();
   doc.removeEventListener('pointerdown',onDown,true);
   doc.removeEventListener('scroll',onScroll,true);
   viewport.removeEventListener('resize',onResize);
   doc.removeEventListener('keydown',keydown,true);
  };
 }
}
