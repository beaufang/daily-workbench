import { navigationPrefs, type NavigationPrefs } from './navigation';
import { normalizeLayout, type WorkbenchLayout } from './workbench/layout';
import { normalizeTaskViews, type TaskViewState } from './task-view-settings';
import { normalizeRecordLinks, type RecordLink } from './record-links';
import { normalizePath, stripControlChars } from './source';
import { normalizeTags, type RecordLinkFilter } from './markdown-tokens';
import { calendarDay } from './calendar';

export type WorkbenchTheme = 'builtin'|'obsidian';
interface SourcePolicy { excludePaths:string[] }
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
export interface PeriodNoteTarget { folder:string; format:string; template:string }
export interface PeriodNotesSettings { heading:string; weekly:PeriodNoteTarget; monthly:PeriodNoteTarget; yearly:PeriodNoteTarget }
export interface SandboxFileRecord { path:string; hash:string; marker:string }
export interface OnboardingSandboxState { folder:string; files:SandboxFileRecord[]; goalPath?:string; annotationPath?:string; annotationVersion?:string }
export interface DistillSettings { defaultFolder:string; includeSourceLink:boolean; markOriginal:boolean }
export interface VaultTasksSettings { enabled:boolean; folders:string[] }
export interface ReviewFrontmatterSettings {
 enabled:boolean;
 property:string;
 pendingValues:string[];
 deferProperty:string;
}
export const DEFAULT_REVIEW_PENDING_VALUES=['todo','unread','reading','false'] as const;
export function normalizeFrontmatterKey(value:unknown,fallback:string):string {
 if(typeof value!=='string')return fallback;
 const clean=stripControlChars(value.trim()).replace(/[\r\n:]/g,'').slice(0,48).trim();
 return clean||fallback;
}
export function normalizePendingValues(raw:unknown):string[] {
 const source=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/[,，\n]/):[];
 const seen=new Set<string>();
 const list:string[]=[];
 for(const item of source){
  const clean=stripControlChars(String(item).trim()).slice(0,40);
  const key=clean.toLocaleLowerCase();
  if(!clean||seen.has(key))continue;
  seen.add(key);list.push(clean);
 }
 return list.length?list:[...DEFAULT_REVIEW_PENDING_VALUES];
}
export function defaultReviewFrontmatter():ReviewFrontmatterSettings {
 return {
  enabled:true,
  property:'wb-status',
  pendingValues:[...DEFAULT_REVIEW_PENDING_VALUES],
  deferProperty:'review_after',
 };
}
export function normalizeReviewFrontmatter(raw:unknown):ReviewFrontmatterSettings {
 const defaults=defaultReviewFrontmatter();
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return defaults;
 const value=raw as Partial<Record<keyof ReviewFrontmatterSettings,unknown>>;
 const pendingValues=value.pendingValues===undefined?defaults.pendingValues:normalizePendingValues(value.pendingValues);
 const deferRaw=typeof value.deferProperty==='string'?stripControlChars(value.deferProperty.trim()).replace(/[\r\n:]/g,'').slice(0,48).trim():undefined;
 return {
  enabled:value.enabled!==false,
  property:normalizeFrontmatterKey(value.property,defaults.property),
  pendingValues,
  deferProperty:deferRaw===undefined?defaults.deferProperty:deferRaw,
 };
}
export type RecordKindFilter='annotation'|'reply'|'quote'|'attachment'|'task'|'task-open';
export type RecordAnnotationKindFilter='quote'|'question'|'disagree'|'action'|'none';
export type RecordDistillFilter='undistilled'|'distilled';
export function normalizeRecordLinkFilter(value:unknown):RecordLinkFilter|undefined {
 return value==='web'||value==='wiki'||value==='any'?value:undefined;
}
export function normalizeRecordKindFilter(value:unknown):RecordKindFilter|undefined {
 return value==='annotation'||value==='reply'||value==='quote'||value==='attachment'||value==='task'||value==='task-open'?value:undefined;
}
export function normalizeRecordAnnotationKindFilter(value:unknown):RecordAnnotationKindFilter|undefined {
 return value==='quote'||value==='question'||value==='disagree'||value==='action'||value==='none'?value:undefined;
}
export function normalizeRecordDistillFilter(value:unknown):RecordDistillFilter|undefined {
 return value==='undistilled'||value==='distilled'?value:undefined;
}
export interface RecordViewState {text:string;range:typeof RECORD_RANGES[number];limit:number;tags?:string[];note?:string;starred?:boolean;link?:RecordLinkFilter;kind?:RecordKindFilter;annKind?:RecordAnnotationKindFilter;distill?:RecordDistillFilter;order?:'asc'|'desc'}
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
export function defaultPeriodNotes():PeriodNotesSettings {
 return {
  heading:'周期复盘',
  weekly:{folder:'',format:'',template:''},
  monthly:{folder:'',format:'',template:''},
  yearly:{folder:'',format:'',template:''},
 };
}
export function normalizePeriodNoteTarget(raw:unknown):PeriodNoteTarget {
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {folder?:unknown;format?:unknown;template?:unknown};
 const folder=typeof value.folder==='string'?normalizePath(value.folder)||'':'';
 const format=typeof value.format==='string'?stripControlChars(value.format.trim()).slice(0,60):'';
 const template=typeof value.template==='string'?normalizePath(value.template)||'':'';
 return {folder,format,template};
}
export function normalizePeriodNotes(raw:unknown):PeriodNotesSettings {
 const defaults=defaultPeriodNotes();
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return defaults;
 const value=raw as Partial<Record<keyof PeriodNotesSettings,unknown>>;
 return {
  heading:normalizeSectionHeading(value.heading,defaults.heading),
  weekly:normalizePeriodNoteTarget(value.weekly),
  monthly:normalizePeriodNoteTarget(value.monthly),
  yearly:normalizePeriodNoteTarget(value.yearly),
 };
}
export function normalizeOnboardingSandbox(raw:unknown):OnboardingSandboxState|undefined {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return undefined;
 const value=raw as Partial<OnboardingSandboxState>;
 const folder=typeof value.folder==='string'?normalizePath(value.folder):null;
 if(!folder)return undefined;
 const rawFiles=Array.isArray(value.files)?value.files:[];
 const files:SandboxFileRecord[]=[];
 for(const item of rawFiles){
  if(!item||typeof item!=='object')continue;
  const entry=item as Partial<SandboxFileRecord>;
  const path=typeof entry.path==='string'?normalizePath(entry.path):null;
  const hash=typeof entry.hash==='string'?entry.hash.trim():'';
  const marker=typeof entry.marker==='string'?entry.marker.trim():'';
  if(!path||!hash||!marker||!path.startsWith(folder+'/'))continue;
  files.push({path,hash,marker});
 }
 if(!files.length)return undefined;
 const goalPath=typeof value.goalPath==='string'?normalizePath(value.goalPath)??undefined:undefined;
 const annotationPath=typeof value.annotationPath==='string'?normalizePath(value.annotationPath)??undefined:undefined;
 const annotationVersion=typeof value.annotationVersion==='string'&&value.annotationVersion?value.annotationVersion:undefined;
 return {folder,files,...(goalPath?{goalPath}:{}),...(annotationPath&&annotationVersion?{annotationPath,annotationVersion}:{})};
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
 const value=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as {text?:unknown;range?:unknown;limit?:unknown;tags?:unknown;note?:unknown;starred?:unknown;link?:unknown;kind?:unknown;annKind?:unknown;distill?:unknown;order?:unknown};
 const limit=value.limit;
 const tags=normalizeTags(value.tags);
 const note=typeof value.note==='string'?normalizePath(value.note):null;
 const link=normalizeRecordLinkFilter(value.link);
 const kind=normalizeRecordKindFilter(value.kind);
 const annKind=kind==='annotation'?normalizeRecordAnnotationKindFilter(value.annKind):undefined;
 const distill=normalizeRecordDistillFilter(value.distill);
 return {
  text:typeof value.text==='string'?value.text:'',
  range:RECORD_RANGES.find(candidate=>candidate===value.range)??'all',
  limit:typeof limit==='number'&&Number.isInteger(limit)&&limit>0?Math.min(RECORD_VIEW_LIMIT_MAX,limit):RECORD_PAGE,
  ...(tags.length?{tags}:{}),
  ...(note?{note}:{}),
  ...(value.starred===true?{starred:true}:{}),
  ...(link?{link}:{}),
  ...(kind?{kind}:{}),
  ...(annKind?{annKind}:{}),
  ...(distill?{distill}:{}),
  ...(value.order==='asc'?{order:'asc' as const}:{}),
 };
}
export const MAX_SAVED_RECORD_FILTERS=8;
export interface SavedRecordFilter {name:string;text:string;tags:string[];range:RecordRange;date?:string;note?:string;starred?:boolean;link?:RecordLinkFilter;kind?:RecordKindFilter;annKind?:RecordAnnotationKindFilter;distill?:RecordDistillFilter}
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
  filters.push({name,text:base.text,tags:base.tags??[],range:date?'day':base.range,...(date?{date}:{}),...(base.note?{note:base.note}:{}),...(base.starred?{starred:true}:{}),...(base.link?{link:base.link}:{}),...(base.kind?{kind:base.kind}:{}),...(base.annKind?{annKind:base.annKind}:{}),...(base.distill?{distill:base.distill}:{})});
  if(filters.length>=MAX_SAVED_RECORD_FILTERS)break;
 }
 return filters;
}
export function normalizeWipLimit(value:unknown):number {
 return typeof value==='number'&&Number.isInteger(value)&&value>=0?Math.min(99,value):3;
}
export const MAX_SHARE_AUTHOR=30;
export function normalizeShareAuthor(value:unknown):string {
 if(typeof value!=='string')return '';
 return stripControlChars(value.replace(/[\r\n]+/g,' ')).trim().slice(0,MAX_SHARE_AUTHOR).trim();
}
export interface HomeSettings {
 policy:SourcePolicy; openOnStartup:boolean; theme:WorkbenchTheme;
 history:OpenHistory[]; recordLinks:RecordLink[]; savedRecordFilters:SavedRecordFilter[]; wipLimit:number;
 shareAuthor:string;
 sections:SectionSettings; dailySource:DailySourceOverride; periodNotes:PeriodNotesSettings;
 onboardingDismissed:boolean; onboardingSandbox?:OnboardingSandboxState; distill:DistillSettings;
 reviewVaultFolders:string[]; reviewFrontmatter:ReviewFrontmatterSettings; staleDays:number; staleDismissedDate?:string; vaultTasks:VaultTasksSettings; sidebarLinkActive:boolean; noteAnnotationDecorations:boolean; autoFetchLinkTitle:boolean;
 longTermGoalsFolder:string;
 projectGoalTasks:boolean;
 focusChime:boolean;
 protocolEnabled:boolean;
 linkedGoalPaths:string[];
 lastGoalPath?:string;
 navigation?:NavigationPrefs;
 featureSettings:Record<string,unknown>; layout:WorkbenchLayout; taskViews:Record<string,TaskViewState>; recordView:RecordViewState; recordPrivacy:boolean;
}
export function defaultSettings():HomeSettings {return {
 policy:{excludePaths:[]},openOnStartup:false,theme:'obsidian',
 history:[],recordLinks:[],savedRecordFilters:[],wipLimit:3,shareAuthor:'',
 sections:{records:'记录',workbench:'工作台',quickTask:'待跟进'},
 dailySource:{folder:'',format:'',template:''},
 periodNotes:defaultPeriodNotes(),
 onboardingDismissed:false,
 distill:{defaultFolder:'',includeSourceLink:true,markOriginal:true},
 reviewVaultFolders:[],
 reviewFrontmatter:defaultReviewFrontmatter(),
 staleDays:14,
 vaultTasks:{enabled:false,folders:[]},
 longTermGoalsFolder:'',projectGoalTasks:true,focusChime:false,protocolEnabled:true,linkedGoalPaths:[],
 sidebarLinkActive:true,
 noteAnnotationDecorations:true,
 autoFetchLinkTitle:true,
 featureSettings:{},layout:normalizeLayout(undefined),taskViews:{},recordView:{text:'',range:'all',limit:RECORD_PAGE},recordPrivacy:false
};}
export function restoreSettings(raw:Partial<HomeSettings>|null):HomeSettings {
 const defaults=defaultSettings(); if(!raw)return defaults;
 const value={...defaults,...raw,featureSettings:{...raw.featureSettings}};
 value.theme=raw.theme==='builtin'?'builtin':defaults.theme;
 delete (value as Record<string,unknown>).shortcuts;
 delete (value as Record<string,unknown>).work;
 delete (value as Record<string,unknown>).tabs;
 delete (value as Record<string,unknown>).cards;
 value.policy={excludePaths:(Array.isArray(raw.policy?.excludePaths)?raw.policy.excludePaths:[]).filter((path):path is string=>typeof path==='string')};
 const legacyWindow=(raw.featureSettings as {tasks?:{window?:number}}|undefined)?.tasks?.window;
 if(value.featureSettings.queue===undefined&&typeof legacyWindow==='number')value.featureSettings.queue={window:legacyWindow};
 if(raw.navigation)value.navigation=navigationPrefs(raw.navigation);
 value.layout=normalizeLayout(raw.layout);
 value.taskViews=normalizeTaskViews(raw.taskViews);
 value.recordView=normalizeRecordView(raw.recordView);
 value.recordPrivacy=!!raw.recordPrivacy;
 value.recordLinks=normalizeRecordLinks(raw.recordLinks);
 value.savedRecordFilters=normalizeSavedRecordFilters(raw.savedRecordFilters);
 value.wipLimit=normalizeWipLimit(raw.wipLimit);
 value.shareAuthor=normalizeShareAuthor(raw.shareAuthor);
 value.sections=normalizeSections(raw.sections);
 value.dailySource=normalizeDailySource(raw.dailySource);
 value.periodNotes=normalizePeriodNotes(raw.periodNotes);
 value.onboardingDismissed=!!raw.onboardingDismissed;
 value.onboardingSandbox=normalizeOnboardingSandbox(raw.onboardingSandbox);
 value.distill=normalizeDistillSettings(raw.distill);
 value.reviewVaultFolders=normalizeFolderList(raw.reviewVaultFolders);
 value.reviewFrontmatter=normalizeReviewFrontmatter(raw.reviewFrontmatter);
 value.staleDismissedDate=typeof raw.staleDismissedDate==='string'?calendarDay(raw.staleDismissedDate):undefined;
 value.staleDays=normalizeStaleDays(raw.staleDays);
 value.vaultTasks=normalizeVaultTasks(raw.vaultTasks);
 value.linkedGoalPaths=normalizeFolderList(raw.linkedGoalPaths).filter(path=>/\.md$/i.test(path));
 value.longTermGoalsFolder=typeof raw.longTermGoalsFolder==='string'?normalizePath(raw.longTermGoalsFolder)??'':'';
 value.projectGoalTasks=raw.projectGoalTasks!==false;
 value.focusChime=raw.focusChime===true;
 value.protocolEnabled=raw.protocolEnabled!==false;
 value.lastGoalPath=typeof raw.lastGoalPath==='string'?normalizePath(raw.lastGoalPath)??undefined:undefined;
 value.sidebarLinkActive=raw.sidebarLinkActive!==false;
 value.noteAnnotationDecorations=raw.noteAnnotationDecorations!==false;
 value.autoFetchLinkTitle=raw.autoFetchLinkTitle!==false;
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
export const VIEW_STATE_KEYS=['layout','taskViews','recordView','recordPrivacy','staleDismissedDate','lastGoalPath','navigation'] as const;
export type ViewSnapshot=Pick<HomeSettings,typeof VIEW_STATE_KEYS[number]>;
export function viewStateSnapshot(settings:HomeSettings):ViewSnapshot{return structuredClone({...(settings.navigation?{navigation:settings.navigation}:{}),layout:settings.layout,taskViews:settings.taskViews,recordView:settings.recordView,recordPrivacy:!!settings.recordPrivacy,...(settings.staleDismissedDate?{staleDismissedDate:settings.staleDismissedDate}:{}),...(settings.lastGoalPath?{lastGoalPath:settings.lastGoalPath}:{})});}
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
 if(Object.hasOwn(value,'navigation'))settings.navigation=navigationPrefs(value.navigation);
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
