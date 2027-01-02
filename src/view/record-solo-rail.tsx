import { setTooltip } from 'obsidian';
import { createRef, render, type TargetedDragEvent, type TargetedKeyboardEvent, type VNode } from 'preact';
import type HomePlugin from '../main';
import { recordLinkPresence, type RecordLinkFilter } from '../markdown-tokens';
import { ANNOTATION_KINDS } from '../note-annotations';
import { calendarGrid, shiftMonth } from '../record-calendar';
import type { RecordEntry } from '../record-service';
import type { RecordFacetCounts } from '../record-timeline';
import { recordTopics } from '../record-topics';
import { MAX_SAVED_RECORD_FILTERS, RECORD_RANGES, type RecordAnnotationKindFilter, type RecordDistillFilter, type RecordKindFilter, type RecordRange, type SavedRecordFilter } from '../settings';
import { annotationKindLabel } from './annotation-kind';
import { errorText, runAction } from './dom';
import { Icon } from './modal';
import type { RecordReviewMode } from './modals/record-review';

export function recordHeatLevel(count:number):string{
  if(count>=6)return 'is-heat-4';
  if(count>=4)return 'is-heat-3';
  if(count>=2)return 'is-heat-2';
  if(count>=1)return 'is-heat-1';
  return '';
}

export interface CalendarBodyState {
  month:string;
  mode:'days'|'months';
  year:number;
}

export interface CalendarBodyOptions {
  host:HTMLElement;
  counts:Map<string,number>;
  today:string;
  selectedDate?:string;
  focusKey:string;
  focusedDate?:string;
  state:CalendarBodyState;
  onStateChange:(next:CalendarBodyState,focusedDate?:string,focusSelector?:string)=>void;
  onPickDate:(date:string)=>void;
  onDropTask?:(taskId:string,date:string)=>void;
  activeCrossDragTaskId?:()=>string;
}

export interface SoloRailState {
  calendarMonth?:string;
  calendarMode:'days'|'months';
  calendarYear?:number;
  allTags:boolean;
  allNotes:boolean;
  savingFilter:boolean;
  confirmDelete:string;
}

export interface SoloRailOptions {
  plugin:HomePlugin;
  allRecords:readonly RecordEntry[];
  facets:RecordFacetCounts;
  counts:Map<string,number>;
  today:string;
  range:RecordRange;
  date?:string;
  text:string;
  tags:readonly string[];
  note?:string;
  starred:boolean;
  link?:RecordLinkFilter;
  kind?:RecordKindFilter;
  annKind?:RecordAnnotationKindFilter;
  distill?:RecordDistillFilter;
  state:SoloRailState;
  onToggleCollapse:()=>void;
  onResetFilters:()=>void;
  onSelectRange:(range:typeof RECORD_RANGES[number])=>void;
  onToggleStarred:()=>void;
  onSelectLink:(kind:RecordLinkFilter|undefined)=>void;
  onSelectKind:(kind:RecordKindFilter|undefined)=>void;
  onSelectAnnKind:(kind:RecordAnnotationKindFilter|undefined)=>void;
  onSelectDistill:(distill:RecordDistillFilter|undefined)=>void;
  onSelectTag:(tag:string)=>void;
  onSelectNote:(path:string)=>void;
  onPickDate:(date:string)=>void;
  onApplySaved:(filter:SavedRecordFilter)=>void;
  onSaveFilter:(name:string)=>Promise<void>;
  onRemoveFilter:(name:string)=>Promise<void>;
  onOpenReview:(mode:RecordReviewMode)=>void;
  onDropTask?:(taskId:string,date:string)=>void;
  activeCrossDragTaskId?:()=>string;
}

const RAIL_TAG_LIMIT=12;
const RAIL_NOTE_LIMIT=8;
const RANGE_SHORT:Record<typeof RECORD_RANGES[number],string>={all:'全部',today:'今天',week:'7天',month:'30天'};
const RANGE_EN:Record<typeof RECORD_RANGES[number],string>={all:'All',today:'Today',week:'7d',month:'30d'};
const DAY_SELECTOR='.wb-calendar-day[tabindex="0"]';
const tip=(label:string)=>({ref:(el:HTMLElement|null)=>{if(el)setTooltip(el,label);}});

