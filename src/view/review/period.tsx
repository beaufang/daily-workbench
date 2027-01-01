import { setTooltip } from 'obsidian';
import type { ComponentChildren } from 'preact';
import type HomePlugin from '../../main';
import { buildPeriodShareCard } from '../../share/cards';
import { weeklyReview } from '../../workbench/goal-reviews';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import type { WorkbenchRecord } from '../../workbench/parse';
import { formatPeriodMarkdown, type PeriodGoalItem, type PeriodSummary } from '../../workbench/period-review';
import { copyText, runAction } from '../dom';
import { Icon } from '../modal';
import { openCustomShare } from '../modals/share-note';
import { PeriodCharts, PeriodStats } from './charts';

interface Props {
 plugin:HomePlugin;
 summary:PeriodSummary;
 today:string;
 navigate:(anchor:string)=>void;
 openMonth?:(anchor:string)=>void;
 display:(row:WorkbenchRecord)=>string;
 goalLine:(item:PeriodGoalItem)=>string;
 write:()=>Promise<void>;
 copied:(message:string,ok:boolean)=>void;
 openGoal:(goal:LongTermGoal)=>void;
 close:()=>void;
 review:(goal:LongTermGoal)=>void;
 triage?:()=>void;
 highlights:(heading:string,empty:string)=>ComponentChildren;
 pending:(rows:WorkbenchRecord[])=>ComponentChildren;
}

const copyLabels={
 week:['weekly-copy','复制周报','已复制本周复盘 Markdown'],
 month:['monthly-copy','复制月报','已复制月度回望 Markdown'],
 year:['yearly-copy','复制年报','已复制年度回望 Markdown']
} as const;

