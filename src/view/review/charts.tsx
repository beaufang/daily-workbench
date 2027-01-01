import { setTooltip } from 'obsidian';
import type HomePlugin from '../../main';
import { formatSpentDuration } from '../../workbench/metadata';
import type { PeriodSummary } from '../../workbench/period-review';
import { Icon } from '../modal';

interface Props {plugin:HomePlugin;summary:PeriodSummary;openMonth?:(anchor:string)=>void}

function noteName(path:string){return path.replace(/\.md$/i,'').split('/').pop();}

export function PeriodStats({plugin,summary:s}:Props){
 const locale=plugin.resolvedLocale();
 const t=plugin.t.bind(plugin);
 const week=s.period==='week';
 const year=s.period==='year';
 const kpi=(label:string,value:string|number,sub?:string)=><div class="wb-period-kpi">
  <span class="wb-period-kpi-label">{label}</span><span class="wb-period-kpi-val">{value}</span>
  {sub&&<span class="wb-period-kpi-sub">{sub}</span>}
 </div>;
 const spent=t(year?'reviewYearFocus':'reviewFocusLabel').replace('{duration}',formatSpentDuration(s.spentMinutes,locale)).replace('{days}',String(s.spentDays));
 return <>
  {year&&<div class="wb-period-kpi-grid">
   {kpi(t('periodYearRecords'),s.recordCount,s.starredCount?'星标 '+s.starredCount:undefined)}
   {kpi(t('periodYearActiveDays'),s.activeDays,'/ '+s.totalElapsedDays+' 天')}
   {kpi(t('periodYearCompleted'),s.completed.length,'新增 '+s.createdCount)}
   {kpi(t('periodYearLongestStreak'),s.longestActiveWeekStreak+' 周',s.longestActiveDayStreak+' 天')}
  </div>}
  {(!year||s.spentMinutes>0)&&<div class="wb-review-stats">
   {!year&&<>
    <span class={'wb-review-stat'+(s.completed.length?' is-accent':'')}>{'完成 '+s.completed.length+' 项'}</span>
    <span class="wb-review-stat">{'新增 '+s.createdCount+' 项'}</span>
    <span class="wb-review-stat">{'记录 '+s.recordCount+' 条'+(week?'（活跃 '+s.activeDays+' 天）':'')}</span>
    {!week&&<span class="wb-review-stat">{'活跃 '+s.activeDays+'/'+s.totalElapsedDays+' 天'}</span>}
   </>}
   {s.spentMinutes>0&&<span class="wb-review-stat is-accent" data-wb-focus="review-period-spent">{spent}</span>}
   {week&&s.stale.length>0&&<span class="wb-review-stat">{'静置 '+s.stale.length+' 项'}</span>}
   {s.period==='month'&&s.starredCount>0&&<span class="wb-review-stat">{'星标 '+s.starredCount+' 条'}</span>}
  </div>}
  {s.spentBySource.length>0&&<div class="wb-weekly-chips" data-wb-focus="review-spent-breakdown">
   <span class="wb-hint">{t('reviewFocusBreakdown')}</span>
   {s.spentBySource.slice(0,6).map(bucket=><span class="wb-chip" key={bucket.kind+bucket.label}>
    {bucket.kind==='goal'&&<Icon name="target"/>}<span>{bucket.label+' · '+formatSpentDuration(bucket.minutes,locale,true)}</span>
   </span>)}
  </div>}
  {s.completedByList.length>0&&<div class="wb-weekly-chips">
   <span class="wb-hint">清单分布：</span>
   {s.completedByList.map(([list,count])=><span key={list} class="wb-chip">{list+' · '+count}</span>)}
  </div>}
  {!!(s.topNotes.length||s.topTags.length)&&<div class="wb-weekly-chips wb-weekly-topics">
   <span class="wb-hint">高频主题：</span>
   {s.topNotes.map(([path,n])=><span key={path} class="wb-chip wb-chip-note"><Icon name="file-text"/><span>{noteName(path)+' · '+n}</span></span>)}
   {s.topTags.map(([tag,n])=><span key={tag} class="wb-chip wb-chip-tag">{tag+' · '+n}</span>)}
  </div>}
 </>;
}

