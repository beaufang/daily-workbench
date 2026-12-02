import type { RecordEntry } from './record-service';
import { recordDraftState } from './record-draft';
import { normalizePath } from './source';

export interface RecordEditState {row:RecordEntry;text:string;attachments:string[]}
export function recordEditState(value:unknown):RecordEditState|undefined {
 if(!value||typeof value!=='object')return;
 const raw=value as Partial<RecordEditState>;const row=raw.row;
 if(!row||typeof row!=='object'||typeof row.path!=='string'||typeof row.version!=='string'||typeof row.text!=='string'||typeof row.date!=='string'||typeof row.time!=='string'||typeof row.heading!=='string')return;
 const path=normalizePath(row.path);
 if(!path||!path.endsWith('.md')||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!Number.isInteger(row.line)||row.line<0||!Number.isInteger(row.lastLine)||row.lastLine<row.line)return;
 if(!/^(?:[0-1]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(row.time)||row.heading.length>120||row.version.length>50000||row.text.length>10000)return;
 const draft=recordDraftState(raw);
 return {row:{path,date:row.date,time:row.time,heading:row.heading,text:row.text,line:row.line,lastLine:row.lastLine,version:row.version},text:typeof raw.text==='string'?draft.text:row.text,attachments:draft.attachments};
}
