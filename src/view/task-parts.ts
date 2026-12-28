import { AbstractInputSuggest, Menu, Platform, prepareFuzzySearch, TFile, type App } from 'obsidian';
import type HomePlugin from '../main';
import { calendarDate, calendarShiftParts, localCalendar } from '../capture-service';
import { dueDisplay, priorities, scheduledDisplay, shortDate, type TaskDetails } from '../workbench/metadata';
import { formatRecurrenceLabel, parseRecurrenceRule, RECURRENCE_PRESETS } from '../workbench/recurrence';
import { quickAtOptions, quickTaskCompletion, type QuickTaskCompletion } from '../workbench/scheduling';
import type { Priority } from '../task-view-settings';
import type { ProgressKind } from '../workbench/goal-checkins';
import type { WorkbenchRecord } from '../workbench/parse';
import type { TaskCopyFormat } from '../workbench/copy';
import type { TaskTagCount } from '../workbench/tags';
import { recordCompletion, type RecordCompletion } from '../record-completion';
import { linkCandidates, type LinkCandidateHost, type LinkSuggestion } from '../link-candidates';
import { button, icon, node, showMenuAt } from './dom';
import { DueDateModal, NotePickerModal } from './modals/pickers';
import { TaskRecurrenceModal } from './modals/task-recurrence';
import { refreshAfterComposition } from './input-suggest';
import { fetchLinkTitle } from '../page-title';
import { markdownLink, plainUrlText } from '../link-title';
import { EDITOR_FORMATS, effectiveFormatKeys, matchesHotkey } from '../format-keys';
import { formatText } from '../format-text';
export function taskCaptureMenu(plugin:HomePlugin,select:(kind:ProgressKind)=>void,menu=new Menu()){
 for(const [kind,label,symbol] of [['progress','nowProgress','notebook-pen'],['issue','captureIssue','circle-alert'],['lesson','captureLesson','lightbulb']] as const){
  menu.addItem(item=>item.setTitle(plugin.t(label)).setIcon(symbol).onClick(()=>select(kind)));
 }
 return menu;
}
export async function openSource(plugin:HomePlugin,row:{path:string;line:number}){
 const source=plugin.goals.owns(row.path)?plugin.goalTasks(row.path):plugin.workbench;
 const target='id' in row?await source.source(row as WorkbenchRecord):{kind:'note' as const,path:row.path,line:row.line};
 return plugin.openTarget(target);
}
export function attachTaskFormatKeys(app:App,input:HTMLInputElement|HTMLTextAreaElement,reference?:HTMLInputElement){
 let composing=false;
 let boundWin:Window|null=null;
 const formatUndo:{before:string;start:number;end:number;dir:'forward'|'backward'|'none';after:string}[]=[];
 const stop=()=>{composing=false;boundWin?.removeEventListener('keydown',keydown,true);boundWin=null;};
 const keydown=(event:KeyboardEvent)=>{
  if(!input.isConnected){stop();return;}
  if(event.target!==input||composing||event.isComposing||input.disabled||input.readOnly)return;
  if(['Enter','Escape','Tab','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='z'){
   const top=formatUndo.at(-1);
   if(top&&top.after===input.value){
    formatUndo.pop();
    event.preventDefault();event.stopImmediatePropagation();
    input.setRangeText(top.before,0,input.value.length);
    input.setSelectionRange(top.start,top.end,top.dir);
    input.dispatchEvent(new Event('input',{bubbles:true}));
   }
   return;
  }
  if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase()))return;
  const command=EDITOR_FORMATS.find(item=>effectiveFormatKeys(app,item.id,item.defaults).some(binding=>matchesHotkey(event,binding,Platform.isMacOS)));
  const start=input.selectionStart,end=input.selectionEnd;
  if(!command||start===null||end===null)return;
  event.preventDefault();event.stopImmediatePropagation();
  if(command.format.kind==='link'&&reference?.value.trim()){reference.focus();reference.select();return;}
  const backward=input.selectionDirection==='backward';
  const before=input.value;
  const result=formatText(before,backward?{anchor:end,head:start}:{anchor:start,head:end},command.format);
  if(result.text!==before){
   formatUndo.push({before,start,end,dir:input.selectionDirection??'none',after:result.text});
   if(formatUndo.length>20)formatUndo.shift();
   input.setRangeText(result.text,0,before.length);
   input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const {anchor,head}=result.selection;
  input.setSelectionRange(Math.min(anchor,head),Math.max(anchor,head),anchor>head?'backward':'forward');
 };
 input.addEventListener('input',()=>{const top=formatUndo.at(-1);if(top&&top.after!==input.value)formatUndo.length=0;});
 input.addEventListener('focus',()=>{const nextWin=input.ownerDocument.defaultView;if(boundWin!==nextWin){stop();boundWin=nextWin;boundWin?.addEventListener('keydown',keydown,true);}});
 input.addEventListener('blur',stop);
 input.addEventListener('compositionstart',()=>{composing=true;});
 input.addEventListener('compositionend',()=>{composing=false;});
}
export function attachLinkTitlePaste(input:HTMLInputElement|HTMLTextAreaElement){
 let plainPasteAt=0;
 input.addEventListener('keydown',event=>{const press=event as KeyboardEvent;if((press.ctrlKey||press.metaKey)&&!press.altKey&&press.key.toLowerCase()==='v')plainPasteAt=press.shiftKey?Date.now():0;});
 input.addEventListener('paste',event=>{
  const paste=event as ClipboardEvent;
  const text=paste.clipboardData?.getData('text/plain');if(!text)return;
  const plain=plainPasteAt>0&&Date.now()-plainPasteAt<800;plainPasteAt=0;
  if(plain)return;
  const url=plainUrlText(text);if(!url)return;
  const start=input.selectionStart??input.value.length;const end=input.selectionEnd??start;
  if(input.value.slice(0,start).endsWith('](')&&input.value.slice(end).startsWith(')'))return;
  const selected=end>start?input.value.slice(start,end).trim():'';
  if(selected&&!plainUrlText(selected)){
   event.preventDefault();
   input.setRangeText(markdownLink(selected,url),start,end,'end');
   input.dispatchEvent(new Event('input',{bubbles:true}));
   return;
  }
  event.preventDefault();
  input.setRangeText(url,start,end,'end');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  void fetchLinkTitle(url).then(title=>{
   if(!title||!input.isConnected)return;
   const end0=start+url.length;
   if(input.value.slice(start,end0)!==url)return;
   const selStart=input.selectionStart??-1;const selEnd=input.selectionEnd??-1;
   if(selStart>start&&selStart<end0)return;
   if(selEnd>start&&selEnd<end0)return;
   const link=markdownLink(title,url);
   if(input.ownerDocument.activeElement===input)input.setRangeText(link,start,end0,'preserve');
   else input.value=input.value.slice(0,start)+link+input.value.slice(end0);
   input.dispatchEvent(new Event('input',{bubbles:true}));
  });
 });
}
export function detailFields(parent:HTMLElement,app:App,today:string,initial:Pick<TaskDetails,'priority'|'due'|'scheduled'|'note'>={priority:'normal',due:'',scheduled:'',note:''}){
 const priorityLabel=node('label',parent,'wb-field','优先级');const priority=node('select',priorityLabel);priority.setAttribute('aria-label','优先级');for(const [value,info] of Object.entries(priorities)){const option=node('option',priority,'',value==='normal'?'无优先级':info.label);option.value=value;}priority.value=initial.priority;
 const grid=node('div',parent,'wb-field-grid');
 const schedLabel=node('label',grid,'wb-field','计划日期');const scheduled=node('input',schedLabel);scheduled.type='date';scheduled.setAttribute('aria-label','计划日期');scheduled.value=initial.scheduled??'';const schedHint=node('p',schedLabel,'wb-due-hint wb-sched-hint');
 const syncSchedHint=()=>{schedHint.textContent='';schedHint.className='wb-due-hint wb-sched-hint';if(!scheduled.value)return;const info=scheduledDisplay(scheduled.value,today,false);schedHint.textContent=info.phrase||info.text;schedHint.classList.add('is-scheduled');};
 scheduled.addEventListener('input',syncSchedHint);syncSchedHint();
 const dateLabel=node('label',grid,'wb-field','截止日期');const due=node('input',dateLabel);due.type='date';due.setAttribute('aria-label','截止日期');due.value=initial.due;const hint=node('p',dateLabel,'wb-due-hint');
 const syncHint=()=>{hint.textContent='';hint.className='wb-due-hint';if(!due.value)return;const info=dueDisplay(due.value,today,false);hint.textContent=info.phrase;hint.classList.add('is-'+info.level);};
 due.addEventListener('input',syncHint);syncHint();
 const noteLabel=node('label',parent,'wb-field','备注');const note=node('textarea',noteLabel);note.setAttribute('aria-label','备注');note.rows=4;note.value=initial.note;note.placeholder='补充背景、操作说明或相关信息';
 attachLinkTitlePaste(note);
 attachTaskFormatKeys(app,note);
 return {priority,scheduled,due,note};
}
class LinkSuggest extends AbstractInputSuggest<LinkSuggestion> {
 private cleanups:(()=>void)[]=[];
 private completion?:{token:RecordCompletion;text:string};
 private composing=false;
 private disposed=false;
 private request=0;
 private selectedAt=0;
 justSelected(){return Date.now()-this.selectedAt<120;}
 constructor(app:App,private input:HTMLInputElement|HTMLTextAreaElement,private host:LinkCandidateHost){
  super(app,input as HTMLInputElement|HTMLDivElement);
  input.setAttribute('aria-autocomplete','list');
  const doc=input.ownerDocument;const win=doc.defaultView??window;
  const listen=(target:EventTarget,name:string,listener:EventListener,capture=false)=>{target.addEventListener(name,listener,capture);this.cleanups.push(()=>target.removeEventListener(name,listener,capture));};
  listen(input,'compositionstart',()=>{this.composing=true;this.dismiss();});
  listen(input,'compositionend',()=>{this.composing=false;refreshAfterComposition(input,()=>!this.disposed&&!this.composing);});
  listen(input,'mouseup',()=>this.dismiss());
  listen(input,'keydown',event=>{const key=(event as KeyboardEvent).key;if(['ArrowLeft','ArrowRight','Home','End'].includes(key))this.dismiss();});
  listen(doc,'keydown',event=>{
   if(this.disposed||!this.input.isConnected){this.dispose();return;}
   const keys=event as KeyboardEvent;
   if(keys.target!==this.input||keys.isComposing)return;
   if(keys.key==='Escape'&&this.completion){keys.preventDefault();keys.stopPropagation();this.dismiss();}
  },true);
  listen(win,'keydown',event=>{
   if(this.disposed||!this.input.isConnected){this.dispose();return;}
   const keys=event as KeyboardEvent;
   if(keys.target!==this.input||keys.isComposing||!this.completion)return;
   if(keys.key==='Enter'&&(keys.ctrlKey||keys.metaKey)){
    keys.preventDefault();keys.stopImmediatePropagation();
    const submit=this.input.closest('.wb-modal')?.querySelector<HTMLButtonElement>('.wb-primary');
    if(submit&&!submit.disabled)submit.click();
   }
  },true);
 }
 private dismiss(){this.request++;this.completion=undefined;this.close();}
 dispose(){this.disposed=true;for(const cleanup of this.cleanups.splice(0))cleanup();this.dismiss();}
 protected override async getSuggestions(_query:string):Promise<LinkSuggestion[]>{
  const request=++this.request;const text=this.input.value;
  const token=recordCompletion(text,this.input.selectionStart??-1,this.input.selectionEnd??-1);this.completion=undefined;
  if(this.disposed||this.composing||token?.kind!=='link'||!this.input.isConnected)return [];
  try{
   const items=await linkCandidates(this.host,token.query,this.limit);
   if(this.disposed||request!==this.request||this.composing||this.input.value!==text||!this.input.isConnected)return [];
   if(items.length)this.completion={token,text};
   return items;
  }catch{return [];}
 }
 override renderSuggestion(value:LinkSuggestion,el:HTMLElement){
  if(!this.host.allowed(value.path)){el.textContent='来源不可用';return;}
  const title=el.createDiv();title.textContent=value.label;
  const path=el.createEl('small');path.textContent=value.path;
 }
 override selectSuggestion(value:LinkSuggestion,event:MouseEvent|KeyboardEvent){
  const completion=this.completion;
  this.dismiss();
  this.selectedAt=Date.now();
  if(event.instanceOf(KeyboardEvent)&&(event.ctrlKey||event.metaKey))return;
  if(!completion||completion.text!==this.input.value||!this.host.allowed(value.path)||this.composing)return;
  this.input.focus();
  this.input.setRangeText(value.value,completion.token.start,completion.token.end,'end');
  this.input.dispatchEvent(new Event('input',{bubbles:true}));
 }
}
export function attachLinkSuggest(plugin:HomePlugin,input:HTMLInputElement|HTMLTextAreaElement){
 const host:LinkCandidateHost={
  list:()=>plugin.data.list(),
  allowed:path=>plugin.data.allowed(path),
  sanitize:(text,path)=>plugin.data.sanitize(text,path),
  file:path=>plugin.app.vault.getFileByPath(path),
  cache:file=>file instanceof TFile?plugin.app.metadataCache.getFileCache(file):null,
  fuzzySearch:query=>prepareFuzzySearch(query)
 };
 return new LinkSuggest(plugin.app,input,host);
}
export interface QuickTaskParentOption {id:string;title:string;meta:string;depth:number}
export interface QuickTaskGoalOption {path:string;title:string;detail:string}
export interface QuickTaskSuggestOptions {
 now:()=>Date;
 today:()=>string;
 lists?:()=>{name:string;count?:number}[];
 goals?:()=>QuickTaskGoalOption[];
 tags?:()=>TaskTagCount[];
 onPickGoal?:(goal:QuickTaskGoalOption)=>void;
 parents?:()=>QuickTaskParentOption[];
 onPickParent?:(parent:QuickTaskParentOption)=>void;
}
type QuickTaskSuggestion=
 |{kind:'link';link:LinkSuggestion}
 |{kind:'list';label:string;value:string;detail:string}
 |{kind:'goal';goal:QuickTaskGoalOption}
 |{kind:'tag';label:string;value:string;detail:string}
 |{kind:'priority';label:string;value:string;detail:string;priority:Priority;icon:string}
 |{kind:'at';label:string;value:string;detail:string;icon:string;tone:string}
 |{kind:'parent';parent:QuickTaskParentOption};