type CalendarProps=Omit<CalendarBodyOptions,'host'|'focusedDate'>;

class RecordCalendar {
  private host?:HTMLElement;
  private focusDate?:string;
  constructor(private options:CalendarProps){}
  mount(host:HTMLElement,focusedDate?:string){this.host=host;this.focusDate=focusedDate;this.repaint();}
  paint(state:CalendarBodyState,focusedDate?:string,selector?:string){
    this.options.state=state;
    this.focusDate=focusedDate;
    this.repaint();
    if(selector)this.host?.querySelector<HTMLElement>(selector)?.focus({preventScroll:true});
  }
  private repaint(){if(this.host)render(this.content(),this.host);}
  private readonly onGridKey=(event:TargetedKeyboardEvent<HTMLDivElement>)=>{
    if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    const current=event.target as HTMLElement;const date=current.dataset.date;if(!date)return;
    const grid=event.currentTarget;
    const {onStateChange}=this.options;
    if(event.key==='PageUp'||event.key==='PageDown'){
      event.preventDefault();event.stopPropagation();
      const step=(event.key==='PageUp'?-1:1)*(event.shiftKey?12:1);
      const nextMonth=shiftMonth(date.slice(0,7),step);
      const maxDay=new Date(Date.UTC(+nextMonth.slice(0,4),+nextMonth.slice(5,7),0)).getUTCDate();
      const target=nextMonth+'-'+String(Math.min(+date.slice(8),maxDay)).padStart(2,'0');
      onStateChange({month:nextMonth,mode:'days',year:+nextMonth.slice(0,4)},target,DAY_SELECTOR);
      return;
    }
    if(event.shiftKey)return;
    const index=Array.from(grid.querySelectorAll<HTMLElement>('.wb-calendar-day')).findIndex(day=>day===current);
    const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:event.key==='Home'?-(index%7):event.key==='End'?6-index%7:undefined;
    if(delta===undefined)return;event.preventDefault();event.stopPropagation();
    const [y,m,d]=date.split('-').map(Number);const target=new Date(Date.UTC(y,m-1,d+delta,12)).toISOString().slice(0,10);
    if(grid.querySelector('[data-date="'+target+'"]')){
      this.focusDate=target;this.repaint();
      grid.querySelector<HTMLElement>(DAY_SELECTOR)?.focus({preventScroll:true});
    }else onStateChange({month:target.slice(0,7),mode:'days',year:+target.slice(0,4)},target,DAY_SELECTOR);
  };
  private content(){
    const {counts,today,selectedDate,focusKey,onStateChange,onPickDate,onDropTask,activeCrossDragTaskId}=this.options;
    const state=this.options.state;
    const month=state.month;
    const [year,monthNumber]=[+month.slice(0,4),+month.slice(5,7)];
    const change=(next:CalendarBodyState,focusDate?:string,selector?:string)=>runAction(()=>onStateChange(next,focusDate,selector));
    const nav=(icon:string,label:string,next:CalendarBodyState,selector:string)=>(
      <button type="button" class="wb-icon-button wb-calendar-nav" aria-label={label} onClick={()=>change(next,undefined,selector)}><Icon name={icon}/></button>
    );
    let body;
    if(state.mode==='days'){
      const cells=calendarGrid(year,monthNumber);
      const focusDate=this.focusDate??(cells.some(cell=>cell.date===selectedDate)?selectedDate:cells.some(cell=>cell.date===today)?today:month+'-01');
      const prev=shiftMonth(month,-1),next=shiftMonth(month,1),thisMonth=today.slice(0,7);
      const accepts=(event:TargetedDragEvent<HTMLButtonElement>)=>Array.from(event.dataTransfer?.types??[]).includes('application/x-wb-task')||!!activeCrossDragTaskId?.();
      const leave=(event:TargetedDragEvent<HTMLButtonElement>)=>event.currentTarget.classList.remove('is-drop-target');
      body=<>
        <div class="wb-calendar-head">
          {nav('chevron-left','上个月',{month:prev,mode:'days',year:+prev.slice(0,4)},'[aria-label="上个月"]')}
          <button type="button" class="wb-calendar-ym" aria-label="切换年份和月份" onClick={()=>change({month,mode:'months',year},undefined,'.wb-calendar-ym')}>
            <span class="wb-calendar-title">{year+'年'+monthNumber+'月'}</span><Icon name="chevron-down"/>
          </button>
          {nav('chevron-right','下个月',{month:next,mode:'days',year:+next.slice(0,4)},'[aria-label="下个月"]')}
          <button type="button" class="wb-text-button wb-calendar-today" aria-label="回到本月" onClick={()=>change({month:thisMonth,mode:'days',year:+today.slice(0,4)},undefined,'[aria-label="回到本月"]')}>回到本月</button>
        </div>
        <div key="days" class="wb-calendar-grid" onKeyDown={this.onGridKey}>
          {'一二三四五六日'.split('').map(name=><span key={name} class="wb-calendar-weekday">{name}</span>)}
          {cells.map(cell=>{
            const count=counts.get(cell.date)||0;
            const heat=recordHeatLevel(count);
            const active=cell.date===focusDate;
            return <button type="button" key={cell.date} data-date={cell.date}
              class={'wb-calendar-day'+(heat?' '+heat:'')+(cell.outside?' is-outside':'')+(cell.date===today?' is-today':'')+(selectedDate===cell.date?' is-active':'')}
              aria-label={+cell.date.slice(5,7)+'月'+(+cell.date.slice(8))+'日'+(count?'，'+count+' 条记录':'，无记录')}
              tabIndex={active?0:-1} data-wb-focus={active?focusKey:undefined} aria-pressed={cell.date===selectedDate} aria-current={cell.date===today?'date':undefined}
              onClick={()=>runAction(()=>onPickDate(cell.date))}
              onDragOver={onDropTask?event=>{if(accepts(event)){event.preventDefault();event.currentTarget.classList.add('is-drop-target');}}:undefined}
              onDragLeave={onDropTask?leave:undefined}
              onDrop={onDropTask?event=>{
                leave(event);
                const taskId=event.dataTransfer?.getData('application/x-wb-task')||activeCrossDragTaskId?.()||'';
                if(!taskId)return;
                event.preventDefault();onDropTask(taskId,cell.date);
              }:undefined}>{String(+cell.date.slice(8))}</button>;
          })}
        </div>
      </>;
    }else{
      const activeYear=state.year;
      const monthCounts=new Map<string,number>();
      for(const [d,c] of counts)monthCounts.set(d.slice(0,7),(monthCounts.get(d.slice(0,7))??0)+c);
      const todayMonth=today.slice(0,7);
      body=<>
        <div class="wb-calendar-head">
          {nav('chevron-left','上一年',{month,mode:'months',year:activeYear-1},'[aria-label="上一年"]')}
          <button type="button" class="wb-calendar-ym is-open" aria-label="返回日期网格" onClick={()=>change({month,mode:'days',year:activeYear},undefined,'.wb-calendar-ym')}>
            <span class="wb-calendar-title">{activeYear+'年'}</span><Icon name="chevron-up"/>
          </button>
          {nav('chevron-right','下一年',{month,mode:'months',year:activeYear+1},'[aria-label="下一年"]')}
          <button type="button" class="wb-text-button wb-calendar-today" aria-label="回到今年" onClick={()=>change({month,mode:'months',year:+today.slice(0,4)})}>今年</button>
        </div>
        <div key="months" class="wb-calendar-months" role="group" aria-label={activeYear+'年月份'}>
          {Array.from({length:12},(_,index)=>index+1).map(number=>{
            const key=activeYear+'-'+String(number).padStart(2,'0');
            const c=monthCounts.get(key)??0;
            return <button type="button" key={key} data-month={key}
              class={'wb-calendar-month'+(key===month?' is-active':'')+(key===todayMonth?' is-today':'')+(c?' has-note':'')}
              aria-label={`${activeYear}年${number}月${c?'，'+c+' 条记录':''}`}
              onClick={()=>change({month:key,mode:'days',year:activeYear},key===todayMonth?today:key+'-01',DAY_SELECTOR)}>
              <span>{number+'月'}</span>
              {c?<i class="wb-daily-dot" aria-hidden="true"/>:null}
            </button>;
          })}
        </div>
      </>;
    }
    return <>{body}
      <div class="wb-calendar-legend">
        <span>记录密度</span>
        <span class="wb-calendar-scale">
          {['','is-heat-1','is-heat-2','is-heat-3','is-heat-4'].map(cls=><i key={cls||'none'} class={'wb-calendar-swatch'+(cls?' '+cls:'')}/>)}
        </span>
      </div>
    </>;
  }
}

