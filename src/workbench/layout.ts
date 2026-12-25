import { BOARD_GROUPS, type BoardGroup } from '../task-view-settings';
export type WorkspaceMode='dual'|'records'|'tasks';
export interface WorkbenchLayout {mode:WorkspaceMode;splitRatio:number;boardGroup:BoardGroup;recordsRailCollapsed?:boolean;includeGoalTasks?:boolean}
export const DEFAULT_SPLIT=42;
export const MIN_SPLIT=28;
export const MAX_SPLIT=68;
export const MIN_ROW=240;
export const MODES:WorkspaceMode[]=['dual','records','tasks'];
export const MODE_LABELS:Record<WorkspaceMode,string>={dual:'双栏',records:'记录',tasks:'任务'};
export const BOARD_GROUP_LABELS:Record<BoardGroup,string>={stage:'按状态',list:'按清单',priority:'按优先级',due:'按排期'};
export function defaultLayout():WorkbenchLayout{return {mode:'dual',splitRatio:DEFAULT_SPLIT,boardGroup:'stage'};}
export function clampSplit(ratio:number):number{
 if(!Number.isFinite(ratio))return DEFAULT_SPLIT;
 return Math.round(Math.max(MIN_SPLIT,Math.min(MAX_SPLIT,ratio))*10)/10;
}
export function clampSize(value:number,total:number,min:number):number{return Math.max(min,Math.min(value,total-min));}
function collectLegacyMods(node:unknown,depth:number):string[]{
 if(!node||typeof node!=='object'||depth>6)return [];
 const entry=node as {t?:unknown;mod?:unknown;a?:unknown;b?:unknown};
 if(entry.t==='pane'&&typeof entry.mod==='string')return [entry.mod];
 if(entry.t==='split')return [...collectLegacyMods(entry.a,depth+1),...collectLegacyMods(entry.b,depth+1)];
 return [];
}
export function normalizeLayout(raw:unknown):WorkbenchLayout{
 const fallback=defaultLayout();
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fallback;
 const entry=raw as {mode?:unknown;splitRatio?:unknown;boardGroup?:unknown;recordsRailCollapsed?:unknown;includeGoalTasks?:unknown;tree?:unknown};
 if(typeof entry.mode==='string'&&MODES.includes(entry.mode as WorkspaceMode)){
  const splitRatio=typeof entry.splitRatio==='number'?clampSplit(entry.splitRatio):DEFAULT_SPLIT;
  const boardGroup=BOARD_GROUPS.find(group=>group===entry.boardGroup)??'stage';
  return {mode:entry.mode as WorkspaceMode,splitRatio,boardGroup,...(entry.recordsRailCollapsed===true?{recordsRailCollapsed:true}:{}),...(entry.includeGoalTasks===true?{includeGoalTasks:true}:{})};
 }
 const legacySource='tree' in entry?entry.tree:raw;
 const mods=collectLegacyMods(legacySource,0);
 if(mods.length===1&&mods[0]==='records')return {...fallback,mode:'records'};
 if(mods.length===1&&mods[0]==='tasks')return {...fallback,mode:'tasks'};
 return fallback;
}
