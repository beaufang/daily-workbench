import type { HomeDataService } from './data-service';
import { msg, type ResolvedLocale } from './i18n';
import type { ProgressKind } from './workbench/goal-checkins';
import { wikiLinks } from './markdown-tokens';
import { parseRecordHeading, type RecordEntry } from './record-service';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from './workbench/parse';

export interface RelatedRecords {
 sources:RecordEntry[];
 progress:RecordEntry[];
 missing:boolean;
 ambiguous:boolean;
}

export function progressAlias(title:string):string {
 return title.replace(/[|[\]\r\n]/g,' ').replace(/\s+/g,' ').trim()||'未命名任务';
}

export function taskCapture(kind:ProgressKind,locale:ResolvedLocale,file:string,section:string,title:string,linked?:string){
 const prefix=msg(locale,kind==='issue'?'goalIssue':kind==='lesson'?'goalLesson':'goalProgress');
 return prefix+(locale==='zh'?'：':': ')+'[['+file+'#'+section+'|'+progressAlias(title)+']]'+(linked?' · [['+linked+']]':'')+'\n';
}

export class RelatedRecordIndex {
 private readonly sources=new Map<string,RecordEntry[]>();
 private readonly progress=new Map<string,RecordEntry[]>();

 constructor(records:readonly RecordEntry[],private readonly data:HomeDataService){
  const taskHeadings=new Set([GOAL_TASK_SECTION.heading,data.settings.sections.workbench,'工作台']);
  for(const record of records){
   if(!data.allowed(record.path))continue;
   this.add(this.sources,record.path,record.heading,record);
   for(const link of wikiLinks(record.text)){
    if(!link.label||!link.heading||!taskHeadings.has(link.heading))continue;
    const target=data.resolveLink(link.target,record.path);
    if(target)this.add(this.progress,target.path,progressAlias(link.label),record);
   }
  }
 }

 private add(index:Map<string,RecordEntry[]>,path:string,key:string,record:RecordEntry){
  const id=path+'\0'+key;
  const rows=index.get(id);
  if(!rows)index.set(id,[record]);
  else if(rows.at(-1)!==record)rows.push(record);
 }

 forTask(task:WorkbenchRecord):RelatedRecords {
  const result:RelatedRecords={sources:[],progress:[],missing:false,ambiguous:false};
  if(!this.data.allowed(task.path))return result;
  for(const link of wikiLinks(task.note+'\n'+task.reference)){
   if(!link.heading||!parseRecordHeading(link.heading))continue;
   const file=link.target.split('#',1)[0].trim();
   if(file&&!this.data.allowed(file))continue;
   const target=this.data.resolveLink(link.target,task.path);
   const matches=target&&this.sources.get(target.path+'\0'+link.heading);
   if(!matches?.length){result.missing=true;continue;}
   if(matches.length!==1||matches[0].ambiguous){result.ambiguous=true;continue;}
   const entry=matches[0];
   if(this.data.allowed(entry.path)&&!result.sources.includes(entry))result.sources.push(entry);
  }
  const alias=progressAlias(this.data.sanitize(task.title,task.path).text);
  result.progress=(this.progress.get(task.path+'\0'+alias)??[]).filter(record=>this.data.allowed(record.path));
  return result;
 }
}
