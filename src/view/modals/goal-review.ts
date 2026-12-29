import { Notice, Component, Modal, setTooltip } from 'obsidian';
import { calendarDay } from '../../calendar';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type { MessageKey } from '../../i18n';
import type HomePlugin from '../../main';
import { SourceError } from '../../source';
import { collectGoalReviewEvidence, goalReviewHeading, goalReviewIndex, insertGoalReview, parseGoalReviews, planPeriodBounds, planProgress, renderGoalReviewMarkdown, reviewChecks, reviewContext, reviewStatuses, type GoalEvidence, type ReviewDraft } from '../../workbench/goal-reviews';
import { ReviewNoteExists, type LongTermGoal } from '../../workbench/long-term-goals';
import { GOAL_TASK_SECTION, scanWorkbench } from '../../workbench/parse';
import { walk } from '../../workbench/tree';
import { button, errorText, icon, modKey, node } from '../dom';
import { checkinCount, metricSummary } from '../goal-summary';
import { reviewBody, reviewTaskEditor, stalledTasks } from '../goal-review-actions';
import { renderMarkdownPreview } from '../record-compose-parts';
import { planEditor } from './goal-plan';

type Field='useful'|'blocker'|'nextAdjustment';
type Draft=Pick<ReviewDraft,Field|'previousCheck'|'previousAdjustment'>&{status?:typeof reviewStatuses[number];selected:Set<string>;separate:boolean};
const sessions=new WeakMap<HomePlugin,Map<string,Draft>>();
const prompts={
 habit:['reviewHabitUseful','reviewHabitBlocker','reviewHabitNext'],
 skill:['reviewSkillUseful','reviewSkillBlocker','reviewSkillNext'],
 project:['reviewProjectUseful','reviewProjectBlocker','reviewProjectNext']
} as const;
const groups={
 project:['reviewOutput','reviewStalled','reviewInsights','reviewNotes'],
 habit:['reviewNotes','reviewInsights','reviewOutput','reviewStalled'],
 skill:['reviewInsights','reviewNotes','reviewOutput','reviewStalled']
} as const;
interface Choice {
 id:string;
 group:typeof groups.project[number];
 title:string;
 meta:string;
 detail:string;
 path:string;
 line:number;
 value:string;
 high?:boolean;
 issue?:boolean;
 link?:boolean;
}
const states={pending:'reviewPending',doing:'reviewDoing',paused:'reviewPaused',abandoned:'reviewAbandoned',done:'reviewDone',unknown:'reviewUnknown'} as const;

function choicesFor(plugin:HomePlugin,e:GoalEvidence){
 const t=plugin.t.bind(plugin);
 const rows:Choice[]=[];
 for(const {kind,record,text,alias,link} of e.progress){
  const label=t(kind==='issue'?'goalIssue':kind==='lesson'?'goalLesson':'goalProgress');
  rows.push({
   id:'record:'+record.path+'#'+record.heading+(record.ambiguous?':'+record.line:''),
   group:kind==='progress'?'reviewNotes':'reviewInsights',
   title:alias,meta:(record.starred?'★ ':'')+label+' · '+record.date+' '+record.time,detail:text,
   path:record.path,line:record.line,value:link,link:true,high:!!record.starred||kind!=='progress',issue:kind==='issue'
  });
 }
 const occurrences=new Map<string,number>();
 for(const entry of e.checkinsWithNotes){
  const occurrence=occurrences.get(entry.fingerprint)??0;
  occurrences.set(entry.fingerprint,occurrence+1);
  const stamp=[entry.date,entry.time].filter(Boolean).join(' ');
  const metric=entry.metric;
  const amount=metric?metric.name+' '+metric.value+' '+metric.unit:entry.metricRaw;
  const title=[amount,entry.note].filter(Boolean).join(' · ');
  rows.push({id:'checkin:'+occurrence+':'+entry.fingerprint,group:'reviewNotes',title,meta:t('goalSection')+' · '+stamp,
   detail:[stamp,amount,entry.note].filter(Boolean).join('\n'),path:entry.path,line:entry.line,value:stamp+' · '+title});
 }
 for(const task of [...e.completedTasks,...e.blockerTasks]){
  const issue=task.state!=='done';
  const stage=t(task.state==='pending'?'reviewOverdue':states[task.state]);
  const meta=[stage,task.completed,task.due?t('reviewDue')+' '+task.due:''].filter(Boolean).join(' · ');
  const children=task.children.map(item=>(item.depth===3?'  ':'')+'- '+t(states[item.state])+' · '+item.title);
  rows.push({id:'task:'+(task.id??task.line),group:issue?'reviewStalled':'reviewOutput',title:task.title,meta,
   detail:[meta,task.note,...children].filter(Boolean).join('\n'),path:task.path,line:task.line,issue,
   value:issue?task.title+' · '+meta:task.title});
 }
 return rows;
}