export function renderRecordCalendarBody(options:CalendarBodyOptions){
  const {host,focusedDate,...props}=options;
  new RecordCalendar(props).mount(host,focusedDate);
}

interface ChipOptions {key:string;text:string;count:number;icon?:string;named?:boolean;label?:string}

class SoloRail {
  private host?:HTMLElement;
  private saveError?:string;
  private saveBusy=false;
  private readonly saveInput=createRef<HTMLInputElement>();
  private readonly calendar:RecordCalendar;
  private readonly mountCalendar=(card:HTMLElement|null)=>{if(card){this.calendar.mount(card);return ()=>render(null,card);}};

  constructor(private readonly options:SoloRailOptions){
    const {counts,today,range,date,state}=options;
    const month=state.calendarMonth??(range==='day'&&date?date.slice(0,7):today.slice(0,7));
    this.calendar=new RecordCalendar({
      counts,today,selectedDate:range==='day'?date:undefined,focusKey:'rail-calendar-day',
      state:{month,mode:state.calendarMode,year:state.calendarYear??+month.slice(0,4)},
      onStateChange:(next,focusDate,selector)=>{
        state.calendarMonth=next.month;state.calendarMode=next.mode;state.calendarYear=next.year;
        this.calendar.paint(next,focusDate,selector);
      },
      onPickDate:picked=>{
        state.calendarMonth=picked.slice(0,7);state.calendarYear=+picked.slice(0,4);
        options.onPickDate(picked);
      },
      onDropTask:options.onDropTask,
      activeCrossDragTaskId:options.activeCrossDragTaskId,
    });
  }
  mount(host:HTMLElement){this.host=host;this.paint();return ()=>{this.host=undefined;render(null,host);};}
  private paint(){if(this.host)render(this.content(),this.host);}
  private focus(selector:string){this.host?.querySelector<HTMLElement>(selector)?.focus({preventScroll:true});}
  private readonly submitSave=()=>runAction(async()=>{
    if(this.saveBusy)return;
    const name=this.saveInput.current!.value.trim();
    if(!name){this.saveError='请填写筛选器名称';this.paint();this.focus('.wb-rail-save-input');return;}
    this.saveBusy=true;this.saveError=undefined;this.paint();
    try{await this.options.onSaveFilter(name);this.options.state.savingFilter=false;this.saveBusy=false;this.paint();}
    catch(caught){this.saveError=errorText(caught);this.saveBusy=false;this.paint();this.focus('.wb-rail-save-input');}
  });
  private content(){
    const {plugin,allRecords,facets,counts,range,text,tags,note,starred,link,kind,annKind,distill,state}=this.options;
    const hasFilter=range!=='all'||!!text.trim()||tags.length>0||!!note||starred||!!link||!!kind||!!distill;
    const starredCount=allRecords.filter(r=>r.starred).length;
    let webCount=0;let wikiCount=0;
    for(const r of allRecords){
      const presence=recordLinkPresence(r.text);
      if(presence.web)webCount++;
      if(presence.wiki)wikiCount++;
    }
    const saved=plugin.settings.savedRecordFilters;
    const canSave=hasFilter&&saved.length<MAX_SAVED_RECORD_FILTERS;
    const topics=recordTopics(allRecords,plugin.data);
    const showFacets=facets.annotation>0||facets.reply>0||facets.quote>0||facets.attachment>0||facets.task>0||facets.distilled>0||!!kind||!!distill;
    const reviewItems:[RecordReviewMode,string,string,string][]=[
      ['history','history',plugin.t('railReviewHistory'),plugin.t('reviewHistory')],
      ['random','shuffle',plugin.t('railReviewRandom'),plugin.t('reviewRandom')],
      ['vault','inbox',plugin.t('railReviewVault'),plugin.t('vaultReview')],
    ];
    const chip=(active:boolean,run:()=>unknown,{key,text,count,icon,named,label}:ChipOptions)=>(
      <button type="button" key={key} class={'wb-rail-chip'+(active?' is-active':'')} aria-pressed={active} aria-label={label} onClick={()=>runAction(run)}>
        {icon&&<Icon name={icon}/>}
        <span class={named?'wb-rail-chip-name':undefined}>{text}</span>
        <span class="wb-rail-chip-count">{String(count)}</span>
      </button>
    );
    const topic=(title:string,items:readonly [string,number][],limit:number,all:boolean,toggle:()=>void,collapse:string,expand:string,hint:string|undefined,render:(item:[string,number])=>VNode)=>(
      <div class="wb-rail-topic-sec">
        <div class="wb-rail-topic-head">
          <span class="wb-rail-card-title">{title}</span>
          {hint&&<span class="wb-rail-sec-hint">{hint}</span>}
        </div>
        <div class="wb-rail-chips">{(all?items:items.slice(0,limit)).map(render)}</div>
        {items.length>limit&&<button type="button" class="wb-text-button wb-rail-more" onClick={()=>{toggle();this.paint();}}>
          {all?collapse:expand.replace('{n}',String(items.length))}
        </button>}
      </div>
    );
    return <>
      <section class="wb-rail-card wb-rail-overview">
        <div class="wb-rail-card-head">
          <span class="wb-rail-card-title">{plugin.t('railOverview')}</span>
          <div class="wb-rail-card-actions">
            {hasFilter&&<button type="button" class="wb-text-button wb-rail-reset" data-wb-focus="rail-reset-filters" onClick={()=>runAction(this.options.onResetFilters)}>{plugin.t('railResetFilters')}</button>}
            <button type="button" class="wb-icon-button wb-rail-toggle" data-wb-focus="records-rail-toggle" aria-label={plugin.t('railCollapse')} {...tip(plugin.t('railCollapse'))} onClick={()=>runAction(this.options.onToggleCollapse)}><Icon name="panel-left-close"/></button>
          </div>
        </div>
        <div class="wb-rail-stats">
          <button type="button" class={'wb-rail-stat'+(range==='all'&&!starred&&!link&&!kind&&!distill&&!tags.length&&!note&&!text.trim()?' is-active':'')} onClick={()=>runAction(()=>this.options.onSelectRange('all'))}>
            <span class="wb-rail-stat-num">{String(allRecords.length)}</span><span class="wb-rail-stat-label">{plugin.t('railStatTotal')}</span>
          </button>
          <div class="wb-rail-stat is-static">
            <span class="wb-rail-stat-num">{String(counts.size)}</span><span class="wb-rail-stat-label">{plugin.t('railStatDays')}</span>
          </div>
          <button type="button" class={'wb-rail-stat'+(starred?' is-active':'')} aria-pressed={starred} onClick={()=>runAction(this.options.onToggleStarred)}>
            <span class="wb-rail-stat-num">{String(starredCount)}</span><span class="wb-rail-stat-label">{plugin.t('railStatStarred')}</span>
          </button>
        </div>
        <div class="wb-rail-reviews">
          {reviewItems.map(([mode,symbol,label,tipText])=>(
            <button type="button" key={mode} class="wb-rail-review-btn" {...tip(tipText)} onClick={()=>runAction(()=>this.options.onOpenReview(mode))}>
              <Icon name={symbol}/><span>{label}</span>
            </button>
          ))}
        </div>
      </section>
      <section class="wb-rail-card wb-rail-calendar" ref={this.mountCalendar}/>
      <section class="wb-rail-card wb-rail-filters">
        <div class="wb-rail-card-title">{plugin.t('railFiltersTitle')}</div>
        <div class="wb-rail-range-pills">
          {RECORD_RANGES.map(value=>{
            const active=range===value;
            return <button type="button" key={value} class={'wb-rail-range-btn'+(active?' is-active':'')} aria-pressed={active} onClick={()=>runAction(()=>this.options.onSelectRange(value))}>
              {plugin.resolvedLocale()==='zh'?RANGE_SHORT[value]:RANGE_EN[value]}
            </button>;
          })}
        </div>
        {starredCount>0||starred||webCount>0||link==='web'||wikiCount>0||link==='wiki'?(
          <div class="wb-rail-chips">
            {(starredCount>0||starred)&&chip(starred,this.options.onToggleStarred,{key:'star',icon:'star',text:plugin.t('starredOnly'),count:starredCount})}
            {(webCount>0||link==='web')&&chip(link==='web',()=>this.options.onSelectLink(link==='web'?undefined:'web'),{key:'web',icon:'link',text:plugin.t('recordLinkWeb'),count:webCount})}
            {(wikiCount>0||link==='wiki')&&chip(link==='wiki',()=>this.options.onSelectLink(link==='wiki'?undefined:'wiki'),{key:'wiki',icon:'file-text',text:plugin.t('recordLinkWiki'),count:wikiCount})}
          </div>
        ):null}
        {showFacets&&(
          <div class="wb-rail-facets">
            <div class="wb-rail-sub-title">{plugin.t('recordFacetTitle')}</div>
            <div class="wb-rail-chips">
              {(facets.annotation>0||kind==='annotation')&&chip(kind==='annotation',()=>this.options.onSelectKind(kind==='annotation'?undefined:'annotation'),{key:'kind:ann',icon:'quote',text:plugin.t('recordKindAnnotation'),count:facets.annotation})}
              {(facets.reply>0||kind==='reply')&&chip(kind==='reply',()=>this.options.onSelectKind(kind==='reply'?undefined:'reply'),{key:'kind:reply',icon:'message-square',text:plugin.t('recordKindReply'),count:facets.reply})}
              {(facets.quote>0||kind==='quote')&&chip(kind==='quote',()=>this.options.onSelectKind(kind==='quote'?undefined:'quote'),{key:'kind:quote',icon:'text-quote',text:plugin.t('recordKindQuote'),count:facets.quote})}
              {(facets.attachment>0||kind==='attachment')&&chip(kind==='attachment',()=>this.options.onSelectKind(kind==='attachment'?undefined:'attachment'),{key:'kind:att',icon:'paperclip',text:plugin.t('recordKindAttachment'),count:facets.attachment})}
              {(facets.task>0||kind==='task'||kind==='task-open')&&chip(kind==='task'||kind==='task-open',()=>this.options.onSelectKind(kind==='task'||kind==='task-open'?undefined:'task'),{key:'kind:task',icon:'list-checks',text:plugin.t('recordKindTask'),count:facets.task})}
              {(facets.distilled>0||!!distill)&&<>
                {chip(distill==='undistilled',()=>this.options.onSelectDistill(distill==='undistilled'?undefined:'undistilled'),{key:'distill:no',icon:'circle-dashed',text:plugin.t('recordDistillUndistilled'),count:facets.undistilled})}
                {chip(distill==='distilled',()=>this.options.onSelectDistill(distill==='distilled'?undefined:'distilled'),{key:'distill:yes',icon:'sparkles',text:plugin.t('recordDistillDistilled'),count:facets.distilled})}
              </>}
            </div>
            {kind==='annotation'&&(
              <div class="wb-rail-chips wb-rail-subchips">
                {chip(!annKind,()=>this.options.onSelectAnnKind(undefined),{key:'ann:all',text:plugin.t('recordAnnKindAll'),count:facets.annotation})}
                {ANNOTATION_KINDS.map(k=>facets.annKinds[k]>0||annKind===k?chip(annKind===k,()=>this.options.onSelectAnnKind(annKind===k?undefined:k),{key:'ann:'+k,text:annotationKindLabel(plugin,k),count:facets.annKinds[k]}):null)}
                {(facets.annKinds.none>0||annKind==='none')&&chip(annKind==='none',()=>this.options.onSelectAnnKind(annKind==='none'?undefined:'none'),{key:'ann:none',text:plugin.t('recordAnnKindNone'),count:facets.annKinds.none})}
              </div>
            )}
            {(kind==='task'||kind==='task-open')&&(facets.taskOpen>0||kind==='task-open')&&(
              <div class="wb-rail-chips wb-rail-subchips">
                {chip(kind==='task-open',()=>this.options.onSelectKind(kind==='task-open'?'task':'task-open'),{key:'kind:task-open',text:plugin.t('recordKindTaskOpen'),count:facets.taskOpen})}
              </div>
            )}
          </div>
        )}
        {saved.length>0||canSave?(
          <div class="wb-rail-saved">
            {saved.length>0&&<>
              <div class="wb-rail-sub-title">{plugin.t('railSavedTitle')}</div>
              <div class="wb-rail-filter-list">
                {saved.map(filter=>state.confirmDelete===filter.name?(
                  <div class="wb-rail-filter-row" key={filter.name}>
                    <span class="wb-rail-confirm-text">{'删除「'+filter.name+'」？'}</span>
                    <button type="button" class="wb-rail-confirm-del" onClick={()=>runAction(()=>{state.confirmDelete='';return this.options.onRemoveFilter(filter.name);})}>删除</button>
                    <button type="button" class="wb-text-button" onClick={()=>{state.confirmDelete='';this.paint();}}>取消</button>
                  </div>
                ):(
                  <div class="wb-rail-filter-row" key={filter.name}>
                    <button type="button" class="wb-rail-filter-apply" disabled={!!filter.note&&!plugin.data.allowed(filter.note)}
                      {...(filter.note&&!plugin.data.allowed(filter.note)?tip('原笔记已不在允许访问范围内'):{})} onClick={()=>runAction(()=>this.options.onApplySaved(filter))}>
                      <Icon name="bookmark"/><span class="wb-rail-filter-name">{filter.name}</span>
                    </button>
                    <button type="button" class="wb-rail-filter-del" aria-label={'删除筛选器 '+filter.name} onClick={()=>{state.confirmDelete=filter.name;this.paint();this.focus('.wb-rail-confirm-del');}}><Icon name="x"/></button>
                  </div>
                ))}
              </div>
            </>}
            {canSave&&(state.savingFilter?(
              <>
                <div class="wb-rail-save-form">
                  <input ref={this.saveInput} class="wb-rail-save-input" type="text" maxLength={36} placeholder={plugin.t('railSavePlaceholder')} aria-label={plugin.t('railSaveCurrent')} disabled={this.saveBusy}
                    onKeyDown={event=>{
                      if(event.isComposing)return;
                      if(event.key==='Enter'){event.preventDefault();this.submitSave();}
                      else if(event.key==='Escape'){event.preventDefault();state.savingFilter=false;this.paint();}
                    }}/>
                  <button type="button" class="wb-rail-save-ok" disabled={this.saveBusy} onClick={this.submitSave}>保存</button>
                  <button type="button" class="wb-icon-button wb-rail-save-cancel" aria-label="取消保存筛选器" onClick={()=>{state.savingFilter=false;this.paint();}}><Icon name="x"/></button>
                </div>
                <div class="wb-rail-save-error" hidden={!this.saveError}>{this.saveError}</div>
              </>
            ):(
              <button type="button" class="wb-rail-save-trigger" onClick={()=>{state.savingFilter=true;this.paint();this.focus('.wb-rail-save-input');}}>
                <Icon name="plus"/><span>{plugin.t('railSaveCurrent')}</span>
              </button>
            ))}
          </div>
        ):null}
      </section>
      <section class="wb-rail-card wb-rail-topics">
        {!topics.tags.length&&!topics.notes.length?<p class="wb-rail-empty">{plugin.t('railTopicsEmpty')}</p>:<>
          {topics.tags.length>0&&topic('高频标签',topics.tags,RAIL_TAG_LIMIT,state.allTags,()=>{state.allTags=!state.allTags;},plugin.t('railCollapseTags'),plugin.t('railExpandTags'),tags.length?'已选 '+tags.length:undefined,
            ([tag,count])=>chip(tags.includes(tag),()=>this.options.onSelectTag(tag),{key:tag,text:tag,count,named:true,label:tag+'（'+count+' 条）'}))}
          {topics.notes.length>0&&topic('高频提及笔记',topics.notes,RAIL_NOTE_LIMIT,state.allNotes,()=>{state.allNotes=!state.allNotes;},plugin.t('railCollapseNotes'),plugin.t('railExpandNotes'),undefined,
            ([path,count])=>{
              const full=path.replace(/\.md$/i,'');
              return chip(note===path,()=>this.options.onSelectNote(path),{key:path,icon:'file-text',text:full.split('/').pop()||full,count,named:true,label:full});
            })}
        </>}
      </section>
    </>;
  }
}

export function mountSoloRecordsRail(rail:HTMLElement,options:SoloRailOptions){
  return new SoloRail(options).mount(rail);
}
