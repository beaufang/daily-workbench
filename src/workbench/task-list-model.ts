import { TASK_PAGE, type TaskViewState } from '../task-view-settings';
import type { WorkbenchRecord } from './parse';
import { activeTask, queryRecords, smartRows, splitCompleted, splitStates, taskHasTag, topLevelRows, weekStartOf, type TaskScope } from './query';
import { taskKey } from './long-term-goals';
import { collectScopeTags } from './tags';
import { scopedDescendants, walk } from './tree';

export function indexTasks(roots:readonly WorkbenchRecord[],projected:readonly WorkbenchRecord[]){
 const rowIndex=new Map<string,WorkbenchRecord>();
 const rowByKey=new Map<string,WorkbenchRecord>();
 const activeByList=new Map<string,number>();
 for(const item of roots)for(const row of walk(item)){
  rowByKey.set(taskKey(row),row);
  rowIndex.set(row.id,row);
  if(row.depth<=3&&activeTask(row))activeByList.set(item.list,(activeByList.get(item.list)??0)+1);
 }
 for(const item of projected)for(const row of walk(item)){
  rowByKey.set(taskKey(row),row);
  if(!rowIndex.has(row.id))rowIndex.set(row.id,row);
 }
 return {rowIndex,rowByKey,activeByList};
}

function activeRoots(scoped:WorkbenchRecord[]){
 const active=splitStates(scoped).active;
 const included=new Set<string>();
 for(const root of active)for(const row of walk(root))included.add(row.id);
 for(const root of scoped){
  if(activeTask(root))continue;
  for(const row of scopedDescendants(root)){
   if(!activeTask(row)||included.has(row.id))continue;
   active.push(row);
   for(const child of walk(row))included.add(child.id);
  }
 }
 return active;
}

interface ListRequest {
 scope:TaskScope;
 scoped:WorkbenchRecord[];
 view:TaskViewState;
 today:string;
 searchText:(row:WorkbenchRecord)=>string;
}

export function taskListModel({scope,scoped,view,today,searchText}:ListRequest){
 const kind=scope.scope==='list'?'all':scope.smart;
 const flat=scope.scope==='smart'&&(view.state!=='active'||(kind!=='all'&&kind!=='focus'));
 const split=splitStates(scope.scope==='list'?scoped:smartRows(scoped,kind,today));
 if(kind==='all'&&scope.scope==='smart')split.active=activeRoots(scoped);
 const sourceRows=kind==='focus'&&!flat?topLevelRows(split.active):split[view.state];
 const scopeTags=collectScopeTags(sourceRows,!flat);
 const query=kind==='due'&&view.query.sort==='source'?{...view.query,sort:'due' as const}:view.query;
 const visibleRows=queryRecords(sourceRows,query,today,searchText,(row,tag)=>
  flat?taskHasTag(row,tag):[...walk(row)].some(node=>node.depth<=3&&taskHasTag(node,tag)),!flat);
 if(kind==='focus'&&view.query.sort==='source'){
  const bucket=(row:WorkbenchRecord)=>row.pinned?0:row.state==='doing'?1:row.due&&row.due<today?2:row.due===today?3:4;
  visibleRows.sort((a,b)=>bucket(a)-bucket(b));
 }
 const done=view.state==='done'?splitCompleted(visibleRows,view.range,today,weekStartOf(today)):undefined;
 const listed=done?done.dated:visibleRows;
 const shown=listed.slice(0,Math.max(TASK_PAGE,view.limit));
 return {flat,split,sourceRows,scopeTags,visibleRows,done,listed,shown};
}