function segments<T extends string>(host:HTMLElement,items:readonly (readonly [T,string])[],action:(key:T)=>void){
 const controls=items.map(([key,text])=>({key,el:button(host,text,()=>action(key),'wb-goal-review-segment')}));
 return (value?:T)=>{
  for(const {key,el} of controls)el.setAttribute('aria-pressed',String(key===value));
 };
}

export class GoalReviewModal extends Modal {
 private previewComponent?:Component;
 private previewRun=0;
 private unmountPlan?:()=>void;
 constructor(private readonly plugin:HomePlugin,private goal:LongTermGoal,private readonly options:{initialRange?:'week'|'last';onReturn?:()=>void}={}){super(plugin.app);}
 private clearPreview(){
  this.previewRun++;
  this.previewComponent?.unload();
  this.previewComponent=undefined;
 }
 onClose(){
  this.unmountPlan?.();
  this.unmountPlan=undefined;
  this.clearPreview();
 }
 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-goal-review-host');
  this.contentEl.classList.add('wb-modal','wb-goal-wizard');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent=this.goal.title+' · '+this.plugin.t('reviewWrite');
  this.contentEl.onkeydown=event=>{
   if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing||event.repeat)return;
   const save=this.contentEl.querySelector('[data-wb-focus="goal-review-save"]');
   if(!save?.instanceOf(HTMLButtonElement))return;
   event.preventDefault();event.stopPropagation();save.click();
  };
  void this.load().catch(error=>{this.contentEl.textContent=errorText(error);});
 }
 private returnButton(parent:HTMLElement){
  const back=this.options.onReturn;
  if(back)button(parent,this.plugin.t('reviewReturn'),()=>{this.close();back();},'wb-text-button wb-goal-review-return');
 }
 private async load(){
  const {plugin,goal,contentEl:host}=this;
  const [records]=await Promise.all([plugin.records.snapshot().catch(()=>({items:[],failures:1})),plugin.data.ensureLinkCandidates().catch(()=>undefined)]);
  if(!host.isConnected)return;
  const tasks=scanWorkbench(goal.version,goal.path,GOAL_TASK_SECTION).items.flatMap(row=>[...walk(row)]).filter(task=>task.depth<=3);
  const now=plugin.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const t=plugin.t.bind(plugin);
  const bar=node('div',host,'wb-goal-review-period');
  const switches=node('div',bar,'wb-goal-review-segments');
  switches.setAttribute('aria-label',t('reviewRange'));
  const dates=node('div',bar,'wb-goal-review-dates');
  const stamp=node('span',bar,'wb-goal-review-stamp');
  this.returnButton(bar);
  const date=(label:string)=>{
   const input=node('input',dates);
   input.type='date';input.setAttribute('aria-label',label);
   return input;
  };
  const from=date(t('reviewFrom')),to=date(t('reviewTo'));
  const body=node('div',host,'wb-goal-review-body');
  const update=()=>{
   stamp.textContent=from.value+' — '+to.value;
   this.clearPreview();
   body.replaceChildren();
   if(!calendarDay(from.value)||!calendarDay(to.value)||to.value<from.value){
    node('p',body,'wb-warning',t('reviewInvalid'));return;
   }
   const evidence=collectGoalReviewEvidence({goal,from:from.value,to:to.value,tasks,records:records.items,data:plugin.data,today});
   const {existing}=reviewContext(goal.reviews,evidence.from,evidence.to);
   const compose=(separateTaken=false)=>this.compose(body,evidence,records.failures,separateTaken);
   if(existing){
    const separatePath=plugin.goals.reviewPath(goal,evidence.from,evidence.to);
    const separateTaken=existing.path!==goal.path||!!this.app.vault.getAbstractFileByPath(separatePath);
    const card=node('div',body,'wb-goal-duplicate');
    node('span',card,'wb-label',t('reviewExists'));
    button(card,t('reviewOpenExisting'),()=>{const target=plugin.goals.reviewTarget(existing);return this.openAndClose(target.path,target.line);},'wb-primary');
    button(card,t('reviewAnother'),()=>{card.remove();compose(separateTaken);},'wb-text-button');
   }else compose();
  };
  const ranges=[['week',t('goalWeek')],['last',t('reviewLast')],['month',t('goalMonth')],['custom',t('reviewCustom')]] as const;
  const choose=(key:typeof ranges[number][0])=>{
   highlight(key);
   dates.hidden=key!=='custom';stamp.hidden=!dates.hidden;
   if(key!=='custom'){
    const period=planPeriodBounds(key==='month'?'monthly':'weekly',key==='last'?calendarDate(calendarShiftParts(now,-7)):today);
    from.value=period.from;to.value=period.to;
   }
   update();
  };
  const highlight=segments(switches,ranges,choose);
  dates.addEventListener('change',update);
  choose(this.options.initialRange??'week');
 }
 private async openLine(path:string,line:number){
  if(!this.plugin.data.allowed(path))throw new SourceError('forbidden');
  const file=this.app.vault.getFileByPath(path);
  if(!file)throw new SourceError('missing');
  const current=this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit);
  const leaf=this.app.workspace.getLeaf('tab');
  await leaf.openFile(file,{active:false,eState:{line}});
  if(current&&current!==leaf)this.app.workspace.setActiveLeaf(current,{focus:false});
  new Notice(this.plugin.t('goalReviewBgOpen').replace('{name}',file.basename));
 }
 private openAndClose(path:string,line:number){
  this.close();
  return this.plugin.openTarget({kind:'note',path,line});
 }
 private facts(host:HTMLElement,e:GoalEvidence){
  const {plugin}=this;
  const t=plugin.t.bind(plugin);
  const {stats,shape}=e;
  const card=node('div',host,'wb-goal-facts');
  const stat=(label:MessageKey,value:string|number)=>{
   const item=node('span',card);
   item.appendText(t(label)+' ');
   node('span',item,'wb-label',String(value));
  };
  if(shape==='project'){
   stat('reviewThisPeriod',e.completedTasks.length);
   stat('reviewTotal',e.doneTasks+'/'+e.totalTasks);
   stat('reviewHeld',e.blockerTasks.length);
   return;
  }
  if(shape==='habit'||stats.count){
   stat('reviewCheckins',stats.days+' '+t('planDays')+' · '+checkinCount(plugin,stats.count));
   const amount=metricSummary(plugin,stats);
   if(amount)node('span',card,'wb-label',amount);
  }
  if(shape==='skill'){
   for(const [kind,label] of [['lesson','goalLesson'],['issue','goalIssue'],['progress','goalProgress']] as const){
    const count=e.progress.filter(item=>item.kind===kind).length;
    if(count)stat(label,count);
   }
   if(e.relatedNotes.length)stat('goalRelated',e.relatedNotes.length);
   if(!card.childElementCount)card.remove();
  }else{
   const progress=planProgress(e.evaluation,plugin.resolvedLocale());
   if(progress)node('span',card,'wb-label',progress);
   const rhythm=node('div',card,'wb-goal-review-rhythm');
   for(const day of e.rhythm){
    const dot=node('span',rhythm);
    dot.dataset.level=day.date>e.today?'future':String(Math.min(4,day.count));
    const label=day.date+(day.end!==day.date?' — '+day.end:'')+' · '+checkinCount(plugin,day.count);
    setTooltip(dot,label);dot.setAttribute('aria-label',label);
   }
  }
 }
 private evidence(host:HTMLElement,e:GoalEvidence,rows:Choice[],draft:Draft,failures:number,change:()=>void,cite:(row:Choice)=>void){
  const {plugin,goal}=this;
  const t=plugin.t.bind(plugin);
  const {previous}=reviewContext(goal.reviews,e.from,e.to);
  const adjustment=previous?.nextAdjustment&&plugin.data.sanitize(previous.nextAdjustment,goal.path).text;
  if(draft.previousAdjustment!==adjustment)draft.previousCheck=undefined;
  draft.previousAdjustment=adjustment;
  if(previous&&adjustment){
   const card=node('div',host,'wb-goal-decision');
   const head=node('div',card,'wb-goal-decision-head');
   node('span',head,'wb-label',t('reviewPrevious')+' · '+previous.heading);
   button(head,t('reviewOpenPrevious'),()=>{
    const target=plugin.goals.reviewTarget(previous);
    return this.openLine(target.path,target.line);
   },'wb-text-button');
   node('p',card,'',adjustment);
   const checks=node('div',card,'wb-goal-review-status wb-goal-review-check');
   checks.setAttribute('aria-label',t('reviewPreviousCheck'));
   const syncChecks=segments(checks,reviewChecks.map(id=>[id,t(id)] as const),value=>{
    draft.previousCheck=value===draft.previousCheck?undefined:value;
    syncChecks(draft.previousCheck);change();
   });
   syncChecks(draft.previousCheck);
   reviewBody(plugin,card,previous,t('reviewFull'));
  }
  this.facts(host,e);
  if(failures)node('p',host,'wb-hint',t('goalUnavailable'));
  const filters=node('div',host,'wb-goal-review-filters');
  const tools=node('div',host,'wb-goal-review-tools');
  const count=node('span',tools);
  const choices=node('div',host,'wb-goal-evidence');
  const boxes=new Map<string,HTMLInputElement>();
  const sync=()=>{
   let n=0;
   for(const [id,box] of boxes){
    box.checked=draft.selected.has(id);
    if(box.checked)n++;
   }
   count.textContent=t('reviewSelected').replace('{n}',String(n));
  };
  const setAll=(checked:boolean)=>{
   if(!checked)draft.selected.clear();
   else for(const row of rows)if(!sections.get(row.group)?.hidden)draft.selected.add(row.id);
   sync();change();
  };
  button(tools,t('reviewSelectAll'),()=>setAll(true),'wb-text-button');
  button(tools,t('reviewClear'),()=>setAll(false),'wb-text-button');
  const sections=new Map<Choice['group'],HTMLElement>();
  const labels:[Choice['group'],string][]=[];
  for(const group of groups[e.shape]){
   const items=rows.filter(row=>row.group===group);
   if(!items.length)continue;
   labels.push([group,t(group)+' '+items.length]);
   const section=node('div',choices);
   sections.set(group,section);
   for(const row of items){
    const item=node('div',section,'wb-goal-choice');
    const label=node('label',item);
    const box=node('input',label);box.type='checkbox';
    boxes.set(row.id,box);
    box.addEventListener('change',()=>{
     if(box.checked)draft.selected.add(row.id);else draft.selected.delete(row.id);
     sync();change();
    });
    const copy=node('span',label);
    node('span',copy,'wb-goal-review-meta',row.meta);
    node('span',copy,'wb-goal-review-title',row.title);
    const expand=button(item,'',()=>{
     detail.hidden=!detail.hidden;expand.setAttribute('aria-expanded',String(!detail.hidden));
    },'wb-text-button wb-goal-review-expand');
    icon(expand,'chevron-down');expand.setAttribute('aria-expanded','false');
    expand.setAttribute('aria-label',t('reviewDetails')+' · '+row.title);
    button(item,t('reviewCite'),()=>cite(row),'wb-text-button wb-goal-review-cite');
    const detail=node('div',item,'wb-goal-review-detail');
    detail.hidden=true;
    node('div',detail,'',row.detail);
    button(detail,t('reviewSource'),()=>this.openLine(row.path,row.line),'wb-text-button');
   }
  }
  const show=(key:Choice['group'])=>{
   highlight(key);
   for(const [group,el] of sections)el.hidden=key!==group;
  };
  const highlight=segments(filters,labels,show);
  if(labels.length)show(labels[0][0]);
  else{
   tools.hidden=true;
   node('p',choices,'wb-hint',t('reviewNoActivity'));
  }
  sync();
  if(e.undatedCompletedTasks.length){
   const details=node('details',host,'wb-goal-review-extra');
   node('summary',details,'',t('reviewUndated').replace('{n}',String(e.undatedCompletedTasks.length)));
   for(const task of e.undatedCompletedTasks)button(details,task.title,()=>this.openLine(task.path,task.line),'wb-text-button');
  }
  if(e.relatedNotes.length){
   const details=node('details',host,'wb-goal-review-extra');
   node('summary',details,'',t('goalRelated')+' · '+e.relatedNotes.length);
   for(const note of e.relatedNotes)button(details,note.title+' · '+note.count,()=>this.openLine(note.path,0),'wb-text-button');
  }
 }
 private compose(host:HTMLElement,e:GoalEvidence,failures:number,separateTaken=false){
  const {plugin,goal}=this;
  const t=plugin.t.bind(plugin);
  const locale=plugin.resolvedLocale();
  const {from,to}=e;
  const key=goal.path+'|'+from+'|'+to;
  const drafts=sessions.get(plugin)??new Map<string,Draft>();
  sessions.set(plugin,drafts);
  const rows=choicesFor(plugin,e);
  const draft:Draft=drafts.get(key)??{useful:'',blocker:'',nextAdjustment:'',selected:new Set(rows.filter(row=>row.high).map(row=>row.id)),separate:false};
  if(separateTaken&&draft.separate)draft.separate=false;
  const tabs=node('div',host,'wb-goal-review-tabs');
  const columns=node('div',host,'wb-goal-review-columns');
  const left=node('section',columns,'wb-goal-review-left');
  const right=node('section',columns,'wb-goal-review-right');
  const pane=(value:'facts'|'write')=>{columns.dataset.pane=value;highlightTab(value);};
  const highlightTab=segments(tabs,[['facts',t('reviewFacts')],['write',t('reviewWrite')]],pane);
  pane('facts');
  node('h3',left,'wb-goal-review-heading',t('reviewFacts'));
  const rightHeading=node('h3',right,'wb-goal-review-heading',t('reviewThinking'));
  const editor=node('div',right,'wb-goal-review-editor');
  const statusBar=node('div',editor,'wb-goal-review-status');
  node('span',statusBar,'',t('reviewStatus'));
  const highlightStatus=segments(statusBar,reviewStatuses.map(id=>[id,t(id)] as const),value=>{
   draft.status=value===draft.status?undefined:value;
   highlightStatus(draft.status);change();
  });
  highlightStatus(draft.status);
  const fields=new Map<Field,HTMLTextAreaElement>();
  let active:Field|undefined;
  const labels=[['useful','reviewUseful'],['blocker','reviewBlocker'],['nextAdjustment','reviewAdjustment']] as const;
  labels.forEach(([name,label],i)=>{
   const input=node('textarea',node('label',editor,'wb-goal-review-field',t(label)));
   input.name=name;input.rows=3;input.value=draft[name];
   input.placeholder=t(prompts[e.shape][i]);
   fields.set(name,input);
   input.addEventListener('focus',()=>{active=name;});
   input.addEventListener('input',()=>{draft[name]=input.value;change();});
  });
  const preview=node('div',right,'wb-goal-preview');
  preview.hidden=true;
  const status=node('div',host,'wb-form-status');status.setAttribute('role','alert');
  const foot=node('footer',host,'wb-goal-review-footer');
  const destination=node('div',foot,'wb-goal-review-destination');
  const options=node('div',destination,'wb-goal-review-segments');
  options.setAttribute('aria-label',t('reviewDestination'));
  const path=node('div',destination,'wb-goal-review-path');
  const actions=node('div',foot,'wb-goal-review-actions');
  const separatePath=plugin.goals.reviewPath(goal,from,to);
  const markdown=()=>{
   const selected=rows.filter(row=>draft.selected.has(row.id));
   return renderGoalReviewMarkdown(e,{
    ...draft,status:draft.status?t(draft.status):undefined,
    links:selected.filter(row=>row.link).map(row=>row.value),
    tasks:selected.filter(row=>!row.link).map(row=>row.value)
   },locale);
  };
  const refresh=()=>{
   if(preview.hidden)return;
   const text=(draft.separate?'[['+plugin.data.shortestLink(goal.path)+']]\n\n':'')+markdown();
   this.clearPreview();
   const run=this.previewRun;
   const component=new Component();
   component.load();
   this.previewComponent=component;
   void renderMarkdownPreview(plugin,preview,text,draft.separate?separatePath:goal.path,component).then(()=>{
    if(run!==this.previewRun||!preview.isConnected){component.unload();return;}
   });
  };
  const change=()=>{drafts.set(key,draft);status.textContent='';refresh();};
  const highlightDestination=segments(options,[['append',t('reviewAppend')],['separate',t('reviewSeparate')]],value=>{
   draft.separate=value==='separate';showPath();change();
  });
  if(separateTaken){const sepBtn=options.querySelectorAll('button')[1];if(sepBtn)setTooltip(sepBtn,t('reviewTaken'));}
  const heading=goalReviewHeading(goal.version);
  const showPath=()=>{
   highlightDestination(draft.separate?'separate':'append');
   path.textContent=draft.separate?separatePath:goal.path+' → ## '+heading;
   setTooltip(path,path.textContent);
  };
  showPath();
  const toggle=(show:boolean)=>{
   pane('write');
   preview.hidden=!show;editor.hidden=show;
   rightHeading.textContent=t(show?'reviewPreview':'reviewThinking');
   toggleBtn.replaceChildren();icon(toggleBtn,show?'pencil':'eye');
   node('span',toggleBtn,'',t(show?'reviewEdit':'reviewPreview'));
   toggleBtn.setAttribute('aria-pressed',String(show));
   right.scrollTop=0;
   if(show)refresh();else this.clearPreview();
  };
  const toggleBtn=button(actions,'',()=>toggle(preview.hidden),'wb-goal-review-toggle');
  toggleBtn.setAttribute('aria-pressed','false');icon(toggleBtn,'eye');node('span',toggleBtn,'',t('reviewPreview'));
  const cite=(row:Choice)=>{
   const name=active??(row.issue?'blocker':'useful');
   const field=fields.get(name)!;
   if(!preview.hidden)toggle(false);else pane('write');
   const at=active?field.selectionEnd:field.value.length;
   const before=at&&!field.value.slice(0,at).endsWith('\n')?'\n':'';
   const after=at<field.value.length&&field.value[at]!=='\n'?'\n':'';
   field.setRangeText(before+row.value+after,at,at,'end');
   draft[name]=field.value;change();
   field.focus();field.scrollIntoView({block:'nearest'});
  };
  this.evidence(left,e,rows,draft,failures,change,cite);
  button(actions,t('goalCancel'),()=>this.close());
  const save=button(actions,t('goalSave'),async()=>{
   if(this.contentEl.inert)return;
   if(!draft.previousCheck&&![draft.useful,draft.blocker,draft.nextAdjustment].some(value=>value.trim())&&!rows.some(row=>draft.selected.has(row.id))){
    status.textContent=t('reviewEmpty');return;
   }
   this.contentEl.inert=true;
   let savedPath=goal.path,line=0,version=goal.version;
   try{
    const text=markdown();
    if(draft.separate){
     version=insertGoalReview(goal.version,goal.path,goalReviewIndex(text,separatePath)).text;
     savedPath=await plugin.goals.createGoalReview(goal,from,to,text);
    }else{
     version=insertGoalReview(goal.version,goal.path,text).text;
     line=await plugin.goals.appendGoalReview(goal,text);
    }
   }catch(error){
    status.replaceChildren();
    if(error instanceof ReviewNoteExists){
     status.textContent=t('reviewTaken');
    }else{
     status.textContent=t('reviewConflict')+' '+errorText(error)+' ';
     button(status,plugin.t('goalReviewReload'),()=>{
      void (async()=>{
       plugin.data.invalidateContent(goal.path);
       const refreshed=(await plugin.goals.list()).find(item=>item.path===goal.path);
       if(refreshed)this.goal=refreshed;
       this.contentEl.replaceChildren();
       void this.load();
      })();
     },'wb-text-button');
    }
    return;
   }finally{this.contentEl.inert=false;}
   drafts.delete(key);
   this.success(savedPath,line,version,e,draft.nextAdjustment);
   plugin.refresh(goal.path);
  },'wb-primary');
  save.dataset.wbFocus='goal-review-save';
  setTooltip(save,modKey()+' + Enter');
 }
 private success(path:string,line:number,version:string,e:GoalEvidence,adjustment:string){
  const {plugin,goal,contentEl:host}=this;
  this.clearPreview();
  const t=plugin.t.bind(plugin);
  const saved={...goal,version};
  const changed=async()=>{saved.version=await plugin.goals.afterReviewTaskChange(saved);};
  this.modalEl.classList.add('is-saved');
  host.classList.add('is-saved');host.replaceChildren();host.scrollTop=0;
  this.titleEl.textContent=goal.title;
  const main=node('div',host,'wb-goal-followup');
  const receipt=node('div',main,'wb-goal-receipt');
  const heading=node('span',receipt,'wb-label');
  icon(heading,'circle-check');node('span',heading,'',t('reviewSaved'));
  node('div',receipt,'wb-hint',path);
  const links=node('div',receipt,'wb-goal-task-actions');
  button(links,t('reviewOpen'),async()=>{
   if(path===goal.path){
    const current=parseGoalReviews(await plugin.data.read(path),path);
    line=reviewContext(current,e.from,e.to).existing?.line??line;
   }
   return this.openAndClose(path,line);
  },'wb-text-button');
  this.returnButton(links);
  const footer=node('footer',main,'wb-goal-task-actions');
  const finish=button(footer,t('reviewFinish'),()=>this.close());
  const promote=()=>{
   if(!main.querySelector('.wb-primary:not(:disabled)'))finish.classList.add('wb-primary');
  };
  const onChanged=async()=>{await changed();promote();};
  const tasks=()=>reviewTaskEditor(plugin,main,saved,adjustment,e.shape==='habit',onChanged);
  if(e.shape!=='habit')tasks();
  if(e.shape==='project')stalledTasks(plugin,main,saved,e,onChanged);
  if(goal.checkinEnabled||goal.plan){
   const panel=node('section',main,'wb-goal-adjust');
   this.unmountPlan=planEditor(plugin,panel,saved,true,()=>{
    if(!panel.querySelector('.wb-goal-plan-saved')){this.unmountPlan?.();this.unmountPlan=undefined;panel.remove();}
    promote();
   });
  }
  if(e.shape==='habit'&&adjustment.trim())tasks();
  main.append(footer);
  promote();
  finish.focus();
  host.scrollTop=0;
 }
}
