import { Modal } from 'obsidian';
import { calendarDay } from '../../calendar';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import type { RecordSnapshot } from '../../record-service';
import { collectGoalReviewEvidence, goalReviewHeading, insertGoalReview, planPeriodBounds, renderGoalReviewMarkdown, reviewContext, reviewSummary, type GoalEvidence, type ReviewDraft } from '../../workbench/goal-reviews';
import { ReviewNoteExists, type LongTermGoal } from '../../workbench/long-term-goals';
import { GOAL_TASK_SECTION, scanWorkbench } from '../../workbench/parse';
import { walk } from '../../workbench/tree';
import { button, errorText, node } from '../dom';
import { goalSelect, planEditor } from './goal-plan';

export class GoalReviewModal extends Modal {
 constructor(private readonly plugin:HomePlugin,private readonly goal:LongTermGoal){super(plugin.app);}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-goal-review-host');
  this.contentEl.classList.add('wb-modal','wb-goal-wizard');
  this.titleEl.textContent=this.goal.title+' · '+this.plugin.t('reviewWrite');
  void this.load().catch(error=>{this.contentEl.textContent=errorText(error);});
 }
 private async load(){
  const {plugin,goal}=this;
  const [records]=await Promise.all([plugin.records.snapshot().catch(()=>({items:[],failures:1})),plugin.data.ensureLinkCandidates()]);
  const tasks=scanWorkbench(goal.version,goal.path,GOAL_TASK_SECTION).items.flatMap(row=>[...walk(row)]).filter(task=>task.depth<=3);
  const now=plugin.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const t=plugin.t.bind(plugin);
  const host=this.contentEl;
  const ranges=node('div',host,'wb-goal-grid');
  const range=goalSelect(ranges,t('reviewRange'),[['week',t('goalWeek')],['last',t('reviewLast')],['month',t('goalMonth')],['custom',t('reviewCustom')]]);
  const date=(label:string)=>{
   const input=node('input',node('label',ranges,'wb-field',label));
   input.type='date';
   return input;
  };
  const from=date(t('reviewFrom')),to=date(t('reviewTo'));
  const body=node('div',host);
  const draft:ReviewDraft={useful:'',blocker:'',nextAdjustment:'',tasks:[],links:[]};
  const update=()=>{
   const custom=range.value==='custom';
   from.disabled=to.disabled=!custom;
   if(!custom){
    const period=planPeriodBounds(range.value==='month'?'monthly':'weekly',range.value==='last'?calendarDate(calendarShiftParts(now,-7)):today);
    from.value=period.from;to.value=period.to;
   }
   body.oninput=null;
   body.replaceChildren();
   if(!calendarDay(from.value)||!calendarDay(to.value)||to.value<from.value){
    node('p',body,'wb-warning',t('reviewInvalid'));return;
   }
   const evidence=collectGoalReviewEvidence({goal,from:from.value,to:to.value,tasks,records:records.items,data:plugin.data,today});
   this.draw(body,evidence,records,draft);
  };
  ranges.addEventListener('change',update);
  update();
 }
 private openLine(path:string,line:number){
  this.close();
  return this.plugin.openTarget({kind:'note',path,line});
 }
 private draw(host:HTMLElement,evidence:GoalEvidence,records:RecordSnapshot,draft:ReviewDraft){
  const {plugin,goal}=this;
  const {from,to}=evidence;
  const t=plugin.t.bind(plugin);
  const {previous,existing}=reviewContext(goal.reviews,from,to);
  if(previous?.nextAdjustment){
   const card=node('div',host,'wb-goal-decision');
   node('strong',card,'',t('reviewPrevious')+' · '+previous.heading);
   node('p',card,'',previous.nextAdjustment);
   button(card,t('reviewOpenPrevious'),()=>this.openLine(goal.path,previous.line),'wb-text-button');
  }
  if(existing){
   const card=node('div',host,'wb-goal-duplicate');
   node('strong',card,'',t('reviewExists'));
   button(card,t('reviewOpenExisting'),()=>this.openLine(goal.path,existing.line),'wb-primary');
   button(card,t('reviewAnother'),()=>{card.remove();this.compose(host,evidence,records,draft);},'wb-text-button');
  }else this.compose(host,evidence,records,draft);
 }
 private compose(host:HTMLElement,evidence:GoalEvidence,records:RecordSnapshot,draft:ReviewDraft){
  const {plugin,goal}=this;
  const {from,to,completedTasks,progress,undatedCompletedTasks,relatedNotes}=evidence;
  const t=plugin.t.bind(plugin);
  const locale=plugin.resolvedLocale();
  node('p',host,'wb-goal-facts',reviewSummary(evidence,locale)||t('reviewNoActivity'));
  if(records.failures)node('p',host,'wb-hint',t('goalUnavailable'));
  const choices=node('div',host,'wb-goal-evidence');
  const options:{box:HTMLInputElement;value:string;kind:'tasks'|'links'}[]=[];
  const choice=(kind:'tasks'|'links',label:string,value:string,text:string)=>{
   const item=node('div',choices,'wb-goal-choice');
   const wrap=node('label',item);
   const box=node('input',wrap);box.type='checkbox';box.checked=true;
   options.push({box,value,kind});
   node('span',wrap,'',label);
   const details=node('details',item);
   node('summary',details,'',t('reviewSource'));
   node('div',details,'',text);
  };
  for(const task of completedTasks)choice('tasks',task.title,task.title,task.title+' ✅ '+task.completed+' · '+goal.path);
  for(const {record,link,text,alias} of progress)choice('links',(record.starred?'★ ':'')+record.date+' · '+alias,link,text);
  if(undatedCompletedTasks.length){
   const details=node('details',host,'wb-hint');
   node('summary',details,'',t('reviewUndated').replace('{n}',String(undatedCompletedTasks.length)));
   for(const task of undatedCompletedTasks)node('p',details,'',task.title);
  }
  if(relatedNotes.length)node('p',host,'wb-hint',t('goalRelated')+' · '+relatedNotes.map(note=>note.title).join(' · '));
  for(const [key,label] of [['useful','reviewUseful'],['blocker','reviewBlocker'],['nextAdjustment','reviewAdjustment']] as const){
   const field=node('input',node('label',host,'wb-field',t(label)));
   field.value=draft[key];field.name=key;
   field.addEventListener('input',()=>{draft[key]=field.value;});
  }
  const details=node('details',host,'wb-goal-preview');
  node('summary',details,'',t('reviewPreview'));
  const preview=node('pre',details);
  const destination=goalSelect(host,t('reviewDestination'),[['append',t('reviewAppend')],['separate',t('reviewSeparate')]]);
  const path=node('div',host,'wb-hint');
  const status=node('div',host,'wb-form-status');status.setAttribute('role','alert');
  const actions=node('div',host,'wb-modal-actions');
  const separatePath=plugin.goals.reviewPath(goal,from,to);
  const heading=goalReviewHeading(goal.version);
  const update=()=>{
   draft.links=[];draft.tasks=[];
   for(const option of options)if(option.box.checked)draft[option.kind].push(option.value);
   const markdown=renderGoalReviewMarkdown(evidence,draft,locale);
   const separate=destination.value==='separate';
   path.textContent=separate?separatePath:goal.path+' → ## '+heading;
   preview.textContent=(separate?'[['+goal.title+']]\n\n':'')+markdown;
   return {markdown,separate};
  };
  host.oninput=update;
  destination.addEventListener('change',update);
  update();
  button(actions,t('goalCancel'),()=>this.close());
  button(actions,t('goalSave'),async()=>{
   if(this.contentEl.inert)return;
   const {markdown,separate}=update();
   if(![draft.useful,draft.blocker,draft.nextAdjustment,...draft.links,...draft.tasks].some(value=>value.trim())){
    status.textContent=t('reviewEmpty');return;
   }
   this.contentEl.inert=true;
   let savedPath=goal.path,line=0,version=goal.version;
   try{
    if(separate)savedPath=await plugin.goals.createGoalReview(goal,from,to,markdown);
    else{
     version=insertGoalReview(goal.version,goal.path,markdown).text;
     line=await plugin.goals.appendGoalReview(goal,markdown);
    }
   }catch(error){
    status.textContent=error instanceof ReviewNoteExists?t('reviewTaken'):t('reviewConflict')+' '+errorText(error);
    return;
   }finally{this.contentEl.inert=false;}
   this.success(savedPath,line,version);
   plugin.refresh(goal.path);
  },'wb-primary').dataset.wbFocus='goal-review-save';
 }
 private success(path:string,line:number,version:string){
  const {plugin,goal,contentEl:host}=this;
  const t=plugin.t.bind(plugin);
  host.replaceChildren();host.scrollTop=0;
  const receipt=node('div',host,'wb-goal-decision');
  node('strong',receipt,'',t('reviewSaved'));
  node('p',receipt,'',path);
  button(receipt,t('reviewOpen'),()=>this.openLine(path,line),'wb-text-button');
  const panel=node('section',host);
  node('h4',panel,'',t('planAdjust'));
  planEditor(plugin,panel,{...goal,version},true,()=>this.close());
 }
}
