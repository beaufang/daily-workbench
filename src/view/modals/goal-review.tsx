import { Notice } from 'obsidian';
import { calendarDay } from '../../calendar';
import { calendarDate, calendarShiftParts, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { SourceError } from '../../source';
import { collectGoalReviewEvidence, goalReviewIndex, insertGoalReview, parseGoalReviews, planPeriodBounds, reviewContext, type GoalEvidence } from '../../workbench/goal-reviews';
import { ReviewNoteExists, type LongTermGoal } from '../../workbench/long-term-goals';
import { GOAL_TASK_SECTION, scanWorkbench } from '../../workbench/parse';
import { walk } from '../../workbench/tree';
import { errorText, runAction } from '../dom';
import { AdjustPlan, ReviewTasks, StalledTasks } from '../goal-review-actions';
import { ReviewEditor, type ReviewSubmission } from '../goal-review-editor';
import { segments } from '../goal-review-evidence';
import { Icon, WorkbenchModal } from '../modal';

type Range='week'|'last'|'month'|'custom';

export class GoalReviewModal extends WorkbenchModal {
 private revision=0;
 private conflict=false;
 constructor(private readonly plugin:HomePlugin,private goal:LongTermGoal,private readonly options:{initialRange?:'week'|'last';onReturn?:()=>void}={}){super(plugin.app);}

 protected dispose(){
  this.revision++;
  this.contentEl.removeEventListener('keydown',this.keys);
 }
 private readonly keys=(event:KeyboardEvent)=>{
  if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing||event.repeat)return;
  const save=this.contentEl.querySelector<HTMLButtonElement>('[data-wb-focus="goal-review-save"]');
  if(!save)return;
  event.preventDefault();event.stopPropagation();save.click();
 };
 onOpen(){
  this.modalEl.classList.add('wb-goal-review-host');
  this.contentEl.classList.add('wb-goal-wizard');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.addEventListener('keydown',this.keys);
  this.present(this.goal.title+' · '+this.plugin.t('reviewWrite'),()=>null);
  runAction(()=>this.load());
 }
 private back(){
  const back=this.options.onReturn;
  return back&&<button type="button" class="wb-text-button wb-goal-review-return" onClick={()=>{this.close();back();}}>{this.plugin.t('reviewReturn')}</button>;
 }

 private async load(reload=false){
  const {plugin}=this;
  const revision=++this.revision;
  if(reload){
   const path=this.goal.path;
   plugin.data.invalidateContent(path);
   const refreshed=(await plugin.goals.list()).find(item=>item.path===path);
   if(revision!==this.revision)return;
   if(refreshed)this.goal=refreshed;
  }
  const goal=this.goal;
  const [records]=await Promise.all([plugin.records.snapshot().catch(()=>({items:[],failures:1})),plugin.data.ensureLinkCandidates().catch(()=>undefined)]);
  if(revision!==this.revision||!this.contentEl.isConnected)return;
  const tasks=scanWorkbench(goal.version,goal.path,GOAL_TASK_SECTION).items.flatMap(row=>[...walk(row)]).filter(task=>task.depth<=3);
  const now=plugin.capture.environment.now();
  const today=calendarDate(localCalendar(now));
  const t=plugin.t.bind(plugin);
  const ranges=[['week',t('goalWeek')],['last',t('reviewLast')],['month',t('goalMonth')],['custom',t('reviewCustom')]] as const;
  let range:Range=this.options.initialRange??'week';
  let from='',to='',sequence=0;
  let evidence:GoalEvidence|undefined;
  let another=false;
  const choose=(value:Range)=>{
   range=value;
   if(range!=='custom'){
    const period=planPeriodBounds(range==='month'?'monthly':'weekly',range==='last'?calendarDate(calendarShiftParts(now,-7)):today);
    from=period.from;to=period.to;
   }
   sequence++;
   this.error='';this.conflict=false;another=false;
   evidence=calendarDay(from)&&calendarDay(to)&&to>=from?collectGoalReviewEvidence({goal,from,to,tasks,records:records.items,data:plugin.data,today}):undefined;
  };
  const body=(e:GoalEvidence)=>{
   const {existing}=reviewContext(goal.reviews,e.from,e.to);
   if(existing&&!another)return <div class="wb-goal-duplicate">
    <span class="wb-label">{t('reviewExists')}</span>
    <button type="button" class="wb-primary" onClick={()=>runAction(()=>{
     const target=plugin.goals.reviewTarget(existing);return this.openAndClose(target.path,target.line);
    })}>{t('reviewOpenExisting')}</button>
    <button type="button" class="wb-text-button" onClick={()=>{another=true;this.update();}}>{t('reviewAnother')}</button>
   </div>;
   const taken=!!existing&&(existing.path!==goal.path||!!this.app.vault.getAbstractFileByPath(plugin.goals.reviewPath(goal,e.from,e.to)));
   return <ReviewEditor key={revision+'-'+sequence} plugin={plugin} goal={goal} evidence={e} failures={records.failures}
    separateTaken={taken} open={(path,line)=>this.openLine(path,line)} cancel={()=>this.close()} save={submission=>this.save(e,submission)}
    reload={()=>this.load(true)} error={this.error} conflict={this.conflict} clearError={()=>{this.error='';this.conflict=false;this.update();}}/>;
  };
  choose(range);
  this.present(goal.title+' · '+t('reviewWrite'),()=><>
   <div class="wb-goal-review-period">
    <div class="wb-goal-review-segments" aria-label={t('reviewRange')}>{segments(ranges,range,value=>{choose(value);this.update();})}</div>
    <div class="wb-goal-review-dates" hidden={range!=='custom'}>
     <input type="date" aria-label={t('reviewFrom')} value={from} onChange={event=>{from=event.currentTarget.value;choose('custom');this.update();}}/>
     <input type="date" aria-label={t('reviewTo')} value={to} onChange={event=>{to=event.currentTarget.value;choose('custom');this.update();}}/>
    </div>
    <span class="wb-goal-review-stamp" hidden={range==='custom'}>{from+' — '+to}</span>
    {this.back()}
   </div>
   <div class="wb-goal-review-body">{evidence?body(evidence):<p class="wb-warning">{t('reviewInvalid')}</p>}</div>
  </>);
 }

 private async save(e:GoalEvidence,{text,separate,adjustment,clear}:ReviewSubmission){
  if(this.busy)return;
  const {plugin,goal}=this;
  this.busy=this.contentEl.inert=true;
  let path=goal.path,line=0,version:string;
  try{
   if(separate){
    const separatePath=plugin.goals.reviewPath(goal,e.from,e.to);
    version=insertGoalReview(goal.version,goal.path,goalReviewIndex(text,separatePath)).text;
    path=await plugin.goals.createGoalReview(goal,e.from,e.to,text);
   }else{
    version=insertGoalReview(goal.version,goal.path,text).text;
    line=await plugin.goals.appendGoalReview(goal,text);
   }
  }catch(error){
   this.conflict=!(error instanceof ReviewNoteExists);
   this.error=this.conflict?plugin.t('reviewConflict')+' '+errorText(error)+' ':plugin.t('reviewTaken');
   this.update();
   return;
  }finally{this.busy=this.contentEl.inert=false;}
  clear();
  if(this.contentEl.isConnected)this.success(path,line,version,e,adjustment);
  plugin.refresh(goal.path);
 }

 private success(path:string,line:number,version:string,e:GoalEvidence,adjustment:string){
  const {plugin,goal,contentEl:host}=this;
  const t=plugin.t.bind(plugin);
  const saved={...goal,version};
  this.modalEl.classList.add('is-saved');
  host.classList.add('is-saved');
  const promote=()=>{
   const finish=host.querySelector<HTMLButtonElement>('footer button');
   if(finish&&!host.querySelector('.wb-primary:not(:disabled)'))finish.classList.add('wb-primary');
  };
  const changed=async()=>{saved.version=await plugin.goals.afterReviewTaskChange(saved);promote();};
  const open=async()=>{
   if(path===goal.path){
    const current=parseGoalReviews(await plugin.data.read(path),path);
    line=reviewContext(current,e.from,e.to).existing?.line??line;
   }
   return this.openAndClose(path,line);
  };
  this.present(goal.title,()=><div class="wb-goal-followup">
   <div class="wb-goal-receipt">
    <span class="wb-label"><Icon name="circle-check"/><span>{t('reviewSaved')}</span></span>
    <div class="wb-hint">{path}</div>
    <div class="wb-goal-task-actions">
     <button type="button" class="wb-text-button" onClick={()=>runAction(open)}>{t('reviewOpen')}</button>
     {this.back()}
    </div>
   </div>
   {e.shape!=='habit'&&<ReviewTasks plugin={plugin} goal={saved} adjustment={adjustment} compact={false} changed={changed}/>}
   {e.shape==='project'&&<StalledTasks plugin={plugin} goal={saved} evidence={e} changed={changed}/>}
   {(goal.checkinEnabled||goal.plan)&&<AdjustPlan plugin={plugin} goal={saved} promote={promote}/>}
   {e.shape==='habit'&&!!adjustment.trim()&&<ReviewTasks plugin={plugin} goal={saved} adjustment={adjustment} compact changed={changed}/>}
   <footer class="wb-goal-task-actions"><button type="button" onClick={()=>this.close()}>{t('reviewFinish')}</button></footer>
  </div>);
  promote();host.querySelector<HTMLButtonElement>('footer button')?.focus();host.scrollTop=0;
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
}
