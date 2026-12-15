import { normalizeLayout, type WorkbenchLayout } from './workbench/layout';
import { normalizeTaskViews, type TaskViewState } from './task-view-settings';
import { normalizeRecordLinks, type RecordLink } from './record-links';
import { normalizePath, stripControlChars } from './source';
import { normalizeTags, type RecordLinkFilter } from './markdown-tokens';
import { calendarDay } from './calendar';

export type Domain = 'overview'|'work'|'learning'|'reading'|'writing';
export type WorkbenchTheme = 'builtin'|'obsidian';
interface SourcePolicy { excludePaths:string[] }
interface TabSettings { id:Domain; name:string; hidden:boolean }
interface CardSettings { id:string; kind:string; tab:Domain; name:string; path:string; heading:string; limit:number }
export interface Target { kind:'note'|'heading'|'folder'|'url'|'command'|'daily'; path:string; heading?:string; line?:number }
export function isFileKind(kind:string):boolean{return kind==='note'||kind==='heading'||kind==='folder';}
export interface OpenHistory { path:string; openedAt:number }
export const RECORD_RANGES=['all','today','week','month'] as const;
export type RecordRange=typeof RECORD_RANGES[number]|'day';
export const RECORD_RANGE_LABELS:Record<RecordRange,string>={all:'全部时间',today:'今天',week:'最近 7 天',month:'最近 30 天',day:'指定日期'};
export const RECORD_PAGE=20;
const RECORD_VIEW_LIMIT_MAX=400;
export interface SectionSettings { records:string; workbench:string; quickTask:string }
export interface DailySourceOverride { folder:string; format:string; template:string }
export interface DistillSettings { defaultFolder:string; includeSourceLink:boolean; markOriginal:boolean }
export interface VaultTasksSettings { enabled:boolean; folders:string[] }
export interface ReviewFrontmatterSettings {
 enabled:boolean;
 property:string;
 doneValues:string[];
 doneWriteValue:string;
 treatMissingAsUndigested:boolean;
 deferProperty:string;
}
export const DEFAULT_REVIEW_DONE_VALUES=['done','digested','archived','read','completed','true'] as const;
export function normalizeFrontmatterKey(value:unknown,fallback:string):string {
 if(typeof value!=='string')return fallback;
 const clean=stripControlChars(value.trim()).replace(/[\r\n:]/g,'').slice(0,48).trim();
 return clean||fallback;
}
export function normalizeDoneValues(raw:unknown):string[] {
 const source=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/[,，\n]/):[];
 const seen=new Set<string>();
 const list:string[]=[];
 for(const item of source){
  const clean=stripControlChars(String(item).trim()).slice(0,40);
  const key=clean.toLocaleLowerCase();
  if(!clean||seen.has(key))continue;
  seen.add(key);list.push(clean);
 }
 return list.length?list:[...DEFAULT_REVIEW_DONE_VALUES];
}
export function defaultReviewFrontmatter():ReviewFrontmatterSettings {
 return {
  enabled:true,
  property:'wb-status',
  doneValues:[...DEFAULT_REVIEW_DONE_VALUES],
  doneWriteValue:'done',
  treatMissingAsUndigested:true,
  deferProperty:'review_after',
 };
}
export function normalizeReviewFrontmatter(raw:unknown):ReviewFrontmatterSettings {
 const defaults=defaultReviewFrontmatter();
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return defaults;
 const value=raw as Partial<Record<keyof ReviewFrontmatterSettings,unknown>>;
 const doneValues=value.doneValues===undefined?defaults.doneValues:normalizeDoneValues(value.doneValues);
 const rawWrite=typeof value.doneWriteValue==='string'?stripControlChars(value.doneWriteValue.trim()).slice(0,40):'';
 const deferRaw=typeof value.deferProperty==='string'?stripControlChars(value.deferProperty.trim()).replace(/[\r\n:]/g,'').slice(0,48).trim():undefined;
 return {
  enabled:value.enabled!==false,
  property:normalizeFrontmatterKey(value.property,defaults.property),
  doneValues,
  doneWriteValue:rawWrite||doneValues[0]||defaults.doneWriteValue,
  treatMissingAsUndigested:value.treatMissingAsUndigested!==false,
  deferProperty:deferRaw===undefined?defaults.deferProperty:deferRaw,
 };
}
export function normalizeRecordLinkFilter(value:unknown):RecordLinkFilter|undefined {
 return value==='web'||value==='wiki'||value==='any'?value:undefined;
}
export interface RecordViewState {text:string;range:typeof RECORD_RANGES[number];limit:number;tags?:string[];note?:string;starred?:boolean;link?:RecordLinkFilter;order?:'asc'|'desc'}
export function normalizeSectionHeading(value:unknown,fallback:string):string {
 if(typeof value!=='string')return fallback;
 const clean=stripControlChars(value.trim().replace(/^#+\s*/,'')).slice(0,40);
 return clean||fallback;
}
export function normalizeSections(raw:unknown):SectionSettings {
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {records?:unknown;workbench?:unknown;quickTask?:unknown};
 return {
  records:normalizeSectionHeading(value.records,'记录'),
  workbench:normalizeSectionHeading(value.workbench,'工作台'),
  quickTask:normalizeSectionHeading(value.quickTask,'待跟进'),
 };
}
export function normalizeDailySource(raw:unknown):DailySourceOverride {
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {folder?:unknown;format?:unknown;template?:unknown};
 const folder=typeof value.folder==='string'?normalizePath(value.folder)||'':'';
 const format=typeof value.format==='string'?stripControlChars(value.format.trim()).slice(0,60):'';
 const template=typeof value.template==='string'?normalizePath(value.template)||'':'';
 return {folder,format,template};
}
export function normalizeDistillSettings(raw:unknown):DistillSettings {
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {defaultFolder?:unknown;includeSourceLink?:unknown;markOriginal?:unknown};
 const defaultFolder=typeof value.defaultFolder==='string'?normalizePath(value.defaultFolder)||'':'';
 return {
  defaultFolder,
  includeSourceLink:value.includeSourceLink!==false,
  markOriginal:value.markOriginal!==false,
 };
}
export function normalizeFolderList(raw:unknown):string[] {
 if(!Array.isArray(raw))return [];
 const seen=new Set<string>();const list:string[]=[];
 for(const item of raw){
  if(typeof item!=='string')continue;
  const path=normalizePath(item);
  if(!path||seen.has(path))continue;
  seen.add(path);list.push(path);
 }
 return list;
}
export function normalizeVaultTasks(raw:unknown):VaultTasksSettings {
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {enabled?:unknown;folders?:unknown};
 return {enabled:!!value.enabled,folders:normalizeFolderList(value.folders)};
}
export function normalizeStaleDays(value:unknown):number {
 return typeof value==='number'&&Number.isInteger(value)&&value>=0?Math.min(365,value):14;
}
export function normalizeRecordView(raw:unknown):RecordViewState {
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {text?:unknown;range?:unknown;limit?:unknown;tags?:unknown;note?:unknown;starred?:unknown;link?:unknown;order?:unknown};
 const limit=value.limit;
 const tags=normalizeTags(value.tags);
 const note=typeof value.note==='string'?normalizePath(value.note):null;
 const link=normalizeRecordLinkFilter(value.link);
 return {
  text:typeof value.text==='string'?value.text:'',
  range:RECORD_RANGES.find(candidate=>candidate===value.range)??'all',
  limit:typeof limit==='number'&&Number.isInteger(limit)&&limit>0?Math.min(RECORD_VIEW_LIMIT_MAX,limit):RECORD_PAGE,
  ...(tags.length?{tags}:{}),
  ...(note?{note}:{}),
  ...(value.starred===true?{starred:true}:{}),
  ...(link?{link}:{}),
  ...(value.order==='asc'?{order:'asc' as const}:{}),
 };
}
export const MAX_SAVED_RECORD_FILTERS=8;
export interface SavedRecordFilter {name:string;text:string;tags:string[];range:RecordRange;date?:string;note?:string;starred?:boolean;link?:RecordLinkFilter}
export function normalizeSavedRecordFilters(value:unknown):SavedRecordFilter[]{
 if(!Array.isArray(value))return [];
 const filters:SavedRecordFilter[]=[];
 const names=new Set<string>();
 for(const entry of value){
  if(!entry||typeof entry!=='object')continue;
  const raw=entry as {name?:unknown;range?:unknown;date?:unknown};
  if(typeof raw.name!=='string')continue;
  const name=raw.name.trim().slice(0,36);
  const key=name.toLocaleLowerCase();
  if(!name||names.has(key))continue;
  names.add(key);
  const base=normalizeRecordView(entry);
  const date=raw.range==='day'&&typeof raw.date==='string'?calendarDay(raw.date):undefined;
  filters.push({name,text:base.text,tags:base.tags??[],range:date?'day':base.range,...(date?{date}:{}),...(base.note?{note:base.note}:{}),...(base.starred?{starred:true}:{}),...(base.link?{link:base.link}:{})});
  if(filters.length>=MAX_SAVED_RECORD_FILTERS)break;
 }
 return filters;
}
export function normalizeWipLimit(value:unknown):number {
 return typeof value==='number'&&Number.isInteger(value)&&value>=0?Math.min(99,value):3;
}
export interface HomeSettings {
 policy:SourcePolicy; tabs:TabSettings[]; cards:CardSettings[]; openOnStartup:boolean; theme:WorkbenchTheme;
 history:OpenHistory[]; recordLinks:RecordLink[]; savedRecordFilters:SavedRecordFilter[]; wipLimit:number;
 sections:SectionSettings; dailySource:DailySourceOverride;
 onboardingDismissed:boolean; distill:DistillSettings;
 reviewVaultFolders:string[]; reviewFrontmatter:ReviewFrontmatterSettings; staleDays:number; staleDismissedDate?:string; vaultTasks:VaultTasksSettings; sidebarLinkActive:boolean; noteAnnotationDecorations:boolean;
 longTermGoalsFolder:string;
 lastGoalPath?:string;
 featureSettings:Record<string,unknown>; layout:WorkbenchLayout; taskViews:Record<string,TaskViewState>; recordView:RecordViewState; recordPrivacy:boolean;
}
export function defaultSettings():HomeSettings {return {
 policy:{excludePaths:[]},openOnStartup:false,theme:'builtin',
 tabs:([{id:'overview',name:'总览'},{id:'work',name:'工作'},{id:'learning',name:'学习'},{id:'reading',name:'阅读'},{id:'writing',name:'写作'}] as const).map(t=>({...t,hidden:false})),
 cards:[['focus','今日聚焦','overview'],['queue','任务队列','overview'],['inbox','Inbox','overview'],['domains','领域入口','overview'],['work','当前工作','overview'],['learning','继续学习','overview'],['reading','阅读资料','overview'],['growth','成长实践','overview'],['writing','写作入口','overview'],['work','当前工作集','work'],['learning','课程与学习记录','learning'],['growth','成长实践','learning'],['reading','阅读资料','reading'],['writing','写作入口','writing']].map(([kind,name,tab])=>({id:kind+'-'+tab,kind,tab:tab as Domain,name,path:'',heading:'',limit:3})),
 history:[],recordLinks:[],savedRecordFilters:[],wipLimit:3,
 sections:{records:'记录',workbench:'工作台',quickTask:'待跟进'},
 dailySource:{folder:'',format:'',template:''},
 onboardingDismissed:false,
 distill:{defaultFolder:'',includeSourceLink:true,markOriginal:true},
 reviewVaultFolders:[],
 reviewFrontmatter:defaultReviewFrontmatter(),
 staleDays:14,
 vaultTasks:{enabled:false,folders:[]},
 longTermGoalsFolder:'',
 sidebarLinkActive:true,
 noteAnnotationDecorations:true,
 featureSettings:{},layout:normalizeLayout(undefined),taskViews:{},recordView:{text:'',range:'all',limit:RECORD_PAGE},recordPrivacy:false
};}
export function restoreSettings(raw:Partial<HomeSettings>|null):HomeSettings {
 const defaults=defaultSettings(); if(!raw)return defaults;
 const value={...defaults,...raw,featureSettings:{...raw.featureSettings}};
 value.theme=raw.theme==='obsidian'?'obsidian':defaults.theme;
 delete (value as Record<string,unknown>).shortcuts;
 delete (value as Record<string,unknown>).work;
 value.policy={excludePaths:(raw.policy?.excludePaths??[]).filter((path):path is string=>typeof path==='string')};
 value.tabs=defaults.tabs.map(t=>({...t,...raw.tabs?.find(x=>x.id===t.id),hidden:t.id==='overview'?false:!!raw.tabs?.find(x=>x.id===t.id)?.hidden})).sort((a,b)=>{const order=raw.tabs?.map(t=>t.id)||defaults.tabs.map(t=>t.id);return order.indexOf(a.id)-order.indexOf(b.id);});
 value.cards=(raw.cards||defaults.cards).map(c=>({...c,limit:Math.min(6,Math.max(1,Math.trunc(c.limit)||3))}));
 const hasQueue=value.cards.some(c=>c.kind==='queue');let migrated=false;
 value.cards=value.cards.flatMap(c=>{
  if(c.kind!=='today'&&c.kind!=='tasks')return [c];
  if(hasQueue||migrated)return [];
  migrated=true;return [{...c,kind:'queue',name:['今日行动','历史待跟进'].includes(c.name)?'任务队列':c.name,path:'',heading:''}];});
 const legacyWindow=(raw.featureSettings as {tasks?:{window?:number}}|undefined)?.tasks?.window;
 if(value.featureSettings.queue===undefined&&typeof legacyWindow==='number')value.featureSettings.queue={window:legacyWindow};
 value.layout=normalizeLayout(raw.layout);
 value.taskViews=normalizeTaskViews(raw.taskViews);
 value.recordView=normalizeRecordView(raw.recordView);
 value.recordPrivacy=!!raw.recordPrivacy;
 value.recordLinks=normalizeRecordLinks(raw.recordLinks);
 value.savedRecordFilters=normalizeSavedRecordFilters(raw.savedRecordFilters);
 value.wipLimit=normalizeWipLimit(raw.wipLimit);
 value.sections=normalizeSections(raw.sections);
 value.dailySource=normalizeDailySource(raw.dailySource);
 value.onboardingDismissed=!!raw.onboardingDismissed;
 value.distill=normalizeDistillSettings(raw.distill);
 value.reviewVaultFolders=normalizeFolderList(raw.reviewVaultFolders);
 value.reviewFrontmatter=normalizeReviewFrontmatter(raw.reviewFrontmatter);
 value.staleDismissedDate=typeof raw.staleDismissedDate==='string'?calendarDay(raw.staleDismissedDate):undefined;
 value.staleDays=normalizeStaleDays(raw.staleDays);
 value.vaultTasks=normalizeVaultTasks(raw.vaultTasks);
 value.longTermGoalsFolder=typeof raw.longTermGoalsFolder==='string'?normalizePath(raw.longTermGoalsFolder)??'':'';
 value.lastGoalPath=typeof raw.lastGoalPath==='string'?normalizePath(raw.lastGoalPath)??undefined:undefined;
 value.sidebarLinkActive=raw.sidebarLinkActive!==false;
 value.noteAnnotationDecorations=raw.noteAnnotationDecorations!==false;
 value.history=normalizeHistory(raw.history);
 const reading=value.featureSettings.reading as Record<string,unknown>|undefined;
 if(reading&&typeof reading==='object'&&Object.hasOwn(reading,'queue')){const next={...reading};delete next.queue;value.featureSettings.reading=next;}
 return value;
}
export function normalizeHistory(raw:unknown):OpenHistory[] {
 if(!Array.isArray(raw))return [];
 const seen=new Set<string>();const result:OpenHistory[]=[];
 for(const item of raw){if(!item||typeof item!=='object')continue;const record=item as {path?:unknown;openedAt?:unknown};const path=typeof record.path==='string'?normalizePath(record.path):null;if(!path||seen.has(path))continue;seen.add(path);const openedAt=record.openedAt;result.push({path,openedAt:typeof openedAt==='number'&&Number.isFinite(openedAt)?openedAt:0});}
 return result.sort((a,b)=>b.openedAt-a.openedAt).slice(0,50);
}
export const VIEW_STATE_KEYS=['layout','taskViews','recordView','recordPrivacy','staleDismissedDate','lastGoalPath'] as const;
export type ViewSnapshot=Pick<HomeSettings,typeof VIEW_STATE_KEYS[number]>;
export function viewStateSnapshot(settings:HomeSettings):ViewSnapshot{return structuredClone({layout:settings.layout,taskViews:settings.taskViews,recordView:settings.recordView,recordPrivacy:!!settings.recordPrivacy,...(settings.staleDismissedDate?{staleDismissedDate:settings.staleDismissedDate}:{}),...(settings.lastGoalPath?{lastGoalPath:settings.lastGoalPath}:{})});}
export function sharedSettingsSnapshot(settings:HomeSettings):Partial<HomeSettings>{
 const snapshot:Partial<HomeSettings>=structuredClone(settings);
 delete snapshot.history;
 for(const key of VIEW_STATE_KEYS)delete snapshot[key];
 return snapshot;
}
export function applyViewState(settings:HomeSettings,raw:unknown):boolean{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
 const value=raw as Partial<HomeSettings>;
 if(!VIEW_STATE_KEYS.some(key=>Object.hasOwn(value,key)))return false;
 if(Object.hasOwn(value,'staleDismissedDate'))settings.staleDismissedDate=typeof value.staleDismissedDate==='string'?calendarDay(value.staleDismissedDate):undefined;
 if(Object.hasOwn(value,'lastGoalPath'))settings.lastGoalPath=typeof value.lastGoalPath==='string'?normalizePath(value.lastGoalPath)??undefined:undefined;
 if(Object.hasOwn(value,'layout'))settings.layout=normalizeLayout(value.layout);
 if(Object.hasOwn(value,'taskViews'))settings.taskViews=normalizeTaskViews(value.taskViews);
 if(Object.hasOwn(value,'recordView'))settings.recordView=normalizeRecordView(value.recordView);
 if(Object.hasOwn(value,'recordPrivacy'))settings.recordPrivacy=!!value.recordPrivacy;
 return true;
}
export type LegacyViewSnapshot=Partial<Record<keyof ViewSnapshot,unknown>>;
export function legacyViewSnapshot(raw:unknown):LegacyViewSnapshot|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const value=raw as LegacyViewSnapshot;
 const keys=VIEW_STATE_KEYS.filter(key=>Object.hasOwn(value,key));
 if(!keys.length)return null;
 return structuredClone(Object.fromEntries(keys.map(key=>[key,value[key]])));
}
