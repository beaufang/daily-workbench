import { setTooltip } from 'obsidian';
import type HomePlugin from '../main';
import { recordLinkPresence, type RecordLinkFilter } from '../markdown-tokens';
import { calendarGrid, shiftMonth } from '../record-calendar';
import type { RecordEntry } from '../record-service';
import { recordTopics } from '../record-topics';
import { MAX_SAVED_RECORD_FILTERS, RECORD_RANGES, type RecordRange, type SavedRecordFilter } from '../settings';
import { button, errorText, icon, node } from './dom';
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

export function renderRecordCalendarBody(options:CalendarBodyOptions){
 const {host,counts,today,selectedDate,focusKey,focusedDate,state,onStateChange,onPickDate,onDropTask,activeCrossDragTaskId}=options;
 const month=state.month;
 const [year,monthNumber]=[+month.slice(0,4),+month.slice(5,7)];
 const head=node('div',host,'wb-calendar-head');
 if(state.mode==='days'){
  const previous=button(head,'',()=>{
   const nextMonth=shiftMonth(month,-1);
   onStateChange({month:nextMonth,mode:'days',year:+nextMonth.slice(0,4)},undefined,'[aria-label="上个月"]');
  },'wb-icon-button wb-calendar-nav');
  icon(previous,'chevron-left');previous.setAttribute('aria-label','上个月');
  const ym=button(head,'',()=>{
   onStateChange({month,mode:'months',year},undefined,'.wb-calendar-ym');
  },'wb-calendar-ym');
  node('span',ym,'wb-calendar-title',year+'年'+monthNumber+'月');
  icon(ym,'chevron-down');ym.setAttribute('aria-label','切换年份和月份');
  const next=button(head,'',()=>{
   const nextMonth=shiftMonth(month,1);
   onStateChange({month:nextMonth,mode:'days',year:+nextMonth.slice(0,4)},undefined,'[aria-label="下个月"]');
  },'wb-icon-button wb-calendar-nav');
  icon(next,'chevron-right');next.setAttribute('aria-label','下个月');
  const back=button(head,'回到本月',()=>{
   const thisMonth=today.slice(0,7);
   onStateChange({month:thisMonth,mode:'days',year:+today.slice(0,4)},undefined,'[aria-label="回到本月"]');
  },'wb-text-button wb-calendar-today');
  back.setAttribute('aria-label','回到本月');
  const grid=node('div',host,'wb-calendar-grid');
  for(const name of '一二三四五六日')node('span',grid,'wb-calendar-weekday',name);
  const cells=calendarGrid(year,monthNumber);
  const focusDate=focusedDate??(cells.some(cell=>cell.date===selectedDate)?selectedDate:cells.some(cell=>cell.date===today)?today:month+'-01');
  for(const cell of cells){
   const count=counts.get(cell.date)||0;
   const label=+cell.date.slice(5,7)+'月'+(+cell.date.slice(8))+'日'+(count?'，'+count+' 条记录':'，无记录');
   const heat=recordHeatLevel(count);
   const day=button(grid,'',()=>onPickDate(cell.date),'wb-calendar-day'+(heat?' '+heat:''));
   day.textContent=String(+cell.date.slice(8));
   day.setAttribute('aria-label',label);
   day.dataset.date=cell.date;
   day.tabIndex=cell.date===focusDate?0:-1;
   if(cell.date===focusDate)day.dataset.wbFocus=focusKey;
   day.setAttribute('aria-pressed',String(cell.date===selectedDate));
   if(cell.outside)day.classList.add('is-outside');
   if(cell.date===today){day.classList.add('is-today');day.setAttribute('aria-current','date');}
   if(selectedDate===cell.date)day.classList.add('is-active');
   if(onDropTask){
    day.addEventListener('dragover',event=>{
     const types=Array.from(event.dataTransfer?.types??[]);
     if(!types.includes('application/x-wb-task')&&!activeCrossDragTaskId?.())return;
     event.preventDefault();day.classList.add('is-drop-target');
    });
    day.addEventListener('dragleave',()=>day.classList.remove('is-drop-target'));
    day.addEventListener('drop',event=>{
     day.classList.remove('is-drop-target');
     const taskId=event.dataTransfer?.getData('application/x-wb-task')||activeCrossDragTaskId?.()||'';
     if(!taskId)return;
     event.preventDefault();
     onDropTask(taskId,cell.date);
    });
   }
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
    onStateChange({month:nextMonth,mode:'days',year:+nextMonth.slice(0,4)},target,'.wb-calendar-day[tabindex="0"]');
    return;
   }
   if(event.shiftKey)return;
   const index=cells.findIndex(cell=>cell.date===date);
   const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:event.key==='Home'?-(index%7):event.key==='End'?6-index%7:undefined;
   if(delta===undefined)return;event.preventDefault();event.stopPropagation();
   const [y,m,d]=date.split('-').map(Number);const target=new Date(Date.UTC(y,m-1,d+delta,12)).toISOString().slice(0,10);
   const match=grid.querySelector<HTMLButtonElement>('[data-date="'+target+'"]');
   if(match){
    for(const day of Array.from(grid.querySelectorAll<HTMLElement>('.wb-calendar-day')))day.tabIndex=day===match?0:-1;
    match.focus({preventScroll:true});
   }else{
    onStateChange({month:target.slice(0,7),mode:'days',year:+target.slice(0,4)},target,'.wb-calendar-day[tabindex="0"]');
   }
  });
 }else{
  const activeYear=state.year;
  const prevYear=button(head,'',()=>{
   onStateChange({month,mode:'months',year:activeYear-1},undefined,'[aria-label="上一年"]');
  },'wb-icon-button wb-calendar-nav');
  icon(prevYear,'chevron-left');prevYear.setAttribute('aria-label','上一年');
  const ym=button(head,'',()=>{
   onStateChange({month,mode:'days',year:activeYear},undefined,'.wb-calendar-ym');
  },'wb-calendar-ym is-open');
  node('span',ym,'wb-calendar-title',activeYear+'年');
  icon(ym,'chevron-up');ym.setAttribute('aria-label','返回日期网格');
  const nextYear=button(head,'',()=>{
   onStateChange({month,mode:'months',year:activeYear+1},undefined,'[aria-label="下一年"]');
  },'wb-icon-button wb-calendar-nav');
  icon(nextYear,'chevron-right');nextYear.setAttribute('aria-label','下一年');
  const thisYear=button(head,'今年',()=>{
   onStateChange({month,mode:'months',year:+today.slice(0,4)});
  },'wb-text-button wb-calendar-today');
  thisYear.setAttribute('aria-label','回到今年');
  const months=node('div',host,'wb-calendar-months');
  months.setAttribute('role','group');months.setAttribute('aria-label',activeYear+'年月份');
  const monthCounts=new Map<string,number>();
  for(const [d,c] of counts)monthCounts.set(d.slice(0,7),(monthCounts.get(d.slice(0,7))??0)+c);
  const todayMonth=today.slice(0,7);
  for(let m=1;m<=12;m++){
   const key=activeYear+'-'+String(m).padStart(2,'0');
   const c=monthCounts.get(key)??0;
   const cell=button(months,'',()=>{
    onStateChange({month:key,mode:'days',year:activeYear},key===todayMonth?today:key+'-01','.wb-calendar-day[tabindex="0"]');
   },'wb-calendar-month'+(key===month?' is-active':'')+(key===todayMonth?' is-today':'')+(c?' has-note':''));
   node('span',cell,'',m+'月');
   if(c){const dot=node('i',cell,'wb-daily-dot');dot.setAttribute('aria-hidden','true');}
   cell.dataset.month=key;
   cell.setAttribute('aria-label',`${activeYear}年${m}月${c?'，'+c+' 条记录':''}`);
  }
 }
 const legend=node('div',host,'wb-calendar-legend');
 node('span',legend,'','记录密度');
 const scale=node('span',legend,'wb-calendar-scale');
 for(const cls of ['','is-heat-1','is-heat-2','is-heat-3','is-heat-4'])node('i',scale,'wb-calendar-swatch'+(cls?' '+cls:''));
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
 counts:Map<string,number>;
 today:string;
 range:RecordRange;
 date?:string;
 text:string;
 tags:readonly string[];
 note?:string;
 starred:boolean;
 link?:RecordLinkFilter;
 state:SoloRailState;
 onToggleCollapse:()=>void;
 onResetFilters:()=>void;
 onSelectRange:(range:typeof RECORD_RANGES[number])=>void;
 onToggleStarred:()=>void;
 onSelectLink:(kind:RecordLinkFilter|undefined)=>void;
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

