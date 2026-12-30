import { shiftDate } from '../record-calendar';
import { taskOriginDate } from './triage';
import type { BoardDays, BoardGroup, Priority, TaskViewState } from '../task-view-settings';
import type { WorkbenchRecord } from './parse';
import { focusBoardRows, queryRecords, smartRows, type SmartKind } from './query';
import { scheduleColumns, taskScheduleBucket } from './scheduling';

export interface QuickDefaults {list?:string;priority?:Priority;due?:string;scheduled?:string;focused?:boolean;pinned?:boolean;state?:'pending'|'doing';recurrence?:string}
export interface BoardColumn{key:string;title:string;tone:string;rows:WorkbenchRecord[];addDefaults:QuickDefaults}

interface BoardRequest {
 group:BoardGroup;
 rows:WorkbenchRecord[];
 lists:readonly {name:string}[];
 view:TaskViewState;
 today:string;
 now:Date;
 selectedList:string;
 scopeTab:SmartKind;
 goalTitle:string;
 searchText:(row:WorkbenchRecord)=>string;
}

function withinBoardRange(rows:WorkbenchRecord[],today:string,days?:BoardDays){
 if(!days)return rows;
 const start=shiftDate(today,1-days),upcoming=shiftDate(today,7);
 return rows.filter(row=>{
  if(row.problem||row.state==='doing')return true;
  if(row.state==='pending'&&(row.pinned||row.focused||row.due&&row.due<=upcoming||row.scheduled&&row.scheduled<=upcoming))return true;
  const date=(row.state==='done'&&row.completed)||taskOriginDate(row);
  return !date||date>=start&&date<=today;
 });
}

export function boardColumns({group,rows:baseSource,lists,view,today,now,selectedList,scopeTab,goalTitle,searchText}:BoardRequest){
 const flatNodes=scopeTab==='focus'?focusBoardRows(baseSource,today):scopeTab==='due'?smartRows(baseSource,'board',today).filter(row=>!row.goalPath||!!row.due||!!row.scheduled):smartRows(baseSource,'board',today);
 const filtered=queryRecords(withinBoardRange(flatNodes,today,view.query.boardDays),view.query,today,searchText);
 const columns:BoardColumn[]=[];
 const defaultList=selectedList||lists[0]?.name||'工作';
 const open=group==='stage'?[]:filtered.filter(row=>row.problem||row.state==='pending'||row.state==='doing');
 if(group==='stage'){
  const pending=filtered.filter(row=>row.state==='pending'||!!row.problem);
  const doing=filtered.filter(row=>!row.problem&&row.state==='doing');
  const doneRows=filtered.filter(row=>!row.problem&&row.state==='done').slice(0,24);
  const paused=filtered.filter(row=>!row.problem&&row.state==='paused');
  columns.push({key:'pending',title:'待开始',tone:'pending',rows:pending,addDefaults:{list:defaultList,state:'pending',focused:scopeTab==='focus'}});
  columns.push({key:'doing',title:'进行中',tone:'doing',rows:doing,addDefaults:{list:defaultList,state:'doing',focused:scopeTab==='focus'}});
  columns.push({key:'done',title:'已完成',tone:'done',rows:doneRows,addDefaults:{list:defaultList,state:'pending'}});
  if(paused.length)columns.push({key:'paused',title:'已暂停',tone:'paused',rows:paused,addDefaults:{list:defaultList,state:'pending'}});
 }else if(group==='list'){
  const listNames=lists.map(item=>item.name);
  for(const row of open)if(!row.goalPath&&!listNames.includes(row.list))listNames.push(row.list);
  for(const name of listNames){
   columns.push({key:name,title:name,tone:name===selectedList?'doing':'pending',rows:open.filter(row=>!row.goalPath&&row.list===name),addDefaults:{list:name,state:'pending',focused:scopeTab==='focus'}});
  }
  const goalRows=open.filter(row=>!!row.goalPath);
  if(goalRows.length)columns.push({key:'__goals__',title:goalTitle,tone:'doing',rows:goalRows,addDefaults:{}});
 }else if(group==='due'){
  const buckets=new Map<string,WorkbenchRecord[]>();
  for(const row of open){
   const key=taskScheduleBucket(row,today);
   const entries=buckets.get(key);
   if(entries)entries.push(row);else buckets.set(key,[row]);
  }
  for(const column of scheduleColumns(now,today)){
   const rows=buckets.get(column.key)??[];
   if(column.key==='week'&&column.due===undefined&&!rows.length)continue;
   columns.push({...column,rows,addDefaults:{list:defaultList,due:column.due,focused:scopeTab==='focus'}});
  }
 }else{
  columns.push({key:'high',title:'高优先级',tone:'high',rows:open.filter(row=>row.priority==='highest'||row.priority==='high'),addDefaults:{list:defaultList,priority:'high',focused:scopeTab==='focus'}});
  columns.push({key:'medium',title:'中优先级',tone:'medium',rows:open.filter(row=>row.priority==='medium'),addDefaults:{list:defaultList,priority:'medium',focused:scopeTab==='focus'}});
  columns.push({key:'low',title:'低优先级',tone:'low',rows:open.filter(row=>row.priority==='low'||row.priority==='lowest'),addDefaults:{list:defaultList,priority:'low',focused:scopeTab==='focus'}});
  columns.push({key:'normal',title:'普通',tone:'pending',rows:open.filter(row=>row.priority==='normal'),addDefaults:{list:defaultList,priority:'normal',focused:scopeTab==='focus'}});
 }
 return columns;
}
