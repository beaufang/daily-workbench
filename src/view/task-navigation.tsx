import { createRef } from 'preact';
import { setTooltip } from 'obsidian';
import type { ComponentChildren } from 'preact';
import type { LongTermGoal } from '../workbench/long-term-goals';
import type { SmartKind } from '../workbench/query';
import { isNodeTarget, ringStep } from './dom';
import { Icon } from './modal';
import { tooltip } from './task-signals';

interface Navigation {
 viewId:string;
 controlsId:string;
 counts:Record<SmartKind,number>;
 current:SmartKind;
 goals:boolean;
 goalCount:number;
 duplicate:boolean;
 choose:(value:SmartKind)=>void;
 open:()=>void;
 menu:(button:HTMLButtonElement,event:MouseEvent)=>void;
}
const scopes=[['focus','今日聚焦'],['due','排期'],['all','全部任务']] as const;

export function TaskNavigation({viewId,controlsId,counts,current,goals,goalCount,duplicate,choose,open,menu}:Navigation){
 const tab=(value:string,active:boolean)=>({
  role:'tab' as const,id:'wb-smart-tab-'+viewId+'-'+value,'aria-controls':controlsId,'aria-selected':active,tabIndex:active?0:-1,
  class:'wb-task-tab'+(active?' is-active':'')+(value==='goals'&&duplicate?' is-phone-dup-goal':'')
 });
 return <div class="wb-task-nav">
  <div class="wb-task-tabs" role="tablist" aria-label="任务范围" onKeyDown={event=>{
   if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   const items=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(.is-phone-dup-goal)'));
   const idx=items.indexOf(event.target as HTMLButtonElement);
   if(idx<0)return;
   event.preventDefault();
   const next=event.key==='Home'?0:event.key==='End'?items.length-1:ringStep(idx,event.key==='ArrowRight',items.length);
   items[next].focus();
  }}>
   {scopes.map(([value,label])=><button type="button" key={value} {...tab(value,!goals&&current===value)}
    data-wb-focus={'smart-'+value} aria-label={label+'：未完成 '+counts[value]+' 项'} onClick={()=>choose(value)}>
    <span>{label}</span>{(counts[value]>0||value==='all')&&<span class="wb-tab-count">{counts[value]}</span>}
   </button>)}
   <button type="button" {...tab('goals',goals)} data-wb-focus="long-term-goals" onClick={open}
    ref={tooltip('目标'+(goalCount?'：进行中 '+goalCount+' 个':'')+' · 打开总览，右键快速切换目标')}
    onContextMenu={event=>{event.preventDefault();menu(event.currentTarget,event);}}>
    <span>目标</span>{goalCount>0&&<span class="wb-tab-count">{goalCount}</span>}
   </button>
  </div>
 </div>;
}

interface GoalListProps {
 folder:string;
 available:boolean;
 archived:boolean;
 active:LongTermGoal[];
 closed:LongTermGoal[];
 filter:string;
 select:(archived:boolean)=>void;
 recover:()=>void;
 create:()=>void;
 browse:()=>void;
 search:(value:string,mode:'now'|'delay'|'composing')=>void;
 overview:(rows:LongTermGoal[])=>ComponentChildren;
}

