import { calendarDate, calendarShiftParts } from './capture-service';
import type { HomeDataService } from './data-service';
import { markdownLines } from './markdown';
import { hasTag, markdownProse, markdownTags, matchesRecordLinkFilter, type RecordLinkFilter } from './markdown-tokens';
import { parseNoteAnnotation, type AnnotationKind, type NoteAnnotation } from './note-annotations';
import { recordInRange } from './record-calendar';
import { matchesRecordQuery, parseRecordQuery, searchableRecordText } from './record-search';
import { parseAnnotationLink, type RecordEntry } from './record-service';
import { recordMentionPaths } from './record-topics';
import type { RecordLinkedTasks } from './related-records';
import type { RecordAnnotationKindFilter, RecordDistillFilter, RecordKindFilter, RecordRange } from './settings';

export const recordId=(row:Pick<RecordEntry,'path'|'line'>)=>row.path+'#'+row.line;
export const recordKey=(row:Pick<RecordEntry,'path'|'line'>)=>'record-menu-'+recordId(row);
export const recordPartKey=(row:Pick<RecordEntry,'path'|'line'>,part:string)=>recordKey(row)+':'+part;

export interface AnnotationMeta {
 today:string;
 annotationIndex:Map<string,RecordEntry[]>;
 annotationLinks:Map<string,{file:string;anchor:string}>;
 annotationMissing:Set<string>;
 annotationSource:Map<string,RecordEntry>;
 noteAnnotations:Map<string,NoteAnnotation>;
}

export interface DayGroupModel {
 date:string;
 rel:string;
 sub:string;
 count:number;
 rows:RecordEntry[];
}

export interface RecordFacetCounts {
 annotation:number;
 annKinds:Record<AnnotationKind|'none',number>;
 reply:number;
 quote:number;
 attachment:number;
 task:number;
 taskOpen:number;
 distilled:number;
 undistilled:number;
}

const attachmentCache=new WeakMap<RecordEntry,{text:string;has:boolean}>();
const quoteBlockCache=new WeakMap<RecordEntry,{text:string;isNoteAnn:boolean;has:boolean}>();
const WIKI_EMBED_PATTERN=/!\[\[[^\]\r\n]+\]\]/;
const MD_IMAGE_PATTERN=/!\[[^\]\r\n]*\]\([^\r\n)]+\)/;

export function hasRecordAttachment(record:RecordEntry):boolean {
 const cached=attachmentCache.get(record);
 if(cached&&cached.text===record.text)return cached.has;
 const prose=markdownProse(record.text);
 const has=WIKI_EMBED_PATTERN.test(prose)||MD_IMAGE_PATTERN.test(prose);
 attachmentCache.set(record,{text:record.text,has});
 return has;
}

export function hasRecordQuoteBlock(record:RecordEntry,isNoteAnn:boolean):boolean {
 const cached=quoteBlockCache.get(record);
 if(cached&&cached.text===record.text&&cached.isNoteAnn===isNoteAnn)return cached.has;
 let has=false;
 if(!isNoteAnn&&record.text.includes('>')){
  for(const row of markdownLines(record.text)){
   if(row.active&&/^ {0,3}>\s*\S/.test(row.text)){has=true;break;}
  }
 }
 quoteBlockCache.set(record,{text:record.text,isNoteAnn,has});
 return has;
}

export function hasOpenLinkedTask(linked:RecordLinkedTasks|undefined):boolean {
 if(!linked||!linked.total)return false;
 return linked.items.some(item=>item.task.state==='pending'||item.task.state==='doing');
}

function dayParts(date:string,today:string,now:Date){
 const yesterday=calendarDate(calendarShiftParts(now,-1));const [,month,day]=date.split('-');const medium=(+month)+'月'+(+day)+'日';
 const label=date.slice(0,4)===today.slice(0,4)?medium:date.slice(0,4)+'年'+medium;
 const weekday='周'+'日一二三四五六'[new Date(date+'T00:00:00').getDay()];
 const rel=date===today?'今天':date===yesterday?'昨天':'';
 return {rel,sub:label+' '+weekday};
}

interface RecordFilters {
 recordText:string;
 recordRange:RecordRange;
 recordDate?:string;
 recordTags:readonly string[];
 recordNote?:string;
 recordStarred:boolean;
 recordLink?:RecordLinkFilter;
 recordKind?:RecordKindFilter;
 recordAnnKind?:RecordAnnotationKindFilter;
 recordDistill?:RecordDistillFilter;
 recordSortOrder:'desc'|'asc';
 recordLimit:number;
}