const PRIORITY_SUGGESTIONS:{priority:Priority;token:string;label:string;detail:string;keywords:string[]}[]=[
 {priority:'highest',token:'!最高',label:'最高优先级',detail:'p0',keywords:['最高','urgent','p0','zg','zuigao']},
 {priority:'high',token:'!高',label:'高优先级',detail:'p1',keywords:['高','high','p1','g','gao']},
 {priority:'medium',token:'!中',label:'中优先级',detail:'p2',keywords:['中','medium','p2','z','zhong']},
 {priority:'low',token:'!低',label:'低优先级',detail:'p3',keywords:['低','low','p3','d','di']},
 {priority:'lowest',token:'!最低',label:'最低优先级',detail:'p4',keywords:['最低','lowest','p4','zd','zuidi']},
];
class QuickTaskSuggest extends AbstractInputSuggest<QuickTaskSuggestion> {
 private cleanups:(()=>void)[]=[];
 private completion?:{token:QuickTaskCompletion;text:string};
 private composing=false;
 private disposed=false;
 private request=0;
 private selectedAt=0;
 justSelected(){return Date.now()-this.selectedAt<120;}
 constructor(app:App,private input:HTMLInputElement,private host:LinkCandidateHost,private options:QuickTaskSuggestOptions){
  super(app,input);
  input.setAttribute('aria-autocomplete','list');
  const doc=input.ownerDocument;
  const listen=(target:EventTarget,name:string,listener:EventListener,capture=false)=>{target.addEventListener(name,listener,capture);this.cleanups.push(()=>target.removeEventListener(name,listener,capture));};
  listen(input,'compositionstart',()=>{this.composing=true;this.dismiss();});
  listen(input,'compositionend',()=>{this.composing=false;refreshAfterComposition(input,()=>!this.disposed&&!this.composing);});
  listen(input,'mouseup',()=>this.dismiss());
  listen(input,'keydown',event=>{const key=(event as KeyboardEvent).key;if(['ArrowLeft','ArrowRight','Home','End'].includes(key))this.dismiss();});
  listen(doc,'keydown',event=>{
   if(this.disposed||!this.input.isConnected){this.dispose();return;}
   const keys=event as KeyboardEvent;
   if(keys.target!==this.input||keys.isComposing)return;
   if(keys.key==='Escape'&&this.completion){keys.preventDefault();keys.stopPropagation();this.dismiss();}
  },true);
 }
 dismiss(){this.request++;this.completion=undefined;this.close();}
 dispose(){this.disposed=true;for(const cleanup of this.cleanups.splice(0))cleanup();this.dismiss();}
 private matchFields(query:string):(fields:string[])=>boolean{
  const needle=query.trim().toLocaleLowerCase();
  if(!needle)return ()=>true;
  const fuzzy=this.host.fuzzySearch(needle);
  return (fields:string[])=>{
   if(fields.some(field=>field.toLocaleLowerCase().includes(needle)))return true;
   return !!fuzzy&&fields.some(field=>!!fuzzy(field));
  };
 }
 private redundantExact(items:QuickTaskSuggestion[],query:string):boolean{
  const needle=query.trim().toLocaleLowerCase();
  if(!needle||items.length!==1)return false;
  const only=items[0];
  if(only.kind==='list'||only.kind==='tag'||only.kind==='priority'||only.kind==='at')return only.value.slice(1).toLocaleLowerCase()===needle;
  return false;
 }
 protected override async getSuggestions(_query:string):Promise<QuickTaskSuggestion[]>{
  const request=++this.request;const text=this.input.value;
  const token=quickTaskCompletion(text,this.input.selectionStart??-1,this.input.selectionEnd??-1);this.completion=undefined;
  if(this.disposed||this.composing||!token||!this.input.isConnected||this.input.disabled||this.input.ownerDocument.activeElement!==this.input)return [];
  if(token.kind==='link'){
   try{
    const items=await linkCandidates(this.host,token.query,this.limit);
    if(this.disposed||request!==this.request||this.composing||this.input.value!==text||!this.input.isConnected||this.input.disabled)return [];
    if(items.length)this.completion={token,text};
    return items.map(link=>({kind:'link',link}));
   }catch{return [];}
  }
  const match=this.matchFields(token.query);
  if(token.kind==='list'){
   const lists=this.options.lists?.()??[];
   const goals=this.options.goals?.()??[];
   const tags=this.options.tags?.()??[];
   const listNames=new Set(lists.map(item=>item.name.toLocaleLowerCase()));
   const items:QuickTaskSuggestion[]=[
    ...lists
     .filter(item=>match([item.name]))
     .slice(0,10)
     .map(item=>({kind:'list' as const,label:item.name,value:'#'+item.name,detail:item.count!==undefined?item.count+' 项':'清单'})),
    ...goals
     .filter(goal=>match([goal.title]))
     .slice(0,8)
     .map(goal=>({kind:'goal' as const,goal})),
    ...tags
     .filter(item=>!listNames.has(item.tag.slice(1).toLocaleLowerCase())&&match([item.tag,item.tag.slice(1)]))
     .slice(0,8)
     .map(item=>({kind:'tag' as const,label:item.tag,value:item.tag,detail:item.count>0?item.count+' 项':'标签'})),
   ];
   if(this.redundantExact(items,token.query))return [];
   if(items.length)this.completion={token,text};
   return items;
  }
  if(token.kind==='priority'){
   const items:QuickTaskSuggestion[]=PRIORITY_SUGGESTIONS
    .filter(item=>match([item.label,item.token,item.detail,...item.keywords]))
    .map(item=>({kind:'priority',label:item.label,value:item.token,detail:item.detail,priority:item.priority,icon:PRIORITY_ICONS[item.priority]}));
   if(this.redundantExact(items,token.query))return [];
   if(items.length)this.completion={token,text};
   return items;
  }
  if(token.kind==='at'){
   const items:QuickTaskSuggestion[]=quickAtOptions(this.options.now(),this.options.today())
    .filter(item=>match([item.label,item.token,item.detail,...item.keywords]))
    .slice(0,12)
    .map(item=>({
     kind:'at',label:item.label,value:item.token,detail:item.detail,
     icon:item.kind==='date'?'calendar':item.kind==='scheduled'?'calendar-clock':item.kind==='recurrence'?'repeat':item.token==='@聚焦'?'star':item.token==='@置顶'?'pin':'play',
     tone:item.kind,
    }));
   if(this.redundantExact(items,token.query))return [];
   if(items.length)this.completion={token,text};
   return items;
  }
  const parents=this.options.parents?.()??[];
  const items:QuickTaskSuggestion[]=parents
   .filter(parent=>match([parent.title,parent.meta]))
   .slice(0,12)
   .map(parent=>({kind:'parent',parent}));
  if(items.length)this.completion={token,text};
  return items;
 }
 override renderSuggestion(value:QuickTaskSuggestion,el:HTMLElement){
  el.classList.add('wb-qts-item');
  if(value.kind==='link'){
   if(!this.host.allowed(value.link.path)){el.textContent='来源不可用';return;}
   const row=node('div',el,'wb-qts-row');
   const lead=node('span',row,'wb-qts-icon');icon(lead,'file-text');
   const main=node('div',row,'wb-qts-main');
   node('span',main,'wb-qts-title',value.link.label);
   node('span',main,'wb-qts-sub',value.link.path);
   return;
  }
  if(value.kind==='list'){
   const row=node('div',el,'wb-qts-row');
   const lead=node('span',row,'wb-qts-icon');icon(lead,'folder');
   node('span',row,'wb-qts-title',value.label);
   node('span',row,'wb-qts-detail',value.detail);
   return;
  }
  if(value.kind==='goal'){
   const row=node('div',el,'wb-qts-row is-goal');
   const lead=node('span',row,'wb-qts-icon');icon(lead,'target');
   node('span',row,'wb-qts-title',value.goal.title);
   node('span',row,'wb-qts-detail',value.goal.detail);
   return;
  }
  if(value.kind==='tag'){
   const row=node('div',el,'wb-qts-row is-tag');
   const lead=node('span',row,'wb-qts-icon');icon(lead,'hash');
   node('span',row,'wb-qts-title',value.label);
   node('span',row,'wb-qts-detail',value.detail);
   return;
  }
  if(value.kind==='priority'){
   const row=node('div',el,'wb-qts-row is-prio-'+value.priority);
   const lead=node('span',row,'wb-qts-icon');icon(lead,value.icon);
   node('span',row,'wb-qts-title',value.label);
   node('span',row,'wb-qts-detail',value.value+' · '+value.detail);
   return;
  }
  if(value.kind==='at'){
   const row=node('div',el,'wb-qts-row is-at-'+value.tone);
   const lead=node('span',row,'wb-qts-icon');icon(lead,value.icon);
   node('span',row,'wb-qts-title',value.label);
   node('span',row,'wb-qts-detail',value.detail);
   return;
  }
  const row=node('div',el,'wb-qts-row is-parent');
  const lead=node('span',row,'wb-qts-icon');icon(lead,'corner-down-right');
  const main=node('div',row,'wb-qts-main');
  node('span',main,'wb-qts-title',value.parent.title);
  node('span',main,'wb-qts-sub',value.parent.meta);
 }
 override selectSuggestion(value:QuickTaskSuggestion,event:MouseEvent|KeyboardEvent){
  const completion=this.completion;
  this.dismiss();
  if(event.instanceOf(KeyboardEvent))this.selectedAt=Date.now();
  if(event.instanceOf(KeyboardEvent)&&(event.ctrlKey||event.metaKey))return;
  if(!completion||completion.text!==this.input.value||this.composing)return;
  this.input.focus();
  if(value.kind==='link'){
   if(!this.host.allowed(value.link.path))return;
   this.input.setRangeText(value.link.value,completion.token.start,completion.token.end,'end');
   this.input.dispatchEvent(new Event('input',{bubbles:true}));
   return;
  }
  if(value.kind==='parent'){
   const before=this.input.value.slice(0,completion.token.start);
   const after=this.input.value.slice(completion.token.end);
   const start=before.endsWith(' ')&&(!after||after.startsWith(' '))?completion.token.start-1:completion.token.start;
   this.input.setRangeText('',start,completion.token.end,'end');
   this.input.dispatchEvent(new Event('input',{bubbles:true}));
   this.options.onPickParent?.(value.parent);
   return;
  }
  if(value.kind==='goal'){
   const before=this.input.value.slice(0,completion.token.start);
   const after=this.input.value.slice(completion.token.end);
   const start=before.endsWith(' ')&&(!after||after.startsWith(' '))?completion.token.start-1:completion.token.start;
   this.input.setRangeText('',start,completion.token.end,'end');
   this.input.dispatchEvent(new Event('input',{bubbles:true}));
   this.options.onPickGoal?.(value.goal);
   return;
  }
  const after=this.input.value.slice(completion.token.end);
  const insert=value.value+(after.startsWith(' ')?'':' ');
  this.input.setRangeText(insert,completion.token.start,completion.token.end,'end');
  this.input.dispatchEvent(new Event('input',{bubbles:true}));
 }
}
export function attachQuickTaskSuggest(plugin:HomePlugin,input:HTMLInputElement,options:QuickTaskSuggestOptions){
 const host:LinkCandidateHost={
  list:()=>plugin.data.list(),
  allowed:path=>plugin.data.allowed(path),
  sanitize:(text,path)=>plugin.data.sanitize(text,path),
  file:path=>plugin.app.vault.getFileByPath(path),
  cache:file=>file instanceof TFile?plugin.app.metadataCache.getFileCache(file):null,
  fuzzySearch:query=>prepareFuzzySearch(query)
 };
 return new QuickTaskSuggest(plugin.app,input,host,options);
}
export function linkField(parent:HTMLElement,plugin:HomePlugin,label:string,initial:string,register?:(suggest:{dispose():void})=>void){
 const group=node('label',parent,'wb-field',label);const row=node('div',group,'wb-field-row');const input=node('input',row);input.type='text';input.setAttribute('aria-label',label);input.value=initial;input.placeholder='https://… 或 [[笔记]]';
 const suggest=attachLinkSuggest(plugin,input);register?.(suggest);
 const pick=button(row,'',()=>{void new NotePickerModal(plugin,path=>{void plugin.data.shortestLinkPath(path).then(link=>{input.value='[['+link+']]';input.dispatchEvent(new Event('input',{bubbles:true}));});}).load();},'wb-pick');icon(pick,'file-search');pick.setAttribute('aria-label','选择笔记');
 return input;
}
export function showMoveMenu(anchor:HTMLElement,options:string[],pick:(name:string)=>void){
 const menu=new Menu();
 for(const name of options)menu.addItem(item=>item.setTitle('移到 '+name).onClick(()=>pick(name)));
 if(!options.length)menu.addItem(item=>item.setTitle('没有其他清单').setDisabled(true));
 showMenuAt(anchor,menu);
}
export function showTaskDueMenu(anchor:HTMLElement,app:App,current:string|undefined,now:Date,context:'draft'|'task'|'batch',select:(due:string,label:string)=>void,scheduled?:{current?:string;select:(date:string,label:string)=>void}){
 const menu=new Menu();const today=calendarDate(localCalendar(now));
 const shift=(days:number)=>calendarDate(calendarShiftParts(now,days));
 const choice=(label:string,due:string)=>menu.addItem(item=>item.setTitle(scheduled?'截止'+label:label).setChecked(current===due).onClick(()=>select(due,label)));
 choice('今天',today);choice('明天',shift(1));
 if(context!=='draft')choice('后天',shift(2));
 choice('一周后',shift(7));
 if(context!=='draft'){
  const weekday=new Date(today+'T00:00:00Z').getUTCDay();
  choice('下周一',shift((8-weekday)%7||7));
 }
 menu.addSeparator();
 menu.addItem(item=>item.setTitle(scheduled?'选截止日期…':'选日期…').setIcon('calendar-days').onClick(()=>new DueDateModal(app,current??'',due=>select(due,shortDate(due,today)),scheduled?{title:'截止日期',ariaLabel:'截止日期',clearLabel:'清除截止日期'}:undefined).open()));
 if(current||context==='batch')menu.addItem(item=>item.setTitle(context==='task'||scheduled?'清除截止日期':'清除日期').setIcon('x').onClick(()=>select('','')));
 if(scheduled){
  menu.addSeparator();
  const sChoice=(label:string,date:string)=>menu.addItem(item=>item.setTitle(label).setIcon('calendar-clock').setChecked(scheduled.current===date).onClick(()=>scheduled.select(date,label)));
  sChoice('计划今天',today);
  sChoice('计划明天',shift(1));
  menu.addItem(item=>item.setTitle('选计划日期…').setIcon('calendar-clock').onClick(()=>new DueDateModal(app,scheduled.current??'',date=>scheduled.select(date,shortDate(date,today)),{title:'计划日期',ariaLabel:'计划日期',clearLabel:'清除计划日期'}).open()));
  if(scheduled.current)menu.addItem(item=>item.setTitle('清除计划日期').setIcon('x').onClick(()=>scheduled.select('','')));
 }
 showMenuAt(anchor,menu);
}
export function showTaskScheduledMenu(anchor:HTMLElement,app:App,current:string|undefined,now:Date,context:'draft'|'task'|'batch',select:(scheduled:string,label:string)=>void){
 const menu=new Menu();const today=calendarDate(localCalendar(now));
 const shift=(days:number)=>calendarDate(calendarShiftParts(now,days));
 const choice=(label:string,date:string)=>menu.addItem(item=>item.setTitle(label).setChecked(current===date).onClick(()=>select(date,label)));
 choice('今天',today);choice('明天',shift(1));
 if(context!=='draft')choice('后天',shift(2));
 choice('一周后',shift(7));
 if(context!=='draft'){
  const weekday=new Date(today+'T00:00:00Z').getUTCDay();
  choice('下周一',shift((8-weekday)%7||7));
 }
 menu.addSeparator();
 menu.addItem(item=>item.setTitle('选日期…').setIcon('calendar-days').onClick(()=>new DueDateModal(app,current??'',date=>select(date,shortDate(date,today)),{title:'计划日期',ariaLabel:'计划日期',clearLabel:'清除计划日期'}).open()));
 if(current||context==='batch')menu.addItem(item=>item.setTitle(context==='task'?'清除计划日期':'清除日期').setIcon('x').onClick(()=>select('','')));
 showMenuAt(anchor,menu);
}
export function showTaskRecurrenceMenu(anchor:HTMLElement,app:App,current:string,select:(rule:string,message:string)=>void){
 const menu=new Menu();
 const active=parseRecurrenceRule(current);
 const isPreset=active&&active.interval===1&&!active.whenDone&&active.weekday===undefined&&active.monthDay===undefined;
 const apply=(raw:string)=>{
  if(raw===current)return;
  const rule=parseRecurrenceRule(raw);
  select(raw,rule?'重复已设为「'+formatRecurrenceLabel(rule)+'」'+(rule.whenDone?'，按完成日期起算':''):'已清除重复');
 };
 for(const [label,raw] of Object.entries(RECURRENCE_PRESETS)){
  const checked=!!isPreset&&formatRecurrenceLabel(active)===label;
  menu.addItem(item=>item.setTitle(label).setChecked(checked).onClick(()=>{if(!checked)apply(raw);}));
 }
 menu.addSeparator();
 menu.addItem(item=>item.setTitle('自定义重复…').setChecked(!!active&&!isPreset).onClick(()=>new TaskRecurrenceModal(app,current,apply).open()));
 if(current)menu.addItem(item=>item.setTitle('清除重复').setIcon('x').onClick(()=>apply('')));
 showMenuAt(anchor,menu);
}
const PRIORITY_ICONS:Record<Priority,string>={highest:'chevrons-up',high:'chevron-up',medium:'equal',normal:'minus',low:'chevron-down',lowest:'chevrons-down'};
export function showTaskPriorityMenu(anchor:HTMLElement,current:Priority,select:(priority:Priority)=>void){
 const menu=new Menu();
 for(const [value,info] of Object.entries(priorities) as [Priority,{label:string;mark:string}][]){
  const label=value==='normal'?'无优先级':info.label;
  menu.addItem(item=>{
   item.setTitle(label).setIcon(PRIORITY_ICONS[value]).setChecked(current===value).onClick(()=>select(value));
   (item as unknown as {dom?:HTMLElement}).dom?.classList.add('wb-prio-item','is-'+value);
  });
 }
 showMenuAt(anchor,menu);
}
export function addSubmenuItem(
 menu:Menu,
 anchor:HTMLElement,
 options:{title:string;mobileTitle?:string;icon:string;disabled?:boolean;fill:(sub:Menu)=>void}
){
 menu.addItem(item=>{
  const sub=(item as typeof item&{setSubmenu?:()=>Menu}).setSubmenu?.();
  item.setTitle(sub?options.title:(options.mobileTitle??options.title+'…')).setIcon(options.icon).setDisabled(!!options.disabled);
  if(sub){options.fill(sub);return;}
  item.onClick(()=>{
   const next=new Menu();
   options.fill(next);
   showMenuAt(anchor,next);
  });
 });
}
export function fillTaskCopyMenu(menu:Menu,onPick:(format:TaskCopyFormat)=>void,count?:number){
 const suffix=count&&count>1?'（'+count+' 项）':'';
 menu.addItem(item=>item.setTitle('复制任务文本'+suffix).setIcon('copy').onClick(()=>onPick('plain')));
 menu.addItem(item=>item.setTitle('复制为 Markdown'+suffix).setIcon('list-checks').onClick(()=>onPick('markdown')));
}
export function showTaskCopyMenu(anchor:HTMLElement,onPick:(format:TaskCopyFormat)=>void,count?:number){
 const menu=new Menu();
 fillTaskCopyMenu(menu,onPick,count);
 showMenuAt(anchor,menu);
}
export function canHostChildren(row?:WorkbenchRecord){return !!row&&row.depth<3&&!row.problem&&!row.blockedBy;}
export function structureReason(row:WorkbenchRecord){return row.blockedBy?'先重新打开上层的 '+row.blockedBy:'';}
