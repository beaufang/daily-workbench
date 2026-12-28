import { taskInlineContent } from './metadata';
import type { WorkbenchRecord } from './parse';

export type TaskCopyFormat='plain'|'markdown';

export interface TaskCopyOptions {
 display:(row:WorkbenchRecord)=>string;
 sanitizeInline?:(text:string,path:string)=>string;
}

function copyKey(path:string,id:string):string {
 return path+'\0'+id;
}

function checkboxMark(row:Pick<WorkbenchRecord,'state'>):string {
 if(row.state==='done')return 'x';
 if(row.state==='doing')return '/';
 if(row.state==='abandoned')return '-';
 if(row.state==='paused')return '=';
 return ' ';
}

export function formatTaskCopyText(
 rows:readonly WorkbenchRecord[],
 format:TaskCopyFormat,
 options:TaskCopyOptions
):string {
 if(!rows.length)return '';
 if(format==='plain'){
  return rows
   .map(row=>(options.display(row)||row.title||'').trim()||'未命名任务')
   .join('\n');
 }
 const selectedKeys=new Set(rows.map(row=>copyKey(row.path,row.id)));
 return rows.map(row=>{
  let depth=0;
  for(const ancestorId of row.ancestors){
   if(selectedKeys.has(copyKey(row.path,ancestorId)))depth++;
  }
  const rawInline=taskInlineContent(row.text);
  const cleanedInline=rawInline
   ?(options.sanitizeInline?options.sanitizeInline(rawInline,row.path):rawInline).trim()
   :'';
  const body=cleanedInline||(options.display(row)||row.title||'').trim()||'未命名任务';
  return `${'  '.repeat(depth)}- [${checkboxMark(row)}] ${body}`;
 }).join('\n');
}
