import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TargetedEvent } from 'preact';
import type HomePlugin from '../main';
import type { Target } from '../settings';
import { readLists, visibleLists } from '../workbench/lists';
import type { LongTermGoal } from '../workbench/long-term-goals';
import type { WorkbenchRecord } from '../workbench/parse';
import type { WorkbenchService } from '../workbench/service';
import { destinationFailure, describeDestination, DESTINATION_LOADING_TEXT, PARENT_UNAVAILABLE_TEXT, goalNameFromPath } from './task-target';

type Destination = {state:'loading'}|{state:'failed';text:string}|{state:'ready';text:string;source:WorkbenchService;target:Target};

const goalKey=(path:string)=>'wb-goal::'+path;
interface DestinationOptions {list:string;parent?:WorkbenchRecord;goalPath?:string}

export function useTaskDestination(plugin:HomePlugin,taskSource:WorkbenchService,options:DestinationOptions,setStatus:(text:string)=>void){
 const {parent}=options;
 const childTerm=parent?.depth===2?'孙任务':'子任务';
 const allowGoalPick=!taskSource.goal&&!parent;
 const destRef=useRef<HTMLSelectElement>(null);
 const userPickedDest=useRef(false);
 const [revision,setRevision]=useState(0);
 const pending=useRef(false);
 const [lists]=useState(()=>{
  const entries=taskSource.goal?[]:visibleLists(readLists(plugin.settings));
  if(options.list&&!taskSource.goal&&!entries.some(entry=>entry.name===options.list))entries.push({name:options.list,hidden:false});
  return entries;
 });
 const listNames=useMemo(()=>lists.map(entry=>entry.name),[lists]);

 const [dest,setDest]=useState(options.list);
 const [goals,setGoals]=useState<LongTermGoal[]|undefined>(undefined);
 const [pendingGoalPath,setPendingGoalPath]=useState<string|undefined>(allowGoalPick?options.goalPath:undefined);
 const resolveParent=(record:WorkbenchRecord,currentList:string):Destination=>{
  if(!plugin.data.allowed(record.path))return {state:'failed',text:PARENT_UNAVAILABLE_TEXT};
  const target:Target={kind:'note',path:record.path};
  const text=describeDestination({parent:{path:record.path,name:taskSource.display(record)||'未命名任务',childTerm},target,listName:currentList});
  return {state:'ready',text,target,source:taskSource};
 };
 const [destination,setDestination]=useState<Destination>(()=>parent?resolveParent(parent,options.list):{state:'loading'});
 const goalMap=useMemo(()=>new Map((goals??[]).map(goal=>[goalKey(goal.path),goal] as const)),[goals]);
 const goal=allowGoalPick?goalMap.get(dest):undefined;
 const goalTarget=!!(goal||pendingGoalPath||taskSource.goal);
 const selectedGoalPath=goal?.path??pendingGoalPath;
 const listName=dest;

 useLayoutEffect(()=>{
  pending.current=false;
  if(parent){
   const next=resolveParent(parent,listName);
   setDestination(prev=>prev.state!=='loading'&&next.state!=='loading'&&prev.state===next.state&&prev.text===next.text?prev:next);
   if(next.state==='ready'&&revision>0)setStatus('');
   return;
  }
  let cancelled=false;
  const source=selectedGoalPath?plugin.goalTasks(selectedGoalPath):taskSource;
  const view={goalSource:!!source.goal,listName,goal,goalPath:selectedGoalPath};
  setDestination({state:'loading'});
  void source.preview().then(target=>{
   if(cancelled)return;
   setDestination({state:'ready',target,source,text:describeDestination({...view,target})});
   setStatus('');
  },()=>{
   if(!cancelled)setDestination({state:'failed',text:destinationFailure({goal:!!selectedGoalPath,goalSource:!!source.goal})});
  });
  return ()=>{cancelled=true;};
 },[plugin,taskSource,parent,childTerm,listName,goal,selectedGoalPath,revision]);
 useLayoutEffect(()=>{const el=destRef.current;if(el)el.value=dest;},[dest,goals]);

 useLayoutEffect(()=>{
  if(!allowGoalPick)return;
  let cancelled=false;
  void plugin.goals.list(false).then(all=>{
   if(cancelled)return;
   const active=all.filter(item=>item.status==='active').sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.title.localeCompare(b.title,'zh-CN'));
   if(active.length)setGoals(active);
   if(!userPickedDest.current&&pendingGoalPath&&active.some(item=>item.path===pendingGoalPath))setDest(goalKey(pendingGoalPath));
   setPendingGoalPath(undefined);
  }).catch(()=>{if(!cancelled)setPendingGoalPath(undefined);});
  return ()=>{cancelled=true;};
 },[allowGoalPick,plugin]);

 const onDestChange=(event:TargetedEvent<HTMLSelectElement>)=>{
  userPickedDest.current=true;
  setPendingGoalPath(undefined);
  setDest(event.currentTarget.value);
 };

 const selection=()=>{
  if(pending.current||destination.state!=='ready'||(allowGoalPick&&destRef.current?.value!==dest))return;
  const goalPath=selectedGoalPath??taskSource.goal?.path;
  const goalName=goal?.title??(goalPath?goalNameFromPath(goalPath):'');
  return {...destination,goalName,goalPath};
 };
 const field=(controlsDisabled:boolean,batch:boolean)=>(
   <div class={batch?"wb-destination wb-batch-dest":"wb-destination"}>
    <label class="wb-destination-list" hidden={!!(taskSource.goal||parent)}>
     <span>{batch?"写入位置":"清单"}</span>
     <select ref={destRef} aria-label={batch?"写入清单或目标":"写入清单"} data-wb-focus={batch?"batch-add-dest":undefined} disabled={controlsDisabled} value={dest} onChange={onDestChange} onInput={onDestChange}>
      {goals?(
       <>
        <optgroup label={plugin.t('listDestGroup')}>{lists.map(entry=><option key={entry.name} value={entry.name}>{entry.name}</option>)}</optgroup>
        <optgroup label={plugin.t('goalDestGroup')}>{goals.map(item=><option key={item.path} value={goalKey(item.path)}>{item.title}</option>)}</optgroup>
       </>
      ):lists.map(entry=><option key={entry.name} value={entry.name}>{entry.name}</option>)}
     </select>
    </label>
    <p class="wb-hint">{destination.state==='loading'?DESTINATION_LOADING_TEXT:destination.text}</p>
    <button type="button" class="wb-text-button" disabled={controlsDisabled} onClick={()=>{pending.current=true;setRevision(n=>n+1);}}>刷新写入位置</button>
   </div>
 );
 return {listNames,listName,goalTarget,selection,field,ready:destination.state==='ready',isChanged:()=>userPickedDest.current&&destRef.current?.value!==options.list};
}
