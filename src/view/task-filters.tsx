import { render, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { BOARD_DAYS, type TaskFilterState, type TaskViewState, type WorkbenchQuery } from '../task-view-settings';
import type { TaskTagCount } from '../workbench/tags';
import type { LongTermGoal } from '../workbench/long-term-goals';
import type { splitStates } from '../workbench/query';
import { ringStep, runAction } from './dom';
import { Icon } from './modal';

export const STATE_LABELS:Record<TaskFilterState,string>={active:'未完成',doing:'仅进行中',done:'已完成',abandoned:'已取消',paused:'已暂停'};
export const SORT_LABELS:Record<WorkbenchQuery['sort'],string>={source:'按记录日期',manual:'按原日记顺序',completed:'按完成日期',due:'按截止日期',priority:'按优先级',title:'按名称'};
export const DATE_LABELS:Record<WorkbenchQuery['date'],string>={all:'全部日期',overdue:'已逾期',dated:'有日期',undated:'无日期'};
const priorities=[['all','全部'],['highest','最高'],['high','高'],['medium','中'],['normal','普通'],['low','低'],['lowest','最低']] as const;
const states=['active','doing','done','paused','abandoned'] as const;

interface Filters {
 view:TaskViewState;
 split:ReturnType<typeof splitStates>;
 board:boolean;
 activeOnly:boolean;
 tags:readonly TaskTagCount[];
 goals:boolean;
 setState:(value:TaskFilterState)=>void;
 apply:(mutate:(query:WorkbenchQuery)=>void,keepSelection?:boolean)=>void;
 children:ComponentChildren;
}

function Group({title,children,hint}:{title:string;children:ComponentChildren;hint?:string}){
 return <div class="wb-tfp-sec"><div class="wb-tfp-title">{title}</div><div class="wb-tfp-pills">{children}</div>{hint&&<div class="wb-tfp-hint">{hint}</div>}</div>;
}

export function TaskFilters({view,split,board,activeOnly,tags,goals,setState,apply,children}:Filters){
 const [expanded,expand]=useState(false);
 const {query}=view;
 const options=[...tags];
 if(query.tag&&!options.some(item=>item.tag===query.tag))options.unshift({tag:query.tag,count:0});
 const pill=(label:string,active:boolean,select:()=>void,tag=false)=>
  <button key={label} type="button" class={'wb-tfp-pill'+(active?' is-active':'')+(tag?' wb-tfp-tag-pill':'')}
   aria-pressed={active} onClick={()=>runAction(select)}>{label}</button>;
 return <>
  {board&&<Group title="看板时间" hint="按创建日筛选，已完成任务按完成日。保留进行中、置顶、聚焦、逾期及未来 7 天内计划或到期的待办。">
   {pill('全部',!query.boardDays,()=>apply(q=>{delete q.boardDays;}))}
   {BOARD_DAYS.map(days=>pill('近'+days+'天',query.boardDays===days,()=>apply(q=>{q.boardDays=days;})))}
  </Group>}
  {!board&&<Group title="状态">{states.map(value=>activeOnly&&value!=='active'&&value!=='doing'?null:
   pill(STATE_LABELS[value]+' · '+split[value].length,view.state===value,()=>setState(value)))}</Group>}
  <Group title="优先级">{priorities.map(([value,label])=>pill(label,query.priority===value,()=>apply(q=>{q.priority=value;})))}</Group>
  <Group title="日期">{(Object.keys(DATE_LABELS) as WorkbenchQuery['date'][]).map(value=>
   pill(DATE_LABELS[value],query.date===value,()=>apply(q=>{q.date=value;})))}</Group>
  {options.length>0&&<Group title="标签">
   {pill('全部',!query.tag,()=>apply(q=>{delete q.tag;}))}
   {(expanded?options:options.slice(0,10)).map(({tag,count})=>pill(count>0?tag+' · '+count:tag,query.tag===tag,
    ()=>apply(q=>{if(q.tag===tag)delete q.tag;else q.tag=tag;}),true))}
   {!expanded&&options.length>10&&<button type="button" class="wb-tfp-pill wb-tfp-more" aria-expanded="false"
    onClick={()=>expand(true)}>{'展开全部 ('+options.length+')'}</button>}
  </Group>}
  {!board&&<Group title="排序">{(Object.keys(SORT_LABELS) as WorkbenchQuery['sort'][]).map(value=>
   pill(goals&&value==='manual'?'按笔记顺序':SORT_LABELS[value],query.sort===value,()=>apply(q=>{q.sort=value;},true)))}</Group>}
  <div class="wb-tfp-foot">{children}</div>
 </>;
}

interface SwitchProps {
 active:LongTermGoal[];
 archived:LongTermGoal[];
 current:LongTermGoal;
 choose:(item:LongTermGoal,archived:boolean)=>void;
 children:ComponentChildren;
}

export function mountGoalSwitcher(host:HTMLElement,{active,archived,current,choose,children}:SwitchProps){
 let query='';
 let cursor:number|undefined=undefined;
 const paint=()=>{
  const needle=query.trim().toLocaleLowerCase();
  const match=(item:LongTermGoal)=>!needle||item.title.toLocaleLowerCase().includes(needle);
  const open=active.filter(match),closed=archived.filter(match);
  const visible=open.concat(closed);
  const index=cursor??(needle?0:Math.max(0,visible.findIndex(item=>item.path===current.path)));
  const group=(label:string,items:LongTermGoal[],isArchive:boolean)=>items.length>0&&<>
   <div class="wb-goal-switch-group">{label+' · '+items.length}</div>
   {items.map((item,i)=>{
    const selected=item.path===current.path;
    const highlight=i+(isArchive?open.length:0)===index;
    const meta=item.status==='active'?(item.total?item.done+'/'+item.total+' · ':'')+item.pending+' 项待办':
     (item.status==='completed'?'已完成':'已废弃')+(item.closedOn?' · '+item.closedOn:'');
    return <button type="button" key={item.path} class={'wb-goal-switch-item'+(selected?' is-current':'')+(highlight?' is-highlighted':'')}
     data-wb-goal-path={item.path} onClick={()=>choose(item,isArchive)} ref={el=>{if(el&&highlight)el.scrollIntoView({block:'nearest'});}}>
     <span class="wb-goal-switch-check">{selected&&<Icon name="check"/>}</span>
     <div class="wb-goal-switch-info"><span class="wb-goal-switch-name">{item.title}</span><span class="wb-goal-switch-meta">{meta}</span></div>
    </button>;
   })}
  </>;
  render(<>
   <div class="wb-goal-switch-search-wrap"><Icon name="search"/>
    <input class="wb-goal-switch-search" type="search" placeholder="搜索或切换目标…" aria-label="搜索或切换目标"
     value={query} onInput={e=>{query=e.currentTarget.value;cursor=undefined;paint();}} onKeyDown={event=>{
      if(event.isComposing||!visible.length)return;
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
       event.preventDefault();cursor=ringStep(index,event.key==='ArrowDown',visible.length);paint();
      }else if(event.key==='Enter'){
       event.preventDefault();choose(visible[index],index>=open.length);
      }
     }}/>
   </div>
   <div class="wb-goal-switch-list">
    {group('进行中',open,false)}{group('已归档',closed,true)}
    {!visible.length&&<p class="wb-goal-switch-empty">没有匹配的目标</p>}
   </div>
   <div class="wb-goal-switch-foot">{children}</div>
  </>,host);
 };
 paint();
 return ()=>render(null,host);
}