export function GoalList({folder,available,archived,active,closed,filter,select,recover,create,browse,search,overview}:GoalListProps){
 const recovery=<button type="button" class="wb-text-button" data-wb-focus="goal-recover" aria-haspopup="dialog" onClick={recover}>找回已有目标</button>;
 if(!available)return <div class="wb-empty"><p>当前目标目录不可用。</p>
  <div class="wb-empty-actions">{recovery}<button type="button" class="wb-primary" data-wb-focus="goal-folder" aria-haspopup="dialog" onClick={browse}>选择目录</button></div>
 </div>;
 const tab=(archive:boolean,label:string,count:number)=><button type="button" aria-pressed={archive===archived}
  class={'wb-goal-seg-btn'+(archive===archived?' is-active':'')} data-wb-focus={archive?'goals-archive':'goals-active'}
  onClick={()=>{if(archive!==archived)select(archive);}}><span>{label}</span><span class="wb-tab-count">{count}</span></button>;
 const base=archived?closed:active;
 const needle=filter.trim().toLocaleLowerCase();
 const rows=needle?base.filter(goal=>goal.title.toLocaleLowerCase().includes(needle)):base;
 let composing=false;
 return <>
  <div class="wb-goal-heading wb-goal-list-head">
   <div class="wb-goal-crumb"><h3>{archived?'归档目标':'长期目标'}</h3>
    <div class="wb-goal-seg" role="group" aria-label="目标状态">{tab(false,'进行中',active.length)}{tab(true,'归档',closed.length)}</div>
   </div>
   <div class="wb-goal-actions">
    <button type="button" class="wb-icon-button" data-wb-focus="goal-folder" aria-label="选择目标目录" ref={tooltip('选择目标目录')}
     aria-haspopup="dialog" onClick={browse}><Icon name="folder-open"/></button>
    <button type="button" class="wb-primary" data-wb-focus="goal-create" onClick={create}>新建目标</button>
   </div>
  </div>
  {!base.length?<div class="wb-empty">
   <Icon name={archived?'archive':'target'}/><p>{archived?'暂无归档目标。':'暂无进行中的目标。'}</p><p class="wb-hint">{'当前目录：'+folder}</p>
   <div class="wb-empty-actions">{!archived&&<button type="button" class="wb-text-button" onClick={create}>＋ 新建目标</button>}{recovery}</div>
  </div>:<>
   {(base.length>=5||!!needle)&&<div class="wb-goal-filter"><Icon name="search"/>
    <input class="wb-goal-filter-input" type="search" placeholder="筛选目标…" aria-label="筛选目标" defaultValue={filter} data-wb-focus="goal-list-filter"
     onCompositionStart={event=>{composing=true;search(event.currentTarget.value,'composing');}} onCompositionEnd={event=>{composing=false;search(event.currentTarget.value,'now');}}
     onInput={event=>{search(event.currentTarget.value,composing?'composing':'delay');}}
     onKeyDown={event=>{if(event.key==='Escape'&&!event.isComposing&&event.currentTarget.value){event.preventDefault();search('','now');}}}/>
   </div>}
   {!rows.length?<div class="wb-empty"><p>{'没有匹配「'+filter.trim()+'」的目标。'}</p>
    <button type="button" class="wb-text-button" onClick={()=>search('','now')}>清除筛选</button>
   </div>:<><ul class="wb-goal-list">{overview(rows)}</ul><div class="wb-goal-recover-link">{recovery}</div></>}
  </>}
 </>;
}

interface Tools {
 query:string;
 expanded:boolean;
 toggleSearch:(open:boolean)=>void;
 search:(text:string,immediate:boolean)=>void;
 adjusted:boolean;
 filters:(anchor:HTMLButtonElement)=>void;
 board:boolean;
 display:(mode:'list'|'board')=>void;
 children:ComponentChildren;
}

export function TaskTools({query,expanded,toggleSearch,search,adjusted,filters,board,display,children}:Tools){
 const input=createRef<HTMLInputElement>(),trigger=createRef<HTMLButtonElement>(),box=createRef<HTMLDivElement>();
 const toggle=(open:boolean)=>{
  toggleSearch(open);
  const wrap=box.current!;
  wrap.classList.toggle('is-open',open);
  wrap.closest('.wb-task-head')?.classList.toggle('has-search-open',open);
  wrap.closest('.wb-task-tools')?.classList.toggle('has-search-open',open);
  trigger.current!.setAttribute('aria-expanded',String(open));
  if(open)input.current!.focus({preventScroll:true});
 };
 return <div class={'wb-task-tools'+(expanded?' has-search-open':'')}>
  {children}
  <div ref={box} class={'wb-search-box wb-task-search-box'+(expanded?' is-open':'')} onFocusOut={event=>{
   if(isNodeTarget(event.relatedTarget)&&!event.currentTarget.contains(event.relatedTarget)&&!input.current?.value)toggle(false);
  }}>
   <button type="button" class="wb-icon-button wb-search-toggle" ref={el=>{trigger.current=el;if(el)setTooltip(el,'搜索任务（/）');}}
    data-wb-focus="search-toggle" aria-expanded={expanded} onClick={()=>toggle(!box.current!.classList.contains('is-open'))}><Icon name="search"/></button>
   <input ref={input} class="wb-search" type="search" placeholder="搜索任务…" aria-label="搜索任务" defaultValue={query} data-wb-focus="search"
    onInput={event=>search(event.currentTarget.value,false)} onKeyDown={event=>{
     if(event.key!=='Escape'||event.isComposing)return;
     event.preventDefault();
     if(event.currentTarget.value)search('',true);
     else{toggle(false);trigger.current!.focus();}
    }}/>
  </div>
  <button type="button" class={'wb-pill-trigger wb-icon-button wb-filter-trigger'+(adjusted?' is-filtered':'')}
   data-wb-focus="filters-toggle" aria-haspopup="dialog" aria-expanded="false" ref={tooltip('筛选、状态与排序')}
   onClick={event=>filters(event.currentTarget)}><Icon name="sliders-horizontal"/></button>
  <div class="wb-display-switch" role="group" aria-label="视图方式">
   <button type="button" class={'wb-display-btn'+(!board?' is-active':'')} data-wb-focus="display-list"
    ref={tooltip('列表视图')} aria-pressed={!board} onClick={()=>display('list')}><Icon name="list"/></button>
   <button type="button" class={'wb-display-btn'+(board?' is-active':'')} data-wb-focus="smart-board"
    ref={tooltip('看板视图')} aria-pressed={board} onClick={()=>display('board')}><Icon name="kanban"/></button>
  </div>
 </div>;
}
