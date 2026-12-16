import { calendarDate, calendarDay, calendarShiftParts, localCalendar } from './capture-service';
import type HomePlugin from './main';
import { markdownLines } from './markdown';
import { markdownProse } from './markdown-tokens';
import { formatRecordCitation, parseAnnotationLink, type RecordEntry } from './record-service';
import { hasControlChars } from './source';
import { TASK_PRIORITIES, type Priority } from './task-view-settings';
import { dailyTaskSummary, smartRows } from './workbench/query';
import type { WorkbenchRecord } from './workbench/parse';

export interface AgentTaskDraft {
 title:string;
 list:string;
 due:string;
 priority:Priority;
 steps:string[];
 source:string;
}

export type AgentSummaryRange =
 | {range:'today'|'week'|'month'}
 | {range:'day';date:string};

interface AgentTaskSummary {
 title:string;list:string;state:WorkbenchRecord['state'];due:string;completed:string;
}

export interface AgentSummary {
 today:string;
 from:string;
 to:string;
 records:{date:string;time:string;text:string;source:string}[];
 completed:AgentTaskSummary[];
 focus:AgentTaskSummary[];
 incomplete:boolean;
}

export interface WorkbenchAgentApi {
 readonly version:1;
 summary(range?:AgentSummaryRange):Promise<AgentSummary>;
 reviewTasks(drafts:unknown):Promise<void>;
 stageRecord(text:unknown):Promise<void>;
}

const secretLine=/(?:\b(?:authorization|api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|client[-_ ]?secret|password|passphrase|secret|token)\b|密码|密钥|令牌|口令|凭据)\s*["']?\s*[:=：]|\b(?:bearer|basic)\s+\S|-----BEGIN [A-Z ]*PRIVATE KEY-----/i;
const secretValue=/\b(?:sk-(?:proj-)?[a-z\d_-]{12,}|gh[pousr]_[a-z\d_]{12,}|github_pat_[a-z\d_]{12,}|xox[baprs]-[a-z\d-]{12,}|AKIA[A-Z\d]{16}|eyJ[a-z\d_-]{8,}\.[a-z\d_-]{8,}\.[a-z\d_-]{8,})\b/gi;
const highEntropy=/\b(?:[a-f\d]{32,}|[a-z\d_+/-]{40,}={0,2})(?![\w=])/gi;

function redact(text:string):string {
 return text.split('\n').filter(line=>!secretLine.test(line)).join('\n')
  .replace(secretValue,'[已隐藏]')
  .replace(highEntropy,'[已隐藏]');
}

function agentPlainText(text:string,path:string,plugin:Pick<HomePlugin,'data'>):string {
 const prose=redact(markdownProse(text)).replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s)>]+/gi,'');
 return plugin.data.sanitize(prose,path).text.replace(/\s+/g,' ').trim();
}
export function agentSummaryText(text:string,path:string,plugin:Pick<HomePlugin,'data'>):string {
 return agentPlainText(text,path,plugin).slice(0,320);
}
export function agentSourceCitation(plugin:Pick<HomePlugin,'data'>,value:string,records:readonly RecordEntry[]):string{
 const link=parseAnnotationLink(value);
 const target=link&&plugin.data.resolveLink(link.file+'#'+link.anchor,'');
 const matches=target?records.filter(row=>row.path===target.path&&row.heading===target.heading&&plugin.data.allowed(row.path)):[];
 if(matches.length!==1||matches[0].ambiguous)throw Error('草稿的来源记录不可用，或时间标题无法唯一定位。');
 return formatRecordCitation(matches[0],plugin.data.shortestLink(matches[0].path));
}

function draftObject(value:unknown):Record<string,unknown> {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('请提供有效的任务草稿。');
 return value as Record<string,unknown>;
}
function field(value:unknown,max:number,required=false):string {
 if(value===undefined&&!required)return '';
 if(typeof value!=='string'||value.length>max||hasControlChars(value,true)||required&&!value.trim())throw Error('草稿字段格式或长度无效。');
 return value.trim();
}

export class WorkbenchAgentGateway {
 private active=true;
 readonly api:WorkbenchAgentApi;

 constructor(private readonly plugin:HomePlugin,showTasks:(drafts:AgentTaskDraft[])=>Promise<void>,showRecord:(draft:string)=>Promise<void>){
  this.api=Object.freeze({
   version:1,
   summary:(range:AgentSummaryRange={range:'today'})=>this.summary(range),
   reviewTasks:async(drafts:unknown)=>{
    this.checkActive();
    const checked=await this.prepare(drafts);
    this.checkActive();
    await showTasks(checked);
   },
   stageRecord:async(text:unknown)=>{
    this.checkActive();
    const draft=await this.recordDraft(text);
    this.checkActive();
    await showRecord(draft);
   },
  });
 }
 dispose(){this.active=false;}
 private checkActive(){if(!this.active)throw Error('工作台草稿接口当前不可用。');}

