import { setTooltip } from 'obsidian';
import type { VNode } from 'preact';
import type { BoardGroup, Priority } from '../task-view-settings';
import type { WorkbenchRecord } from '../workbench/parse';
import { subtreeProgress } from '../workbench/parse';
import { scopedDescendants } from '../workbench/tree';
import { ancestorTrail, subtreeDue } from '../workbench/query';
import { dueDisplay, formatSpentDuration, priorities, scheduledDisplay, shortDate } from '../workbench/metadata';
import { displayClock } from '../workbench/focus-timer';
import { formatRecurrenceLabel } from '../workbench/recurrence';
import { taskAgeDays } from '../workbench/triage';
import { structureReason } from './task-parts';
import { runAction } from './dom';
import { Icon } from './modal';
import type { TasksPane } from './tasks-pane';

export const PRIORITY_SHORT:Record<Priority,string>={highest:'最高',high:'高',medium:'中',normal:'无',low:'低',lowest:'最低'};

export function tooltip(label:string){
 return (el:HTMLElement|null)=>{if(el)setTooltip(el,label);};
}

export interface SignalActions {
 pane:TasksPane;
 row:WorkbenchRecord;
 today:string;
 locked:boolean;
 focusing:boolean;
 start:()=>void;
 spentTitle:()=>string;
 openGoal:()=>void;
 move:(button:HTMLButtonElement)=>void;
 pin:()=>Promise<void>;
 star:()=>Promise<void>;
}

function listBadge({pane,row,openGoal,move}:SignalActions){
 const busy=pane.session.busy.has(row.id);
 if(row.goalPath&&row.goalTitle){
  const label=pane.plugin.t('openGoalDetail').replace('{title}',row.goalTitle);
  return <button type="button" class="wb-meta-list wb-meta-goal" disabled={busy} tabIndex={0}
   data-wb-focus={'task-goal-'+row.id} aria-label={label} ref={tooltip(label)} onClick={openGoal}>
   <Icon name="target"/><span>{row.goalTitle}</span>
  </button>;
 }
 const reason=row.problem||structureReason(row);
 if(reason)return <span class="wb-meta-list" ref={tooltip(reason)}>{row.list}</span>;
 return <button type="button" class="wb-meta-list" disabled={busy} tabIndex={0} aria-haspopup="menu" data-wb-focus={'task-list-'+row.id}
  aria-label={'更改清单，当前为 '+row.list} ref={tooltip(row.parentId?'更改清单，将移出原上层任务':'更改清单')}
  onClick={e=>move(e.currentTarget)}>{row.list}<Icon name="chevron-down"/></button>;
}

function progressBadge({pane,row}:SignalActions,needle:string,flat:boolean){
 const {done,total}=subtreeProgress(row);
 if(!total)return null;
 const cancelled=scopedDescendants(row).filter(child=>child.state==='abandoned').length;
 const tip='子任务进度 '+done+'/'+total+(cancelled?'（另有 '+cancelled+' 项已取消）':'');
 const content=<><Icon name="git-branch"/><span class="wb-step-count">{done+'/'+total}</span></>;
 if(flat)return <span class="wb-step-progress wb-step-readout" ref={tooltip(tip)}>{content}</span>;
 const closed=pane.foldClosed(row,needle);
 return <button type="button" class={'wb-step-progress'+(closed?' is-collapsed':'')} tabIndex={-1} data-wb-focus={'steps-count-'+row.id}
  aria-label={tip+'，点击'+(closed?'展开':'折叠')} onClick={()=>pane.toggleFold(row,'steps-count-'+row.id)}>{content}</button>;
}

function focusBadge({pane,row,start}:SignalActions){
 const state=pane.plugin.focus.state!;
 const paused=state.phase==='paused';
 return <button type="button" class={'wb-badge wb-badge-focusing'+(paused?' is-paused':'')} onClick={start} tabIndex={-1}
  data-wb-focus={'focus-live-'+row.id} ref={tooltip(pane.plugin.t(paused?'focusResume':'focusImmersive'))}>
  <Icon name="timer"/><span class="wb-badge-focusing-time">{paused?pane.plugin.t('focusStatusPaused'):displayClock(state,Date.now())}</span>
 </button>;
}

