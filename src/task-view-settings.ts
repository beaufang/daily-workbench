export const TASK_PRIORITIES=['highest','high','medium','normal','low','lowest'] as const;
export type Priority=typeof TASK_PRIORITIES[number];
export const BOARD_GROUPS=['stage','list','priority','due'] as const;
export type BoardGroup=typeof BOARD_GROUPS[number];
export const BOARD_DAYS=[30,90,180] as const;
export type BoardDays=typeof BOARD_DAYS[number];
export interface WorkbenchQuery {text:string;boardDays?:BoardDays;priority:'all'|Priority;date:'all'|'overdue'|'dated'|'undated';sort:'source'|'manual'|'completed'|'due'|'priority'|'title';tag?:string}
export const emptyQuery=():WorkbenchQuery=>({text:'',priority:'all',date:'all',sort:'source'});
export type CompletedRange='all'|'today'|'week';
export const TASK_PAGE=8;
export type TaskFilterState='active'|'doing'|'done'|'abandoned'|'paused';
export interface TaskViewState {query:WorkbenchQuery;state:TaskFilterState;range:CompletedRange;limit:number}
export const emptyTaskView=():TaskViewState=>({query:emptyQuery(),state:'active',range:'all',limit:TASK_PAGE});
export function normalizeTaskViews(raw:unknown):Record<string,TaskViewState>{
 const result:Record<string,TaskViewState>={};
 if(!raw||typeof raw!=='object')return result;
 const levels:('all'|Priority)[]=['all',...TASK_PRIORITIES];
 const dates:WorkbenchQuery['date'][]=['all','overdue','dated','undated'];
 const sorts:WorkbenchQuery['sort'][]=['source','manual','completed','due','priority','title'];
 const states:TaskFilterState[]=['active','doing','done','abandoned','paused'];
 for(const [key,value] of Object.entries(raw as Record<string,unknown>)){
  if(!key||!value||typeof value!=='object'||Array.isArray(value))continue;
  const entry=value as {query?:unknown;state?:unknown;range?:unknown;limit?:unknown};
  const query=(entry.query??{}) as Record<string,unknown>;
  const boardDays=BOARD_DAYS.find(days=>days===query.boardDays);
  const tag=typeof query.tag==='string'&&query.tag.startsWith('#')&&query.tag.length<=121?query.tag.toLocaleLowerCase():'';
  const limit=typeof entry.limit==='number'&&Number.isFinite(entry.limit)?Math.min(400,Math.max(TASK_PAGE,Math.trunc(entry.limit))):TASK_PAGE;
  result[key]={
   query:{
    text:typeof query.text==='string'?query.text:'',
    priority:levels.includes(query.priority as 'all'|Priority)?query.priority as 'all'|Priority:'all',
    date:dates.includes(query.date as WorkbenchQuery['date'])?query.date as WorkbenchQuery['date']:'all',
    sort:sorts.includes(query.sort as WorkbenchQuery['sort'])?query.sort as WorkbenchQuery['sort']:'source',
    ...(tag?{tag}:{}),
    ...(boardDays?{boardDays}:{}),
   },
   state:states.includes(entry.state as TaskFilterState)?entry.state as TaskFilterState:'active',
   range:entry.range==='today'||entry.range==='week'?entry.range:'all',
   limit,
  };
 }
 return result;
}