export function indexAnnotations(allRecords:readonly RecordEntry[],today:string,data:HomeDataService,isDaily:(path:string)=>boolean):AnnotationMeta {
 const annotationIndex=new Map<string,RecordEntry[]>();
 const annotationLinks=new Map<string,{file:string;anchor:string}>();
 const annotationMissing=new Set<string>();
 const annotationSource=new Map<string,RecordEntry>();
 const noteAnnotations=new Map<string,NoteAnnotation>();
 const meta:AnnotationMeta={today,annotationIndex,annotationLinks,annotationMissing,annotationSource,noteAnnotations};
 const sourcesByFull=new Map<string,RecordEntry[]>();
 const sourcesByShort=new Map<string,RecordEntry[]>();
 for(const record of allRecords){
  const base=record.path.replace(/\.md$/i,'');
  const slash=base.lastIndexOf('/');
  const short=slash<0?base:base.slice(slash+1);
  const fullKey=base+'#'+record.heading;
  const fullList=sourcesByFull.get(fullKey);if(fullList)fullList.push(record);else sourcesByFull.set(fullKey,[record]);
  const shortKey=short+'#'+record.heading;
  const shortList=sourcesByShort.get(shortKey);if(shortList)shortList.push(record);else sourcesByShort.set(shortKey,[record]);
 }
 for(const record of allRecords){
  const noteAnn=parseNoteAnnotation(record,data,isDaily);
  if(noteAnn){noteAnnotations.set(recordKey(record),noteAnn);continue;}
  const link=parseAnnotationLink(record.text);if(!link)continue;
  annotationLinks.set(recordKey(record),link);
  const target=link.file.replace(/\.md$/i,'');
  const sources=(target.includes('/')?sourcesByFull:sourcesByShort).get(target+'#'+link.anchor)??[];
  if(!sources.length){annotationMissing.add(recordKey(record));continue;}
  annotationSource.set(recordKey(record),sources[0]);
  for(const source of sources){
   const key=source.path+'#'+source.heading;
   const list=annotationIndex.get(key);if(list)list.push(record);else annotationIndex.set(key,[record]);
  }
 }

 return meta;
}

export function collectRecordThread(root:RecordEntry,meta:AnnotationMeta):RecordEntry[] {
 const seen=new Set<string>([recordId(root)]);
 const descendants:RecordEntry[]=[];
 const queue:RecordEntry[]=[root];
 while(queue.length){
  const current=queue.shift()!;
  const replies=meta.annotationIndex.get(current.path+'#'+current.heading)??[];
  for(const reply of replies){
   const id=recordId(reply);
   if(seen.has(id))continue;
   seen.add(id);
   descendants.push(reply);
   queue.push(reply);
  }
 }
 descendants.sort((a,b)=>{
  if(a.date!==b.date)return a.date<b.date?-1:1;
  if(a.time!==b.time)return a.time<b.time?-1:1;
  return a.line-b.line;
 });
 return [root,...descendants];
}

export function recordFacetCounts(
 allRecords:readonly RecordEntry[],
 meta:AnnotationMeta,
 linkedTasks?:(row:RecordEntry)=>RecordLinkedTasks|undefined
):RecordFacetCounts {
 const counts:RecordFacetCounts={
  annotation:0,
  annKinds:{quote:0,question:0,disagree:0,action:0,none:0},
  reply:0,
  quote:0,
  attachment:0,
  task:0,
  taskOpen:0,
  distilled:0,
  undistilled:0,
 };
 for(const record of allRecords){
  const rKey=recordKey(record);
  const noteAnn=meta.noteAnnotations.get(rKey);
  if(noteAnn){
   counts.annotation++;
   counts.annKinds[noteAnn.kind??'none']++;
  }
  if(meta.annotationLinks.has(rKey))counts.reply++;
  if(hasRecordQuoteBlock(record,!!noteAnn))counts.quote++;
  if(hasRecordAttachment(record))counts.attachment++;
  const linked=linkedTasks?.(record);
  if(linked&&linked.total>0){
   counts.task++;
   if(hasOpenLinkedTask(linked))counts.taskOpen++;
  }
  if(record.distilled?.length)counts.distilled++;
  else counts.undistilled++;
 }
 return counts;
}

