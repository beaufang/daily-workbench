import { calendarDate, calendarShiftParts } from './capture-service';
import type { HomeDataService } from './data-service';
import { parseNoteAnnotation, type NoteAnnotation } from './note-annotations';
import { recordInRange } from './record-calendar';
import { parseAnnotationLink, type RecordEntry } from './record-service';
import { hasTag, markdownTags, matchesRecordLinkFilter, normalizeTag, type RecordLinkFilter } from './markdown-tokens';
import { recordMentionPaths } from './record-topics';
import type { RecordRange } from './settings';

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
 recordSortOrder:'desc'|'asc';
 recordLimit:number;
}

function indexAnnotations(allRecords:readonly RecordEntry[],today:string,data:HomeDataService,isDaily:(path:string)=>boolean){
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

export function recordTimeline(allRecords:RecordEntry[],filters:RecordFilters,today:string,now:Date,data:HomeDataService,isDaily:(path:string)=>boolean){
 const weekStart=calendarDate(calendarShiftParts(now,-6));
 const monthStart=calendarDate(calendarShiftParts(now,-29));
 const query=filters.recordText.trim().toLocaleLowerCase();
 const queryTag=query.startsWith('#')?normalizeTag(query):'';
 const tags=queryTag?[...filters.recordTags,queryTag]:filters.recordTags;
 const noteFilter=filters.recordNote;
 const items=allRecords.filter(record=>{
  if(!recordInRange(record,filters.recordRange,filters.recordDate,today,weekStart,monthStart))return false;
  if(filters.recordStarred&&!record.starred)return false;
  if(filters.recordLink&&!matchesRecordLinkFilter(record.text,filters.recordLink))return false;
  if(tags.length){
   const recordTags=markdownTags(record.text);
   if(!tags.every(tag=>hasTag(recordTags,tag)))return false;
  }
  if(noteFilter&&!recordMentionPaths(record,data).includes(noteFilter))return false;
  if(query&&!queryTag&&!data.sanitize(record.text,record.path).text.toLocaleLowerCase().includes(query))return false;
  return true;
 });
 if(filters.recordSortOrder==='asc')items.reverse();
 const shown=items.slice(0,filters.recordLimit);
 return {items,shown,groups:dayGroups(items,shown,filters,today,now),meta:indexAnnotations(allRecords,today,data,isDaily)};
}