export function PeriodCharts({plugin,summary:s,openMonth}:Props){
 const locale=plugin.resolvedLocale();
 const t=plugin.t.bind(plugin);
 const month=s.period==='month';
 const Cell=month?'div':'span';
 const cls=month?'wb-period-cal-cell':'wb-period-heat-cell';
 const lead=(new Date(s.from+'T00:00:00Z').getUTCDay()+6)%7;
 const grid=<>
  {Array.from({length:lead},(_,i)=><Cell key={i} class={cls+' is-pad'}/>)}
  {s.heatmap.map(cell=>{
   const spent=cell.spent?' · 专注 '+formatSpentDuration(cell.spent,locale):'';
   const label=cell.date+' · 记录 '+cell.records+' 条 · 完成 '+cell.completed+' 项'+spent;
   return <Cell key={cell.date} class={cls+(cell.future?' is-future':cell.level?' is-heat-'+cell.level:'')} data-date={cell.date}
    ref={(el:HTMLElement|null)=>{if(el&&!cell.future)setTooltip(el,label);}}>
    {month&&<span class="wb-period-cal-num">{+cell.date.slice(8,10)}</span>}
   </Cell>;
  })}
 </>;
 if(month)return <section class="wb-review-section wb-review-panel">
  <h3>{t('periodMonthCalendarTitle')}</h3>
  <div class="wb-period-month-cal">
   {(locale==='zh'?[...'一二三四五六日']:['Mon','Tue','Wed','Thu','Fri','Sat','Sun']).map(day=><div key={day} class="wb-period-cal-head">{day}</div>)}
   {grid}
  </div>
 </section>;
 const monthNames=locale==='zh'
  ?['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月']
  :['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const heatMonths:{month:number;col:number;label:string}[]=[];
 s.heatmap.forEach((cell,index)=>{
  if(cell.date.endsWith('-01')){
   const m=Number(cell.date.slice(5,7));
   const col=Math.floor((lead+index)/7)+1;
   heatMonths.push({month:m,col,label:monthNames[m-1]??String(m)});
  }
 });
 const max=Math.max(1,...s.monthlyBreakdown.map(m=>m.records+m.completed));
 const limitMonth=s.to.slice(0,7);
 return <>
  <section class="wb-review-section wb-review-panel">
   <div class="wb-review-sec-head">
    <h3>{t('periodYearHeatmapTitle')}</h3>
    <div class="wb-period-heat-legend">
     <span class="wb-hint">{locale==='zh'?'少':'Less'}</span>
     {[0,1,2,3,4].map(n=><i key={n} class={'wb-calendar-swatch'+(n?' is-heat-'+n:'')}/>)}
     <span class="wb-hint">{locale==='zh'?'多':'More'}</span>
    </div>
   </div>
   <div class="wb-period-year-heat">
    {heatMonths.length>0&&<div class="wb-period-heat-months" aria-hidden="true">
     {heatMonths.map(item=><span key={item.month} class="wb-period-heat-month" style={{gridColumn:`${item.col} / span 4`}}>{item.label}</span>)}
    </div>}
    <div class="wb-period-heat-grid">{grid}</div>
   </div>
  </section>
  <section class="wb-review-section wb-review-panel">
   <h3>{t('periodYearMonthRhythm')}</h3>
   <div class="wb-period-month-bars">{s.monthlyBreakdown.map(bucket=>{
    const total=bucket.records+bucket.completed;
    const futureMonth=bucket.month>limitMonth;
    const label=bucket.month+' · 记录 '+bucket.records+' 条 · 完成 '+bucket.completed+' 项 · 活跃 '+bucket.activeDays+' 天';
    const tipText=futureMonth?label:label+' · '+t('periodDrillMonth').replace('{month}',bucket.month);
    return <button type="button" key={bucket.month} class={'wb-period-bar-col'+(futureMonth?' is-future':'')}
     disabled={futureMonth||!openMonth} aria-label={label} ref={el=>{if(el)setTooltip(el,tipText);}}
     onClick={()=>{if(!futureMonth)openMonth?.(bucket.month+'-01');}}>
     <div class="wb-period-bar-track"><div class={'wb-period-bar-fill'+(total?' is-active':'')} style={{height:(total?Math.max(6,Math.round(total/max*100)):0)+'%'}}/></div>
     <span class="wb-period-bar-label">{bucket.monthIndex}</span>
    </button>;
   })}</div>
  </section>
  {s.topicEvolution.some(q=>q.recordCount>0)&&<section class="wb-review-section wb-review-panel">
   <h3>{t('periodYearQuarterTopics')}</h3>
   <div class="wb-period-quarters">{s.topicEvolution.map(q=><div key={q.label} class="wb-period-quarter">
    <div class="wb-period-quarter-head"><span class="wb-label">{q.label}</span><span class="wb-hint">{q.recordCount+' 条'}</span></div>
    {q.notes.length||q.tags.length?<div class="wb-weekly-chips">
     {q.notes.map(([path,n])=><span key={path} class="wb-chip">{noteName(path)+' · '+n}</span>)}
     {q.tags.map(([tag,n])=><span key={tag} class="wb-chip">{tag+' · '+n}</span>)}
    </div>:<span class="wb-review-empty-line">—</span>}
   </div>)}</div>
  </section>}
 </>;
}