export function PeriodView(props:Props){
 const {plugin,summary:s,today,navigate,openMonth,display,goalLine,write,copied,openGoal,close,review,triage,highlights,pending}=props;
 const t=plugin.t.bind(plugin);
 const {period,bounds,isCurrent}=s;
 const week=period==='week',month=period==='month';
 const prev=t(week?'periodPrevWeek':month?'periodPrevMonth':'periodPrevYear');
 const next=t(week?'periodNextWeek':month?'periodNextMonth':'periodNextYear');
 const title=week?(isCurrent?'本周脉搏':'周脉搏'):bounds.label;
 const [key,copyLabel,message]=copyLabels[period];
 const goals=s.goals.filter(item=>plugin.goals.owns(item.goal.path));
 const goalLines=()=>goals.filter(item=>plugin.goals.owns(item.goal.path)).map(item=>({title:item.goal.title,summary:goalLine(item)}));
 const share=()=>{
  const path=plugin.capture.environment.daily()?.folder.path||'';
  openCustomShare(plugin,buildPeriodShareCard(s,{
   path:path&&!path.endsWith('.md')?path:'',locale:plugin.resolvedLocale(),goalLines:goalLines(),display
  }));
 };
 const copy=async()=>copied(message,await copyText(formatPeriodMarkdown(s,display,{locale:plugin.resolvedLocale(),goalLines:goalLines(),includeHighlights:!plugin.recordPrivacy})));
 return <>
  <div class="wb-period-nav">
   <button type="button" class="wb-review-pill wb-period-step" data-wb-focus="period-prev" aria-label={prev} onClick={()=>navigate(bounds.prevAnchor)}>
    <Icon name="chevron-left"/><span>{prev}</span>
   </button>
   <div class="wb-period-range"><span class="wb-label">{bounds.label}</span><span class="wb-hint">{bounds.rangeLabel}</span></div>
   <div class="wb-period-nav-right">
    {!bounds.isCurrent&&<button type="button" class="wb-review-pill is-quiet" data-wb-focus="period-today" onClick={()=>navigate(today)}>{t('periodBackCurrent')}</button>}
    <button type="button" class="wb-review-pill wb-period-step" data-wb-focus="period-next" aria-label={next} disabled={!bounds.canNext}
     onClick={()=>{if(bounds.nextAnchor)navigate(bounds.nextAnchor);}}><span>{next}</span><Icon name="chevron-right"/></button>
   </div>
  </div>
  <section class="wb-review-section wb-review-panel">
   <div class="wb-review-sec-head">
    <div class="wb-review-sec-title"><h3>{title+'（'+s.from+' ~ '+s.to+'）'}</h3></div>
    <div class="wb-review-actions">
     <button type="button" class="wb-review-pill is-quiet" data-wb-focus="period-share-card"
      disabled={plugin.recordPrivacy} ref={el=>{if(el)setTooltip(el,plugin.recordPrivacy?'请先关闭记录隐私模式':'');}}
      onClick={()=>runAction(share)}>
      <Icon name="image"/><span>{t('shareBattleCard')}</span>
     </button>
     <button type="button" class="wb-review-pill is-quiet" data-wb-focus="period-write-note" onClick={()=>runAction(write)}>
      <Icon name="file-plus-2"/><span>{t('periodWriteNote')}</span>
     </button>
     <button type="button" class="wb-review-pill" data-wb-focus={key} onClick={()=>runAction(copy)}><Icon name="copy"/><span>{copyLabel}</span></button>
    </div>
   </div>
   <PeriodStats plugin={plugin} summary={s}/>
  </section>
  {!week&&<PeriodCharts plugin={plugin} summary={s} openMonth={openMonth}/>}
  {s.achievedMilestones.length>0&&<section class="wb-review-section wb-review-panel wb-period-milestones">
   <h3>{t('periodMilestonesTitle')}</h3>
   <div class="wb-weekly-chips">{s.achievedMilestones.map(goal=>
    <button type="button" key={goal.path} class="wb-review-pill" data-wb-focus={'period-milestone-'+encodeURIComponent(goal.path)} onClick={()=>openGoal(goal)}>
     <Icon name="trophy"/><span>{goal.title+(goal.closedOn?' · '+goal.closedOn:'')}</span>
    </button>)}</div>
  </section>}
  {goals.length>0&&<section class="wb-review-section wb-review-panel wb-goal-weekly">
   <h3>{week?isCurrent?t('goalWeekReview'):'长期目标该周投入':t('periodGoalQuotaTitle')}</h3>
   {goals.map(item=>{
    const goal=item.goal;
    const id=encodeURIComponent(goal.path);
    const existing=week&&weeklyReview(goal.reviews,s.from,s.to);
    return <div key={goal.path} class="wb-goal-review">
     <button type="button" class="wb-goal-weekly-name" data-wb-focus={'weekly-goal-'+id} onClick={()=>openGoal(goal)}>{goal.title}</button>
     <span class="wb-goal-weekly-summary">{goalLine(item)}</span>
     {existing?<button type="button" class="wb-review-pill wb-goal-weekly-reviewed" data-wb-focus={'weekly-reviewed-'+id}
      onClick={()=>runAction(()=>{const target=plugin.goals.reviewTarget(existing);close();return plugin.openTarget(target);})}>{t('reviewReviewed')}</button>:
      week&&isCurrent&&<button type="button" class="wb-review-pill is-quiet wb-goal-weekly-write" data-wb-focus={'weekly-write-'+id}
       onClick={()=>review(goal)}><Icon name="notebook-pen"/><span>{t('reviewWrite')}</span></button>}
    </div>;
   })}
  </section>}
  {highlights(week?isCurrent?'本周值得沉淀的记录':'该周值得沉淀的记录':month?'本月精选记录':'年度高光时间线',
   week&&isCurrent?'本周还没有星标、长文或批注记录。':t('periodEmpty'))}
  {week&&isCurrent&&<section class="wb-review-section wb-review-panel">
   <div class="wb-review-sec-head">
    <div class="wb-review-sec-title"><h3>下周待续与任务体检</h3></div>
    {s.stale.length>0&&triage&&<button type="button" class="wb-review-pill" onClick={()=>{close();triage();}}>
     <Icon name="filter"/><span>{'分拣 '+s.stale.length+' 项静置任务'}</span>
    </button>}
   </div>
   {s.pendingFocus.length?pending(s.pendingFocus.slice(0,10)):<p class="wb-review-empty-line">当前没有积压的聚焦任务。</p>}
  </section>}
 </>;
}