 private async summary(range:AgentSummaryRange):Promise<AgentSummary>{
  this.checkActive();
  const now=this.plugin.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  let from=today,to=today;
  switch(range?.range){
   case 'today':break;
   case 'week':from=calendarDate(calendarShiftParts(now,-6));break;
   case 'month':from=calendarDate(calendarShiftParts(now,-29));break;
   case 'day':{
    const date=typeof range.date==='string'?calendarDay(range.date):undefined;
    if(!date)throw Error('请填写有效的 YYYY-MM-DD 日期。');
    from=date;to=date;break;
   }
   default:throw Error('摘要范围应为今天、近 7 天、近 30 天或指定日期。');
  }
  const [records,tasks]=await Promise.all([this.plugin.records.snapshot(),this.plugin.workbench.snapshot()]);
  this.checkActive();
  const allowed=(row:{path:string})=>this.plugin.data.allowed(row.path);
  const format=(row:WorkbenchRecord):AgentTaskSummary=>({
   title:agentSummaryText(row.title,row.path,this.plugin),
   list:agentSummaryText(row.list,row.path,this.plugin),
   state:row.state,due:row.due,completed:row.completed,
  });
  const open=dailyTaskSummary(tasks.items,today).focus.filter(allowed).map(format);
  const completed=smartRows(tasks.items,'all',today)
   .filter(row=>allowed(row)&&!row.problem&&row.state==='done'&&row.completed>=from&&row.completed<=to)
   .map(format);
  return {
   today,from,to,
   records:records.items.filter(row=>allowed(row)&&row.date>=from&&row.date<=to).map(row=>({
    date:row.date,time:row.time,text:agentSummaryText(row.text,row.path,this.plugin),
    source:formatRecordCitation(row,row.path.replace(/\.md$/i,'')),
   })),
   completed,focus:open,incomplete:!!(records.failures||tasks.failures),
  };
 }

 private async prepare(value:unknown):Promise<AgentTaskDraft[]>{
  if(!Array.isArray(value)||!value.length||value.length>30)throw Error('请一次传入 1 到 30 项任务草稿。');
  const raw=value.map(draftObject);
  const records=raw.some(item=>item.source)?(await this.plugin.records.snapshot()).items:[];
  if(records.length)await this.plugin.data.ensureLinkCandidates();
  const title=(input:unknown)=>{
   const value=agentPlainText(field(input,1000,true),'',this.plugin);
   if(!value)throw Error('草稿须包含可读取的任务名称。');
   return value;
  };
  const outline=(nodes:unknown,depth:number,out:string[])=>{
   if(nodes===undefined)return;
   if(!Array.isArray(nodes)||depth>1&&nodes.length)throw Error('任务草稿最多三层。');
   for(const node of nodes){
    const item=draftObject(node);
    if(out.length>=100)throw Error('每项任务草稿最多附带 100 个子任务。');
    out.push('  '.repeat(depth)+title(item.title));
    outline(item.children,depth+1,out);
   }
  };
  return raw.map(item=>{
   const due=field(item.due,10);
   if(due&&!calendarDay(due))throw Error('任务草稿截止日期须使用有效的 YYYY-MM-DD。');
   const priority=field(item.priority,12)||'normal';
   if(!TASK_PRIORITIES.includes(priority as Priority))throw Error('任务草稿优先级无效。');
   const source=field(item.source,512);
   const steps:string[]=[];outline(item.children,0,steps);
   return {
    title:title(item.title),list:agentSummaryText(field(item.list,120),'',this.plugin),
    due,priority:priority as Priority,steps,source:source?agentSourceCitation(this.plugin,source,records):'',
   };
  });
 }
 private async recordDraft(value:unknown){
  let text=field(typeof value==='string'?value.replace(/\r\n?/g,'\n'):value,10000,true);
  await this.plugin.data.ensureLinkCandidates();
  const hasCandidates=this.plugin.data.hasLinkCandidates();
  text=redact(text)
   .replace(/<!--[\s\S]*?-->|<!--[\s\S]*$/g,'')
   .replace(/(!?)\[\[([^|\]\r\n]+)(?:\|([^\]\r\n]+))?\]\]/g,(whole,_embed:string,raw:string)=>{
    const target=hasCandidates?this.plugin.data.resolveLink(raw,''):null;
    return target&&this.plugin.data.allowed(target.path)?whole:'';
   })
   .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s)>]+/gi,url=>{
    try{const parsed=new URL(url);if(parsed.username||parsed.password||parsed.search)return '';}
    catch{return '';}
    return url;
   });
  text=markdownLines(text).map(line=>line.heading&&line.heading.level<4?'#### '+line.heading.text:line.text).join('\n').trim();
  if(!text)throw Error('草稿清洗后没有可预览的正文。');
  return text;
 }
}
