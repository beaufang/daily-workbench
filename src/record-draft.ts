import { normalizePath } from './source';

export const RECORD_INPUT_HEIGHT_MIN=80;
export const RECORD_INPUT_HEIGHT_MAX=2000;
export interface RecordDraftState {text:string;attachments:string[];height?:number}
export function recordDraftState(value:unknown):RecordDraftState {
 if(!value||typeof value!=='object')return {text:'',attachments:[]};
 const text='text' in value&&typeof value.text==='string'?value.text:'';
 const raw='attachments' in value&&Array.isArray(value.attachments)?value.attachments:[];
 const attachments=new Set<string>();
 for(const item of raw){
  if(typeof item!=='string')continue;const path=normalizePath(item);
  if(path&&text.includes('![['+path+']]'))attachments.add(path);
 }
 return {text,attachments:[...attachments],height:recordInputHeight((value as {height?:unknown}).height)};
}
function recordInputHeight(value:unknown):number|undefined{
 if(typeof value!=='number'||!Number.isFinite(value))return undefined;
 return Math.min(RECORD_INPUT_HEIGHT_MAX,Math.max(RECORD_INPUT_HEIGHT_MIN,Math.round(value)));
}
