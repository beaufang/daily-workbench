import { recordDraftState } from './record-draft';
import { recordEditState } from './record-edit-state';
import { recordExcerpt, type RecordEntry } from './record-service';
import { normalizePath } from './source';

export type RecordStudioMode='continuous'|'stream';
export interface RecordStudioLogItem {
 path:string;
 date:string;
 time:string;
 heading:string;
 excerpt:string;
 line?:number;
 lastLine?:number;
 version?:string;
 text?:string;
}
export interface RecordStudioState {
 text:string;
 attachments:string[];
 mode:RecordStudioMode;
 topic?:string;
 entry?:RecordEntry;
 preview?:boolean;
 sessionLog?:RecordStudioLogItem[];
}

const MAX_LOG_ITEMS=50;
const DATE_PATTERN=/^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN=/^(?:[0-1]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

function replaceControlWithSpace(text:string):string {
 let out='';
 for(let i=0;i<text.length;i++){
  out+=text.charCodeAt(i)<=0x1f?' ':text[i];
 }
 return out;
}

export function normalizeStudioTopic(raw:unknown):string|undefined {
 if(typeof raw!=='string')return undefined;
 const clean=replaceControlWithSpace(raw).replace(/\s+/g,' ').trim().slice(0,100);
 return clean||undefined;
}

export function topicPrefix(topic?:string):string {
 const clean=normalizeStudioTopic(topic);
 if(!clean)return '';
 return clean+' ';
}

function normalizeLogItem(raw:unknown,allowed?:(path:string)=>boolean):RecordStudioLogItem|undefined {
 if(!raw||typeof raw!=='object')return undefined;
 const item=raw as Partial<RecordStudioLogItem>;
 if(typeof item.path!=='string'||typeof item.date!=='string'||typeof item.time!=='string'||typeof item.heading!=='string'||typeof item.excerpt!=='string')return undefined;
 const path=normalizePath(item.path);
 if(!path||!path.endsWith('.md')||(allowed&&!allowed(path)))return undefined;
 if(!DATE_PATTERN.test(item.date)||!TIME_PATTERN.test(item.time)||item.heading.length>120)return undefined;
 const excerpt=replaceControlWithSpace(item.excerpt).trim().slice(0,80);
 const result:RecordStudioLogItem={path,date:item.date,time:item.time,heading:item.heading,excerpt:excerpt||'记录'};
 if(typeof item.line==='number'&&Number.isInteger(item.line)&&item.line>=0)result.line=item.line;
 if(typeof item.lastLine==='number'&&Number.isInteger(item.lastLine)&&result.line!==undefined&&item.lastLine>=result.line)result.lastLine=item.lastLine;
 if(typeof item.version==='string'&&item.version.length<=50000)result.version=item.version;
 if(typeof item.text==='string'&&item.text.length<=10000)result.text=item.text;
 return result;
}

export function normalizeRecordStudioState(raw:unknown,allowed?:(path:string)=>boolean):RecordStudioState {
 if(!raw||typeof raw!=='object')return {text:'',attachments:[],mode:'continuous'};
 const value=raw as Partial<RecordStudioState>;
 const draft=recordDraftState(value);
 const mode:RecordStudioMode=value.mode==='stream'?'stream':'continuous';
 const topic=normalizeStudioTopic(value.topic);
 const edit=value.entry?recordEditState({row:value.entry,text:draft.text,attachments:draft.attachments}):undefined;
 const entry=edit&&(!allowed||allowed(edit.row.path))?edit.row:undefined;
 const preview=value.preview===true?true:undefined;
 const log:RecordStudioLogItem[]=[];
 if(Array.isArray(value.sessionLog)){
  for(const item of value.sessionLog){
   const normalized=normalizeLogItem(item,allowed);
   if(normalized)log.push(normalized);
   if(log.length>=MAX_LOG_ITEMS)break;
  }
 }
 return {
  text:draft.text,
  attachments:draft.attachments,
  mode,
  ...(topic?{topic}:{}),
  ...(entry?{entry}:{}),
  ...(preview?{preview}:{}),
  ...(log.length?{sessionLog:log}:{}),
 };
}

function truncateTitle(raw:string,max=14):string {
 const clean=raw.replace(/^(?:####\s+|>\s+|[-+*]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/,'').trim();
 if(!clean)return '';
 return clean.length>max?clean.slice(0,max)+'…':clean;
}

export function recordStudioTitle(state:Pick<RecordStudioState,'text'|'topic'|'entry'>,privacy:boolean,fallback='专注记录'):string {
 if(privacy)return fallback;
 const topic=normalizeStudioTopic(state.topic);
 if(topic){
  const label=truncateTitle(topic.replace(/^\[\[|\]\]$/g,'').split('|').pop()||topic,14);
  if(label)return label;
 }
 const excerpt=truncateTitle(recordExcerpt(state.text),14);
 if(excerpt)return excerpt;
 if(state.entry)return '记录 · '+state.entry.date.slice(5)+' '+state.entry.time.slice(0,5);
 return fallback;
}

export function recordMetrics(text:string):{chars:number;paragraphs:number} {
 const trimmed=text.trim();
 if(!trimmed)return {chars:0,paragraphs:0};
 const chars=trimmed.replace(/\s+/g,'').length;
 const paragraphs=trimmed.split(/\n\s*\n/).filter(block=>block.trim().length>0).length;
 return {chars,paragraphs};
}