export function renderSoloRecordsRail(host:HTMLElement,options:SoloRailOptions){
 const {plugin,allRecords,counts,today,range,date,text,tags,note,starred,link,state}=options;
 const rail=node('aside',host,'wb-records-rail');
 rail.setAttribute('aria-label',plugin.t('railAria'));

 const hasFilter=range!=='all'||!!text.trim()||tags.length>0||!!note||starred||!!link;
 const starredCount=allRecords.filter(r=>r.starred).length;
 let webCount=0;let wikiCount=0;
 for(const r of allRecords){
  const presence=recordLinkPresence(r.text);
  if(presence.web)webCount++;
  if(presence.wiki)wikiCount++;
 }

 const overviewCard=node('section',rail,'wb-rail-card wb-rail-overview');
 const ovHead=node('div',overviewCard,'wb-rail-card-head');
 node('span',ovHead,'wb-rail-card-title',plugin.t('railOverview'));
 const ovActions=node('div',ovHead,'wb-rail-card-actions');
 if(hasFilter){
  const reset=button(ovActions,plugin.t('railResetFilters'),options.onResetFilters,'wb-text-button wb-rail-reset');
  reset.dataset.wbFocus='rail-reset-filters';
 }
 const collapse=button(ovActions,'',options.onToggleCollapse,'wb-icon-button wb-rail-toggle');
 icon(collapse,'panel-left-close');
 collapse.dataset.wbFocus='records-rail-toggle';
 collapse.setAttribute('aria-label',plugin.t('railCollapse'));
 setTooltip(collapse,plugin.t('railCollapse'));

 const stats=node('div',overviewCard,'wb-rail-stats');
 const totalStat=button(stats,'',()=>options.onSelectRange('all'),'wb-rail-stat'+(range==='all'&&!starred&&!link&&!tags.length&&!note&&!text.trim()?' is-active':''));
 node('strong',totalStat,'wb-rail-stat-num',String(allRecords.length));
 node('span',totalStat,'wb-rail-stat-label',plugin.t('railStatTotal'));

 const daysStat=node('div',stats,'wb-rail-stat is-static');
 node('strong',daysStat,'wb-rail-stat-num',String(counts.size));
 node('span',daysStat,'wb-rail-stat-label',plugin.t('railStatDays'));

 const starStat=button(stats,'',options.onToggleStarred,'wb-rail-stat'+(starred?' is-active':''));
 starStat.setAttribute('aria-pressed',String(starred));
 node('strong',starStat,'wb-rail-stat-num',String(starredCount));
 node('span',starStat,'wb-rail-stat-label',plugin.t('railStatStarred'));

 const reviews=node('div',overviewCard,'wb-rail-reviews');
 const reviewItems:[RecordReviewMode,string,string,string][]=[
  ['history','history',plugin.t('railReviewHistory'),plugin.t('reviewHistory')],
  ['random','shuffle',plugin.t('railReviewRandom'),plugin.t('reviewRandom')],
  ['vault','inbox',plugin.t('railReviewVault'),plugin.t('vaultReview')],
 ];
 for(const [mode,sym,label,tip] of reviewItems){
  const btn=button(reviews,'',()=>options.onOpenReview(mode),'wb-rail-review-btn');
  icon(btn,sym);
  node('span',btn,'',label);
  setTooltip(btn,tip);
 }

 const calCard=node('section',rail,'wb-rail-card wb-rail-calendar');
 const paintCalendar=(focusedDate?:string,focusSelector?:string)=>{
  calCard.replaceChildren();
  const activeMonth=state.calendarMonth??(range==='day'&&date?date.slice(0,7):today.slice(0,7));
  const activeYear=state.calendarYear??+activeMonth.slice(0,4);
  renderRecordCalendarBody({
   host:calCard,
   counts,
   today,
   selectedDate:range==='day'?date:undefined,
   focusKey:'rail-calendar-day',
   focusedDate,
   state:{month:activeMonth,mode:state.calendarMode,year:activeYear},
   onStateChange:(next,nextFocusDate,nextSelector)=>{
    state.calendarMonth=next.month;
    state.calendarMode=next.mode;
    state.calendarYear=next.year;
    paintCalendar(nextFocusDate,nextSelector);
   },
   onPickDate:picked=>{
    state.calendarMonth=picked.slice(0,7);
    state.calendarYear=+picked.slice(0,4);
    options.onPickDate(picked);
   },
   onDropTask:options.onDropTask,
   activeCrossDragTaskId:options.activeCrossDragTaskId,
  });
  if(focusSelector)calCard.querySelector<HTMLElement>(focusSelector)?.focus({preventScroll:true});
 };
 paintCalendar();

 const filterCard=node('section',rail,'wb-rail-card wb-rail-filters');
 node('div',filterCard,'wb-rail-card-title',plugin.t('railFiltersTitle'));
 const rangeRow=node('div',filterCard,'wb-rail-range-pills');
 const rangeShort:Record<typeof RECORD_RANGES[number],string>={all:'全部',today:'今天',week:'7天',month:'30天'};
 for(const value of RECORD_RANGES){
  const active=range===value;
  const label=plugin.resolvedLocale()==='zh'?rangeShort[value]:value==='all'?'All':value==='today'?'Today':value==='week'?'7d':'30d';
  const btn=button(rangeRow,label,()=>options.onSelectRange(value),'wb-rail-range-btn'+(active?' is-active':''));
  btn.setAttribute('aria-pressed',String(active));
 }
 if(starredCount>0||starred||webCount>0||link==='web'||wikiCount>0||link==='wiki'){
  const chips=node('div',filterCard,'wb-rail-chips');
  if(starredCount>0||starred){
   const chip=button(chips,'',options.onToggleStarred,'wb-rail-chip'+(starred?' is-active':''));
   chip.setAttribute('aria-pressed',String(starred));
   icon(chip,'star');
   node('span',chip,'',plugin.t('starredOnly'));
   node('span',chip,'wb-rail-chip-count',String(starredCount));
  }
  if(webCount>0||link==='web'){
   const active=link==='web';
   const chip=button(chips,'',()=>options.onSelectLink(active?undefined:'web'),'wb-rail-chip'+(active?' is-active':''));
   chip.setAttribute('aria-pressed',String(active));
   icon(chip,'link');
   node('span',chip,'',plugin.t('recordLinkWeb'));
   node('span',chip,'wb-rail-chip-count',String(webCount));
  }
  if(wikiCount>0||link==='wiki'){
   const active=link==='wiki';
   const chip=button(chips,'',()=>options.onSelectLink(active?undefined:'wiki'),'wb-rail-chip'+(active?' is-active':''));
   chip.setAttribute('aria-pressed',String(active));
   icon(chip,'file-text');
   node('span',chip,'',plugin.t('recordLinkWiki'));
   node('span',chip,'wb-rail-chip-count',String(wikiCount));
  }
 }

 const saved=plugin.settings.savedRecordFilters;
 if(saved.length||(hasFilter&&saved.length<MAX_SAVED_RECORD_FILTERS)){
  const savedBox=node('div',filterCard,'wb-rail-saved');
  const paintSaved=()=>{
   savedBox.replaceChildren();
   if(saved.length){
    node('div',savedBox,'wb-rail-sub-title',plugin.t('railSavedTitle'));
    const list=node('div',savedBox,'wb-rail-filter-list');
    for(const filter of saved){
     const row=node('div',list,'wb-rail-filter-row');
     if(state.confirmDelete===filter.name){
      node('span',row,'wb-rail-confirm-text','删除「'+filter.name+'」？');
      const ok=button(row,'删除',()=>{state.confirmDelete='';void options.onRemoveFilter(filter.name);},'wb-rail-confirm-del');
      button(row,'取消',()=>{state.confirmDelete='';paintSaved();},'wb-text-button');
      ok.focus({preventScroll:true});
      continue;
     }
     const missing=!!filter.note&&!plugin.data.allowed(filter.note);
     const apply=button(row,'',()=>options.onApplySaved(filter),'wb-rail-filter-apply');
     apply.disabled=missing;
     icon(apply,'bookmark');
     node('span',apply,'wb-rail-filter-name',filter.name);
     if(missing)setTooltip(apply,'原笔记已不在允许访问范围内');
     const del=button(row,'',()=>{state.confirmDelete=filter.name;paintSaved();},'wb-rail-filter-del');
     icon(del,'x');del.setAttribute('aria-label','删除筛选器 '+filter.name);
    }
   }
   if(hasFilter&&saved.length<MAX_SAVED_RECORD_FILTERS){
    if(state.savingFilter){
     const form=node('div',savedBox,'wb-rail-save-form');
     const input=node('input',form,'wb-rail-save-input');
     input.type='text';input.maxLength=36;
     input.placeholder=plugin.t('railSavePlaceholder');
     input.setAttribute('aria-label',plugin.t('railSaveCurrent'));
     const err=node('div',savedBox,'wb-rail-save-error');
     err.hidden=true;
     let busy=false;
     const ok=button(form,'保存',async()=>{
      if(busy)return;
      const name=input.value.trim();
      if(!name){err.textContent='请填写筛选器名称';err.hidden=false;input.focus();return;}
      busy=true;ok.disabled=true;input.disabled=true;
      try{
       await options.onSaveFilter(name);
       state.savingFilter=false;
      }catch(caught){
       err.textContent=errorText(caught);err.hidden=false;
       busy=false;ok.disabled=false;input.disabled=false;input.focus();
      }
     },'wb-rail-save-ok');
     const cancel=button(form,'',()=>{state.savingFilter=false;paintSaved();},'wb-icon-button wb-rail-save-cancel');
     icon(cancel,'x');cancel.setAttribute('aria-label','取消保存筛选器');
     input.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='Enter'){event.preventDefault();ok.click();}
      else if(event.key==='Escape'){event.preventDefault();state.savingFilter=false;paintSaved();}
     });
     input.focus({preventScroll:true});
    }else{
     const addBtn=button(savedBox,'',()=>{state.savingFilter=true;paintSaved();},'wb-rail-save-trigger');
     icon(addBtn,'plus');
     node('span',addBtn,'',plugin.t('railSaveCurrent'));
    }
   }
  };
  paintSaved();
 }

 const topicsCard=node('section',rail,'wb-rail-card wb-rail-topics');
 const topics=recordTopics(allRecords,plugin.data);
 const paintTags=()=>{
  if(!topics.tags.length)return;
  const sec=node('div',topicsCard,'wb-rail-topic-sec');
  const head=node('div',sec,'wb-rail-topic-head');
  node('span',head,'wb-rail-card-title','高频标签');
  if(tags.length)node('span',head,'wb-rail-sec-hint','已选 '+tags.length);
  const grid=node('div',sec,'wb-rail-chips');
  const paintList=()=>{
   grid.replaceChildren();
   const shown=state.allTags?topics.tags:topics.tags.slice(0,RAIL_TAG_LIMIT);
   for(const [tag,count] of shown){
    const pressed=tags.includes(tag);
    const chip=button(grid,'',()=>options.onSelectTag(tag),'wb-rail-chip'+(pressed?' is-active':''));
    chip.setAttribute('aria-pressed',String(pressed));
    chip.setAttribute('aria-label',tag+'（'+count+' 条）');
    node('span',chip,'wb-rail-chip-name',tag);
    node('span',chip,'wb-rail-chip-count',String(count));
   }
  };
  paintList();
  if(topics.tags.length>RAIL_TAG_LIMIT){
   const more=button(sec,'',()=>{
    state.allTags=!state.allTags;
    more.textContent=state.allTags?plugin.t('railCollapseTags'):plugin.t('railExpandTags').replace('{n}',String(topics.tags.length));
    paintList();
   },'wb-text-button wb-rail-more');
   more.textContent=state.allTags?plugin.t('railCollapseTags'):plugin.t('railExpandTags').replace('{n}',String(topics.tags.length));
  }
 };
 const paintNotes=()=>{
  if(!topics.notes.length)return;
  const sec=node('div',topicsCard,'wb-rail-topic-sec');
  const head=node('div',sec,'wb-rail-topic-head');
  node('span',head,'wb-rail-card-title','高频提及笔记');
  const grid=node('div',sec,'wb-rail-chips');
  const paintList=()=>{
   grid.replaceChildren();
   const shown=state.allNotes?topics.notes:topics.notes.slice(0,RAIL_NOTE_LIMIT);
   for(const [path,count] of shown){
    const full=path.replace(/\.md$/i,'');
    const short=full.split('/').pop()||full;
    const pressed=note===path;
    const chip=button(grid,'',()=>options.onSelectNote(path),'wb-rail-chip'+(pressed?' is-active':''));
    chip.setAttribute('aria-pressed',String(pressed));
    chip.setAttribute('aria-label',full);
    icon(chip,'file-text');
    node('span',chip,'wb-rail-chip-name',short);
    node('span',chip,'wb-rail-chip-count',String(count));
   }
  };
  paintList();
  if(topics.notes.length>RAIL_NOTE_LIMIT){
   const more=button(sec,'',()=>{
    state.allNotes=!state.allNotes;
    more.textContent=state.allNotes?plugin.t('railCollapseNotes'):plugin.t('railExpandNotes').replace('{n}',String(topics.notes.length));
    paintList();
   },'wb-text-button wb-rail-more');
   more.textContent=state.allNotes?plugin.t('railCollapseNotes'):plugin.t('railExpandNotes').replace('{n}',String(topics.notes.length));
  }
 };
 if(!topics.tags.length&&!topics.notes.length){
  node('p',topicsCard,'wb-rail-empty',plugin.t('railTopicsEmpty'));
 }else if(!topics.tags.length&&topics.notes.length){
  paintNotes();paintTags();
 }else{
  paintTags();paintNotes();
 }
}