function dayGroups(items:RecordEntry[],shown:RecordEntry[],filters:RecordFilters,today:string,now:Date){
 const groups:DayGroupModel[]=[];
 const dayCounts=new Map<string,number>();
 for(const record of items)dayCounts.set(record.date,(dayCounts.get(record.date)||0)+1);
 const grouped=new Map<string,RecordEntry[]>();
 for(const record of shown){
  const list=grouped.get(record.date);if(list)list.push(record);else grouped.set(record.date,[record]);
 }
 const pushGroup=(date:string,rows:RecordEntry[])=>{
  const parts=dayParts(date,today,now);
  groups.push({date,rel:parts.rel,sub:parts.sub,count:dayCounts.get(date)||0,rows});
 };
 const leadDate=filters.recordRange==='day'&&filters.recordDate?filters.recordDate:today;
 if(grouped.has(leadDate)||filters.recordRange==='day')pushGroup(leadDate,grouped.get(leadDate)||[]);
 if(items.length)for(const [date,rows] of grouped)if(date!==leadDate)pushGroup(date,rows);
 return groups;
}

export function recordTimeline(
 allRecords:RecordEntry[],
 filters:RecordFilters,
 today:string,
 now:Date,
 data:HomeDataService,
 isDaily:(path:string)=>boolean,
 linkedTasks?:(row:RecordEntry)=>RecordLinkedTasks|undefined
){
 const meta=indexAnnotations(allRecords,today,data,isDaily);
 const facets=recordFacetCounts(allRecords,meta,linkedTasks);
 const weekStart=calendarDate(calendarShiftParts(now,-6));
 const monthStart=calendarDate(calendarShiftParts(now,-29));
 const parsedQuery=parseRecordQuery(filters.recordText);
 const tags=parsedQuery.tags.length?[...new Set([...filters.recordTags,...parsedQuery.tags])]:filters.recordTags;
 const hasTextTerms=parsedQuery.include.length>0||parsedQuery.exclude.length>0;
 const noteFilter=filters.recordNote;
 const kindFilter=filters.recordKind;
 const annKindFilter=kindFilter==='annotation'?filters.recordAnnKind:undefined;
 const distillFilter=filters.recordDistill;
 const items=allRecords.filter(record=>{
  if(!recordInRange(record,filters.recordRange,filters.recordDate,today,weekStart,monthStart))return false;
  if(filters.recordStarred&&!record.starred)return false;
  if(filters.recordLink&&!matchesRecordLinkFilter(record.text,filters.recordLink))return false;
  const rKey=recordKey(record);
  if(kindFilter){
   const noteAnn=meta.noteAnnotations.get(rKey);
   if(kindFilter==='annotation'){
    if(!noteAnn)return false;
    if(annKindFilter){
     if(annKindFilter==='none'?!!noteAnn.kind:noteAnn.kind!==annKindFilter)return false;
    }
   }else if(kindFilter==='reply'){
    if(!meta.annotationLinks.has(rKey))return false;
   }else if(kindFilter==='quote'){
    if(!hasRecordQuoteBlock(record,!!noteAnn))return false;
   }else if(kindFilter==='attachment'){
    if(!hasRecordAttachment(record))return false;
   }else if(kindFilter==='task'){
    if(!(linkedTasks?.(record)?.total))return false;
   }else if(kindFilter==='task-open'){
    if(!hasOpenLinkedTask(linkedTasks?.(record)))return false;
   }
  }
  if(distillFilter){
   const hasDistilled=!!record.distilled?.length;
   if(distillFilter==='distilled'?!hasDistilled:hasDistilled)return false;
  }
  if(tags.length){
   const recordTags=markdownTags(record.text);
   if(!tags.every(tag=>hasTag(recordTags,tag)))return false;
  }
  if(noteFilter&&!recordMentionPaths(record,data).includes(noteFilter))return false;
  if(hasTextTerms&&!matchesRecordQuery(searchableRecordText(record,data),parsedQuery))return false;
  return true;
 });
 if(filters.recordSortOrder==='asc')items.reverse();
 const shown=items.slice(0,filters.recordLimit);
 return {items,shown,groups:dayGroups(items,shown,filters,today,now),meta,facets};
}