function spentBadge({row,pane,spentTitle}:SignalActions,board:boolean){
 return <span class={board?'wb-badge wb-badge-spent':'wb-meta-spent'} ref={tooltip(spentTitle())}>
  <Icon name="clock"/><span>{formatSpentDuration(row.spentMinutes,pane.plugin.resolvedLocale(),true)}</span>
 </span>;
}
function recurrence(row:WorkbenchRecord,board:boolean){
 const rule=row.recurrenceRule;
 if(!rule)return null;
 return <span class={'wb-meta-recur wb-badge-recur'+(board?' wb-badge':'')} ref={tooltip('重复规则：'+rule.raw)}>
  <Icon name="repeat"/><span>{formatRecurrenceLabel(rule)}</span>
 </span>;
}

function dates({row,today}:SignalActions){
 const done=row.state==='done';
 const scheduled=row.scheduled?scheduledDisplay(row.scheduled,today,done):undefined;
 const due=row.due?dueDisplay(row.due,today,done):undefined;
 return [
  ...(scheduled?[{key:'sched',level:!done&&row.scheduled<today?' wb-sched-past':' wb-sched-'+scheduled.level,
   urgent:!done&&(row.scheduled<=today||scheduled.level==='tomorrow'),text:row.scheduled===row.due?'计划同日':scheduled.phrase||scheduled.text,
   title:scheduled.title,hint:'计划日期：'+scheduled.title+'，点击修改'}]:[]),
  ...(due?[{key:'due',level:' wb-due-'+due.level+(due.level==='overdue'?' is-overdue':''),urgent:['overdue','today','tomorrow'].includes(due.level),
   text:due.phrase||due.text,title:due.title,hint:'截止日期：'+due.title+'，点击改期'}]:[])
 ];
}

export function boardSignals(actions:SignalActions,group:BoardGroup){
 const {pane,row,focusing}=actions;
 const meta:VNode[]=[];
 if(focusing)meta.push(focusBadge(actions));
 if(group!=='stage'&&row.state==='doing')meta.push(<span class="wb-badge wb-badge-doing">进行中</span>);
 if((group!=='list'||row.goalPath)&&!pane.goalsOpen)meta.push(listBadge(actions));
 if(group!=='priority'&&row.priority!=='normal')meta.push(<span class={'wb-badge wb-badge-prio wb-priority-'+row.priority}>{PRIORITY_SHORT[row.priority]}</span>);
 for(const date of dates(actions))meta.push(<span class={'wb-badge wb-badge-'+date.key+date.level}>{date.text}</span>);
 const rule=recurrence(row,true);
 if(rule)meta.push(rule);
 if(row.spentMinutes>0&&!focusing)meta.push(spentBadge(actions,true));
 const {total,done}=subtreeProgress(row);
 if(total)meta.push(<span class="wb-kcard-sub">{done+'/'+total}</span>);
 return meta.length?<div class="wb-kcard-meta">{meta}</div>:null;
}

