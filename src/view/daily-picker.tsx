import type { App } from 'obsidian';
import { render, type ComponentChildren, type TargetedKeyboardEvent } from 'preact';
import { calendarGrid, parseDateJump, shiftDate, shiftMonth } from '../record-calendar';
import { isNodeTarget, node, ringStep, runAction } from './dom';
import { Icon } from './modal';
import { bindMobileBack, popoverBottomLimit } from './popover-host';

interface DailyPickerOptions {
  app?:App;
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
  private focusDate?:string;
  private jump='';
  private jumpError=false;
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
    this.focusDate=options.today;
    this.jump='';
    this.jumpError=false;
    this.options=options;
    const {host,anchor}=options;
    anchor.setAttribute('aria-expanded','true');
    anchor.closest('.wb-date-group')?.classList.add('is-open');
    const popup=this.popup=node('div',host,'wb-calendar-popup wb-daily-popup');
    popup.setAttribute('role','dialog');
    popup.setAttribute('aria-modal','true');
    popup.setAttribute('aria-label','选择日期打开日记');
    popup.setAttribute('popover','manual');
    popup.tabIndex=-1;
    this.paint();
    popup.showPopover();
    this.position();
    popup.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});

    const doc=host.ownerDocument;const viewport=doc.defaultView!;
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
    const observer=new ResizeObserver(this.position);observer.observe(host);
    doc.addEventListener('scroll',onScroll,true);viewport.addEventListener('resize',onResize);
    const unbindBack=bindMobileBack(options.app,doc,()=>this.close(false));
    this.dismiss=()=>{
      unbindBack();
      observer.disconnect();
      doc.removeEventListener('pointerdown',onDown,true);
      doc.removeEventListener('scroll',onScroll,true);
      viewport.removeEventListener('resize',onResize);
      doc.removeEventListener('keydown',keydown,true);
    };
  }

  close(focusAnchor=false){
    if(!this.open)return;
    const anchor=this.options?.anchor;
    this.open=false;
    this.mode='days';
    this.month=undefined;
    this.year=undefined;
    this.focusDate=undefined;
    this.jump='';
    this.jumpError=false;
    this.dismiss?.();
    this.dismiss=undefined;
    if(this.popup){render(null,this.popup);this.popup.remove();}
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

  private defaultFocus(today:string){
    const month=this.month??today.slice(0,7);
    return calendarGrid(+month.slice(0,4),+month.slice(5,7)).some(cell=>cell.date===today)?today:month+'-01';
  }

  private paint(){
    const popup=this.popup;
    if(popup&&this.options)render(this.content(this.options),popup);
  }

  private render(focusedDate?:string,focusControl?:string){
    const popup=this.popup;const options=this.options;
    if(!popup||!options)return;
    this.jump='';this.jumpError=false;
    this.focusDate=focusedDate??this.defaultFocus(options.today);
    this.paint();
    this.position();
    if(focusControl)popup.querySelector<HTMLElement>(`[data-wb-picker="${focusControl}"]`)?.focus({preventScroll:true});
    else if(this.mode==='days')popup.querySelector<HTMLElement>('.wb-calendar-day[tabindex="0"]')?.focus({preventScroll:true});
  }

  private position=()=>{
    const popup=this.popup;const anchor=this.options?.anchor;
    if(!popup||!anchor)return;
    const group=anchor.closest<HTMLElement>('.wb-date-group')??anchor;
    const rect=group.getBoundingClientRect();const box=popup.getBoundingClientRect();
    const doc=popup.ownerDocument;const viewport=doc.defaultView!;const gap=6;
    const bottomLimit=popoverBottomLimit(doc,viewport,8);
    popup.style.left=Math.max(8,Math.min(rect.left,viewport.innerWidth-box.width-8))+'px';
    const below=rect.bottom+gap;const above=rect.top-box.height-gap;
    popup.style.top=Math.max(8,Math.min(below+box.height<=bottomLimit?below:above,bottomLimit-box.height))+'px';
  };

  private submitJump(){
    const today=this.options?.today;
    if(!today)return;
    const resolved=parseDateJump(this.jump,today);
    if(resolved){this.pick(resolved);return;}
    this.jumpError=true;
    this.paint();
    this.popup?.querySelector<HTMLInputElement>('.wb-daily-jump-input')?.focus();
  }

  private onGridKey=(event:TargetedKeyboardEvent<HTMLDivElement>)=>{
    if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    const current=event.target as HTMLElement;const date=current.dataset.date;if(!date)return;
    const grid=event.currentTarget;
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
    const index=Array.from(grid.querySelectorAll<HTMLElement>('.wb-calendar-day')).findIndex(day=>day===current);
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:event.key==='Home'?-(index%7):event.key==='End'?6-index%7:undefined;
    if(delta===undefined)return;event.preventDefault();event.stopPropagation();
    const target=shiftDate(date,delta);
    if(grid.querySelector('[data-date="'+target+'"]')){
      this.focusDate=target;this.paint();
      grid.querySelector<HTMLElement>('[tabindex="0"]')?.focus({preventScroll:true});
      return;
    }
    this.month=target.slice(0,7);this.year=+target.slice(0,4);
    this.render(target);
  };

  private content({today,noteDates}:DailyPickerOptions):ComponentChildren{
    const month=this.month??today.slice(0,7);
    const [year,monthNumber]=[+month.slice(0,4),+month.slice(5,7)];
    const cells=calendarGrid(year,monthNumber);
    const activeYear=this.year??year;
    const todayMonth=today.slice(0,7);
    const noteMonths=new Set(Array.from(noteDates,date=>date.slice(0,7)));
    const jump=(date:string)=>runAction(()=>this.pick(date));
    const shift=(delta:number,control:string)=>runAction(()=>{this.month=shiftMonth(month,delta);this.year=+this.month.slice(0,4);this.render(undefined,control);});
    return <>
      <div class="wb-daily-shortcuts" role="group" aria-label="快捷跳转">
        {SHORTCUTS.map(item=>{
          const date=shiftDate(today,item.offset);
          return <button type="button" key={item.label} class={'wb-daily-chip'+(item.offset===0?' is-today':'')} data-date={date}
            aria-label={`打开${item.label}日记，${dateHint(date)}`} onClick={()=>jump(date)}>{item.label}</button>;
        })}
      </div>
      <div class="wb-calendar-head">
        {this.mode==='days'?<>
          <button type="button" key="prev" class="wb-icon-button wb-calendar-nav" aria-label="上个月" data-wb-picker="prev" onClick={()=>shift(-1,'prev')}><Icon name="chevron-left"/></button>
          <button type="button" key="ym" class="wb-calendar-ym" aria-label="切换年份和月份" data-wb-picker="ym" onClick={()=>runAction(()=>{this.mode='months';this.year=year;this.render(undefined,'ym');})}>
            <span class="wb-calendar-title">{`${year}年${monthNumber}月`}</span><Icon name="chevron-down"/>
          </button>
          <button type="button" key="next" class="wb-icon-button wb-calendar-nav" aria-label="下个月" data-wb-picker="next" onClick={()=>shift(1,'next')}><Icon name="chevron-right"/></button>
          <button type="button" key="today" class="wb-text-button wb-calendar-today" aria-label="回到本月" data-wb-picker="today" onClick={()=>runAction(()=>{this.month=todayMonth;this.year=+todayMonth.slice(0,4);this.render(today);})}>本月</button>
        </>:<>
          <button type="button" key="prev-year" class="wb-icon-button wb-calendar-nav" aria-label="上一年" data-wb-picker="prev-year" onClick={()=>runAction(()=>{this.year=activeYear-1;this.render(undefined,'prev-year');})}><Icon name="chevron-left"/></button>
          <button type="button" key="ym" class="wb-calendar-ym is-open" aria-label="返回日期网格" data-wb-picker="ym" onClick={()=>runAction(()=>{this.mode='days';this.render(undefined,'ym');})}>
            <span class="wb-calendar-title">{`${activeYear}年`}</span><Icon name="chevron-up"/>
          </button>
          <button type="button" key="next-year" class="wb-icon-button wb-calendar-nav" aria-label="下一年" data-wb-picker="next-year" onClick={()=>runAction(()=>{this.year=activeYear+1;this.render(undefined,'next-year');})}><Icon name="chevron-right"/></button>
          <button type="button" key="this-year" class="wb-text-button wb-calendar-today" aria-label="回到今年" onClick={()=>runAction(()=>{this.year=+todayMonth.slice(0,4);this.render(undefined,'ym');})}>今年</button>
        </>}
      </div>
      {this.mode==='days'?<div key="days" class="wb-calendar-grid" onKeyDown={this.onGridKey}>
        {'一二三四五六日'.split('').map(name=><span key={name} class="wb-calendar-weekday">{name}</span>)}
        {cells.map(cell=>{
          const hasNote=noteDates.has(cell.date);
          return <button type="button" key={cell.date} data-date={cell.date}
            class={'wb-calendar-day'+(hasNote?' has-note':'')+(cell.outside?' is-outside':'')+(cell.date===today?' is-today':'')}
            aria-label={dateHint(cell.date)+(hasNote?' · 已有日记':' · 新建日记')} aria-current={cell.date===today?'date':undefined}
            tabIndex={cell.date===this.focusDate?0:-1} onClick={()=>runAction(()=>this.pick(cell.date))}>
            <span class="wb-daily-num">{String(+cell.date.slice(8))}</span>
            {hasNote&&<i class="wb-daily-dot" aria-hidden="true"/>}
          </button>;
        })}
      </div>:<div key="months" class="wb-calendar-months" role="group" aria-label={`${activeYear}年月份`}>
        {Array.from({length:12},(_,index)=>index+1).map(number=>{
          const key=activeYear+'-'+String(number).padStart(2,'0');
          const hasNote=noteMonths.has(key);
          return <button type="button" key={key} data-month={key}
            class={'wb-calendar-month'+(key===month?' is-active':'')+(key===todayMonth?' is-today':'')+(hasNote?' has-note':'')}
            aria-label={`${activeYear}年${number}月${hasNote?'，有日记':''}`}
            onClick={()=>runAction(()=>{this.month=key;this.mode='days';this.render(key===todayMonth?today:key+'-01');})}>
            <span>{`${number}月`}</span>
            {hasNote&&<i class="wb-daily-dot" aria-hidden="true"/>}
          </button>;
        })}
      </div>}
      <div class="wb-daily-jump">
        <div class="wb-daily-jump-row">
          <input class="wb-daily-jump-input" type="text" placeholder="如 2026-05-01 / 10-12 / 昨天" aria-label="输入日期跳转日记" autocomplete="off" spellcheck={false}
            value={this.jump} aria-invalid={this.jumpError?'true':undefined}
            onInput={event=>{this.jump=event.currentTarget.value;if(this.jumpError){this.jumpError=false;this.paint();}}}
            onKeyDown={event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();event.stopPropagation();this.submitJump();}}}/>
          <button type="button" class="wb-daily-jump-go" onClick={()=>runAction(()=>this.submitJump())}>跳转</button>
        </div>
        <p class="wb-daily-jump-error" role="status" aria-live="polite">{this.jumpError?'日期无效，试试 2026-11-28、11-28 或昨天':null}</p>
      </div>
      <div class="wb-daily-foot">
        <span class="wb-daily-legend"><i class="wb-daily-dot" aria-hidden="true"/>已有日记</span>
        <span class="wb-daily-foot-hint">点击日期打开</span>
      </div>
    </>;
  }
}
