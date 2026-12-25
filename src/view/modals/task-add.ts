import { Modal, Platform } from 'obsidian';
import { calendarDate, localCalendar } from '../../capture-service';
import type { Target } from '../../settings';
import type HomePlugin from '../../main';
import { readLists, visibleLists } from '../../workbench/lists';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from '../../workbench/parse';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import type { WorkbenchService } from '../../workbench/service';
import type { Priority } from '../../task-view-settings';
import { button, errorText, isNodeTarget, modalGate, node, shortcutHint } from '../dom';
import { attachLinkSuggest, attachTaskFormatKeys, detailFields, linkField } from '../task-parts';
export interface TaskDraft {title:string;note:string;source:string;due?:string;scheduled?:string;priority?:Priority;list?:string;goalPath?:string;focused?:boolean;pinned?:boolean;state?:'pending'|'doing';recurrence?:string;parent?:WorkbenchRecord;hint?:string;modalTitle?:string}
export class AddModal extends Modal {
 private target?:Target;private busy=false;private closed=false;
 private finished=false;private gate?:HTMLElement;private baseline='';private signature=()=>'';
 private submitKeys?:(event:KeyboardEvent)=>void;
 private boundSubmitWin?:Window;
 private readonly linkSuggests:{dispose():void}[]=[];
 constructor(readonly plugin:HomePlugin,readonly list:string,readonly draft?:TaskDraft,readonly created?:(info:{list:string;goalPath?:string;title:string;id:string;undo:()=>Promise<void>})=>void,readonly focused=false,private readonly taskSource:WorkbenchService=plugin.workbench){super(plugin.app);}
 onClose(){if(this.submitKeys)this.boundSubmitWin?.removeEventListener('keydown',this.submitKeys,true);this.boundSubmitWin=undefined;this.submitKeys=undefined;for(const suggest of this.linkSuggests.splice(0))suggest.dispose();this.closed=true;}
 close(){this.requestClose();}
 private dirty(){return this.signature()!==this.baseline;}
 private requestClose(){
  if(this.busy)return;
  if(this.gate){this.gate.remove();this.gate=undefined;this.contentEl.querySelector<HTMLInputElement>('[aria-label="名称"]')?.focus();return;}
  if(this.dirty()){this.showGate();return;}
  this.finish();
 }
 private finish(){if(this.finished)return;this.finished=true;super.close();}
 private showGate(){
  if(this.gate)return;
  this.gate=modalGate(this.contentEl,'放弃未保存的任务？',()=>{this.gate?.remove();this.gate=undefined;this.finish();},()=>{this.gate?.remove();this.gate=undefined;this.contentEl.querySelector<HTMLInputElement>('[aria-label="名称"]')?.focus();});
 }
 onOpen(){
  this.modalEl.classList.add('wb-modal-host');const el=this.contentEl;el.classList.add('wb-modal');this.titleEl.classList.add('wb-modal-title');this.titleEl.textContent=this.draft?(this.draft.modalTitle||'从记录创建任务'):'添加任务';
  const field=(label:string,placeholder:string,multi=false)=>{const group=node('label',el,'wb-field',label);const input=multi?node('textarea',group):node('input',group);input.placeholder=placeholder;input.setAttribute('aria-label',label);if(input.instanceOf(HTMLTextAreaElement))input.rows=4;else input.type='text';return input;};
  const title=field('名称',this.draft?'把这条记录提炼成一句行动':'要做什么？');
  if(this.draft)title.value=this.draft.title;
  this.linkSuggests.push(attachLinkSuggest(this.plugin,title));
  const link=linkField(el,this.plugin,'链接或笔记（可选）','',suggest=>this.linkSuggests.push(suggest));
  attachTaskFormatKeys(this.app,title,link);
  const steps=field('子任务（可选）','每行一个子任务；缩进两个空格＝下一层（最多三层）',true);
  attachTaskFormatKeys(this.app,steps);
  const parent=this.draft?.parent;
  const stepsField=steps.closest<HTMLElement>('.wb-field');
  if(parent&&stepsField)stepsField.hidden=true;
  const details=detailFields(el,this.app,calendarDate(localCalendar(this.plugin.workbench.capture.environment.now())),this.draft?{priority:this.draft.priority??'normal',due:this.draft.due??'',scheduled:this.draft.scheduled??'',note:this.draft.note}:undefined);
  if(this.draft)node('p',el,'wb-hint',this.draft.hint||('来源记录：'+this.draft.source+'。任务写入今天日记，备注保留来源链接，原记录不变。'));
  const destination=node('div',el,'wb-destination');
  const allowGoalPick=!this.taskSource.goal&&!parent;
  const lists=this.taskSource.goal?[]:visibleLists(readLists(this.plugin.settings));if(this.list&&!lists.some(entry=>entry.name===this.list))lists.push({name:this.list,hidden:false});
  const listLabel=node('label',destination,'wb-destination-list');node('span',listLabel,'','清单');
  const listPick=node('select',listLabel);listPick.setAttribute('aria-label','写入清单');
  for(const entry of lists){const option=node('option',listPick,'',entry.name);option.value=entry.name;}
  listPick.value=this.list;
  if(this.taskSource.goal||parent)listLabel.hidden=true;
  const goalMap=new Map<string,LongTermGoal>();
  const goalKey=(path:string)=>'wb-goal::'+path;
  let userPickedDest=false;
  let pendingGoalPath=allowGoalPick?this.draft?.goalPath:undefined;
  const selectedGoal=()=>allowGoalPick?goalMap.get(listPick.value):undefined;
  const activeSource=()=>{
   const goal=selectedGoal();
   if(goal)return this.plugin.goalTasks(goal.path);
   if(pendingGoalPath)return this.plugin.goalTasks(pendingGoalPath);
   return this.taskSource;
  };
  const destinationText=node('p',destination,'wb-hint','正在读取写入位置…');
  const status=node('p',el,'wb-form-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const actions=node('div',el,'wb-modal-actions');shortcutHint(actions);const cancel=button(actions,'取消',()=>this.requestClose(),'wb-quiet');
  let refreshBtn!:HTMLButtonElement;
  let refreshSeq=0;
  const submit=button(actions,this.draft?'创建任务':'添加任务',async()=>{
   if(this.busy||!this.target)return;if(!title.value.trim()){status.textContent='请填写任务名称';title.focus();return;}this.busy=true;submit.disabled=true;cancel.disabled=true;refreshBtn.disabled=true;for(const control of [title,link,steps,details.priority,details.scheduled,details.due,details.note,listPick])control.disabled=true;status.textContent='正在写入…';
   const goal=selectedGoal();
   const goalPath=goal?.path??pendingGoalPath;
   const goalName=goal?.title??(goalPath?goalPath.split('/').pop()?.replace(/\.md$/i,'')??'':'');
   const source=activeSource();
   const list=goalPath?GOAL_TASK_SECTION.heading:listPick.value;let written=false;
   try{
    const added=parent
     ?await source.addSubtask(parent,{title:title.value,reference:link.value,priority:details.priority.value as Priority,due:details.due.value,scheduled:details.scheduled.value,note:details.note.value,focused:this.focused,pinned:this.draft?.pinned,state:this.draft?.state,recurrence:this.draft?.recurrence})
     :await source.add(list,{title:title.value,reference:link.value,steps:steps.value.split(/\r?\n/),priority:details.priority.value as Priority,due:details.due.value,scheduled:details.scheduled.value,note:details.note.value,focused:this.focused,pinned:this.draft?.pinned,state:this.draft?.state,recurrence:this.draft?.recurrence},this.target);
    written=true;this.created?.({list:parent?.list??(goalPath?goalName:list),...(goalPath?{goalPath}:{}),title:title.value.trim(),id:added.id,undo:added.undo});this.plugin.refresh();this.finish();
   }
   catch(error){status.textContent=errorText(error)+'。输入已保留。';}
   finally{this.busy=false;submit.disabled=!this.target||!title.value.trim();cancel.disabled=false;if(!written){refreshBtn.disabled=false;for(const control of [title,link,steps,details.priority,details.scheduled,details.due,details.note,listPick])control.disabled=false;}}
  },'wb-primary');submit.disabled=true;
  title.addEventListener('input',()=>{if(!this.busy)submit.disabled=!this.target||!title.value.trim();});
  const refresh=async()=>{
   const seq=++refreshSeq;
   if(parent){
    if(!this.plugin.data.allowed(parent.path)){
     this.target=undefined;destinationText.textContent='父任务所在笔记目前不可用。';submit.disabled=true;return;
    }
    const parentName=this.taskSource.display(parent)||'未命名任务';
    this.target={kind:'note',path:parent.path};
    destinationText.textContent='写入：'+parent.path+' · 作为「'+parentName+'」的'+(parent.depth===2?'孙任务':'子任务');
    submit.disabled=!title.value.trim();status.textContent='';
    return;
   }
   const source=activeSource();
   const goal=selectedGoal();
   const goalPath=goal?.path??pendingGoalPath;
   const goalName=goal?.title??(goalPath?goalPath.split('/').pop()?.replace(/\.md$/i,'')??'':'');
   try{
    const nextTarget=await source.preview();
    if(this.closed||seq!==refreshSeq)return;
    this.target=nextTarget;
    destinationText.textContent='写入：'+nextTarget.path+(goal?' · 目标「'+goal.title+'」':goalPath?' · 目标「'+goalName+'」':source.goal?'':' · 清单「'+listPick.value+'」');
    submit.disabled=!title.value.trim();status.textContent='';
   }catch{
    if(this.closed||seq!==refreshSeq)return;
    this.target=undefined;
    destinationText.textContent=goal||source.goal?'请检查目标笔记是否仍在指定目录。':'请启用核心日记，并在工作台设置中允许日记目录。';
    submit.disabled=true;
   }
  };
  listPick.addEventListener('change',()=>{
   userPickedDest=true;
   pendingGoalPath=undefined;
   void refresh();
  });
  refreshBtn=button(destination,'刷新写入位置',()=>{if(!this.busy)void refresh();},'wb-text-button');
  this.signature=()=>JSON.stringify([title.value,link.value,steps.value,details.priority.value,details.scheduled.value,details.due.value,details.note.value,listPick.value]);this.baseline=this.signature();
  if(allowGoalPick){
   void this.plugin.goals.list(false).then(all=>{
    if(this.closed)return;
    const activeGoals=all.filter(goal=>goal.status==='active').sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.title.localeCompare(b.title,'zh-CN'));
    if(!activeGoals.length){
     if(pendingGoalPath){pendingGoalPath=undefined;void refresh();}
     return;
    }
    const prevValue=listPick.value;
    const wasClean=!this.dirty();
    goalMap.clear();
    listPick.replaceChildren();
    const listGroup=node('optgroup',listPick);listGroup.label=this.plugin.t('listDestGroup');
    for(const entry of lists){const option=node('option',listGroup,'',entry.name);option.value=entry.name;}
    const goalGroup=node('optgroup',listPick);goalGroup.label=this.plugin.t('goalDestGroup');
    for(const goal of activeGoals){
     const key=goalKey(goal.path);
     goalMap.set(key,goal);
     const option=node('option',goalGroup,'',goal.title);
     option.value=key;
    }
    if(pendingGoalPath&&!userPickedDest){
     const matchKey=goalKey(pendingGoalPath);
     pendingGoalPath=undefined;
     if(goalMap.has(matchKey))listPick.value=matchKey;
     else listPick.value=prevValue;
    }else{
     listPick.value=prevValue;
    }
    if(wasClean)this.baseline=this.signature();
    void refresh();
   }).catch(()=>{
    if(!this.closed&&pendingGoalPath){pendingGoalPath=undefined;void refresh();}
   });
  }
  void refresh();
  el.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.requestClose();return;}
  },true);
  this.submitKeys=(event:KeyboardEvent)=>{
   if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
   const target=event.target;
   if(!isNodeTarget(target)||!el.contains(target))return;
   event.preventDefault();event.stopImmediatePropagation();submit.click();
  };
  this.boundSubmitWin=el.ownerDocument.defaultView??window;
  this.boundSubmitWin.addEventListener('keydown',this.submitKeys,true);
  if(!Platform.isMobile){title.focus();if(this.draft)title.select();}
 }
}