interface Options {smart?:boolean;flat?:boolean;nested?:boolean;inDoingGroup?:boolean;name:string;needle:string;note:(el:HTMLElement)=>void}
export function rowSignals(actions:SignalActions,{smart,flat,nested,inDoingGroup,name,needle,note}:Options){
 const {pane,row,locked,today,focusing}=actions;
 const {plugin,session}=pane;
 const disabled=locked||session.busy.has(row.id);
 const badges:VNode[]=[],meta:VNode[]=[];
 if(focusing)badges.push(focusBadge(actions));
 if(row.state==='doing'&&!inDoingGroup)meta.push(<button type="button" class="wb-meta-doing" tabIndex={-1} disabled={disabled}
  aria-label="进行中，点击退出进行中" onClick={()=>void pane.mutateStage(row,'pending')}><span class="wb-doing-dot"/><span>进行中</span></button>);
 if(smart&&!pane.goalsOpen)meta.push(listBadge(actions));
 if(!nested&&(flat||row.parentId)){
  const trail=ancestorTrail(row,id=>pane.findAncestor(row,id));
  if(trail.text)meta.push(<span class="wb-ancestor-chip" ref={tooltip(trail.full)}>{trail.text}</span>);
 }
 const progress=progressBadge(actions,needle,!!flat);
 if(progress)meta.push(progress);
 const rule=recurrence(row,false);
 if(rule)meta.push(rule);
 if(row.spentMinutes>0&&!focusing)meta.push(spentBadge(actions,false));
 for(const date of dates(actions)){
  const target=date.urgent?badges:meta;
  const cls=(date.urgent?'wb-badge wb-badge-':'wb-meta-')+date.key+date.level;
  const scheduled=date.key==='sched';
  target.push(locked?<span class={cls} tabIndex={-1} ref={tooltip(date.title)}>{date.text}</span>:
   <button type="button" class={cls} tabIndex={-1} ref={tooltip(date.hint)} data-wb-focus={(scheduled?'sched-':'date-')+row.id}
    onClick={e=>scheduled?pane.showScheduledMenu(e.currentTarget,row):pane.showDueMenu(e.currentTarget,row)}>{date.text}</button>);
 }
 if(row.priority!=='normal'){
  const high=row.priority==='high'||row.priority==='highest';
  (high?badges:meta).push(<button type="button" class={(high?'wb-badge wb-badge-prio':'wb-meta-prio')+' wb-priority-'+row.priority}
   disabled={disabled} tabIndex={-1} data-wb-focus={'priority-'+row.id} aria-label={priorities[row.priority].label+'优先级，点击修改'}
   onClick={e=>pane.showPriorityMenu(e.currentTarget,row)}>{PRIORITY_SHORT[row.priority]+(high?'':'优')}</button>);
 }
 if(row.pinned)badges.push(<button type="button" class="wb-badge-pin is-pinned" tabIndex={-1} data-wb-focus={'pin-'+row.id}
  aria-pressed="true" disabled={disabled} aria-label={'取消置顶：'+name} onClick={()=>runAction(actions.pin)}><Icon name="pin"/></button>);
 if(row.focused)badges.push(<button type="button" class="wb-badge-star is-starred" tabIndex={-1} data-wb-focus={'focus-'+row.id}
  aria-pressed="true" disabled={disabled} aria-label={'取消关注：'+name} onClick={()=>runAction(actions.star)}><Icon name="star"/></button>);
 if(pane.taskScope.scope==='list'){
  for(const [kind,label,cls] of [['today','今天到期','wb-due-today'],['overdue','已逾期','wb-due-overdue is-overdue']] as const){
   const due=subtreeDue(row,kind,today);
   if(!due.length)continue;
   const text=due.length+' 项子任务'+label;
   meta.push(<span class={'wb-subtask-due-note '+cls} ref={tooltip(text+'：'+due.map(item=>plugin.workbench.display(item)||'未命名任务').join('、'))}>{text}</span>);
  }
 }
 if(row.state==='done'&&row.completed)meta.push(<span class="wb-completed" ref={tooltip('完成于 '+row.completed)}>{'完成 '+shortDate(row.completed,today)}</span>);
 if(row.state==='abandoned'&&row.cancelled)meta.push(<span class="wb-cancelled" ref={tooltip('取消于 '+row.cancelled)}>{'取消 '+shortDate(row.cancelled,today)}</span>);
 if(row.state==='paused'&&row.paused)meta.push(<span class="wb-paused" ref={tooltip('暂停于 '+row.paused)}>{'暂停 '+shortDate(row.paused,today)}</span>);
 if(row.state==='pending'&&!row.due&&!row.scheduled&&!row.focused&&plugin.settings.staleDays>0){
  const age=taskAgeDays(row,today);
  if(age!==null&&age>=plugin.settings.staleDays)meta.push(<span class="wb-task-age" ref={tooltip('已静置 '+age+' 天，未设截止日期')}>{age+'天前'}</span>);
 }
 if(row.note)meta.push(<span class={'wb-note-preview'+(needle&&row.note.toLocaleLowerCase().includes(needle)?' is-hit':'')}
  ref={el=>{if(el){setTooltip(el,plugin.data.sanitize(row.note,row.path).text);note(el);}}}/>);
 return {
  badges:badges.length?<div class="wb-task-badges">{badges}</div>:null,
  metadata:meta.length?<div class="wb-row-metadata">{meta.map((item,i)=><>{i>0&&<span class="wb-meta-sep" aria-hidden="true">·</span>}{item}</>)}</div>:null
 };
}
