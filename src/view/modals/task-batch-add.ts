import { Modal, Platform } from 'obsidian';
import { calendarDate, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import type { Target } from '../../settings';
import type { Priority } from '../../task-view-settings';
import { indentOutlineText, parseBatchOutline, type BatchTaskDefaults, type BatchTaskNode } from '../../workbench/batch-outline';
import { readLists, visibleLists } from '../../workbench/lists';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { priorities, shortDate } from '../../workbench/metadata';
import { GOAL_TASK_SECTION, type WorkbenchRecord } from '../../workbench/parse';
import { formatRecurrenceLabel, parseRecurrenceRule } from '../../workbench/recurrence';
import type { BatchTaskNodeInput, WorkbenchService } from '../../workbench/service';
import { button, errorText, icon, isNodeTarget, modalGate, modKey, node } from '../dom';
import { attachLinkSuggest } from '../task-parts';

export interface BatchAddResultInfo {
 list:string;
 goalPath?:string;
 ids:string[];
 total:number;
 undo:()=>Promise<void>;
}

export interface BatchAddOptions {
 list:string;
 parent?:WorkbenchRecord;
 goalPath?:string;
 focused?:boolean;
 source?:WorkbenchService;
 modalTitle?:string;
 created?:(info:BatchAddResultInfo)=>void;
}

function toNodeInput(item:BatchTaskNode):BatchTaskNodeInput {
 return {
  title:item.title,
  priority:item.priority,
  due:item.due,
  scheduled:item.scheduled,
  focused:item.focused,
  pinned:item.pinned,
  state:item.state,
  recurrence:item.recurrence,
  ...(item.children.length?{children:item.children.map(toNodeInput)}:{}),
 };
}

export class BatchAddModal extends Modal {
 private target?:Target;
 private busy=false;
 private closed=false;
 private finished=false;
 private gate?:HTMLElement;
 private baseline='';
 private signature=()=>'';
 private submitKeys?:(event:KeyboardEvent)=>void;
 private boundSubmitWin?:Window;
 private readonly linkSuggests:{dispose():void}[]=[];
 private readonly taskSource:WorkbenchService;

 constructor(readonly plugin:HomePlugin,private readonly options:BatchAddOptions){
  super(plugin.app);
  this.taskSource=options.source??plugin.workbench;
 }

 onClose(){
  if(this.submitKeys)this.boundSubmitWin?.removeEventListener('keydown',this.submitKeys,true);
  this.boundSubmitWin=undefined;
  this.submitKeys=undefined;
  for(const suggest of this.linkSuggests.splice(0))suggest.dispose();
  this.closed=true;
 }

 close(){this.requestClose();}
 private dirty(){return this.signature()!==this.baseline;}

 private requestClose(){
  if(this.busy)return;
  if(this.gate){
   this.gate.remove();
   this.gate=undefined;
   this.contentEl.querySelector<HTMLTextAreaElement>('[data-wb-focus="batch-add-input"]')?.focus();
   return;
  }
  if(this.dirty()){this.showGate();return;}
  this.finish();
 }

 private finish(){if(this.finished)return;this.finished=true;super.close();}

 private showGate(){
  if(this.gate)return;
  this.gate=modalGate(
   this.contentEl,
   '放弃未保存的批量任务？',
   ()=>{this.gate?.remove();this.gate=undefined;this.finish();},
   ()=>{this.gate?.remove();this.gate=undefined;this.contentEl.querySelector<HTMLTextAreaElement>('[data-wb-focus="batch-add-input"]')?.focus();}
  );
 }

 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-batch-add-modal');
  const el=this.contentEl;
  el.classList.add('wb-modal','wb-batch-add');
  this.titleEl.classList.add('wb-modal-title');
  const parent=this.options.parent;
  const baseDepth:(1|2|3)=parent?(parent.depth===2?3:2):1;
  const childTerm=parent?(parent.depth===2?'孙任务':'子任务'):'任务';
  this.titleEl.textContent=this.options.modalTitle||(parent?'批量添加'+childTerm:'批量添加任务');

  const destination=node('div',el,'wb-destination wb-batch-dest');
  const allowGoalPick=!this.taskSource.goal&&!parent;
  const lists=this.taskSource.goal?[]:visibleLists(readLists(this.plugin.settings));
  if(this.options.list&&!this.taskSource.goal&&!lists.some(entry=>entry.name===this.options.list)){
   lists.push({name:this.options.list,hidden:false});
  }
  const listLabel=node('label',destination,'wb-destination-list');
  node('span',listLabel,'','写入位置');
  const listPick=node('select',listLabel);
  listPick.setAttribute('aria-label','写入清单或目标');
  listPick.dataset.wbFocus='batch-add-dest';
  for(const entry of lists){
   const option=node('option',listPick,'',entry.name);
   option.value=entry.name;
  }
  if(this.options.list)listPick.value=this.options.list;
  if(this.taskSource.goal||parent)listLabel.hidden=true;

  const goalMap=new Map<string,LongTermGoal>();
  const goalKey=(path:string)=>'wb-goal::'+path;
  let userPickedDest=false;
  let pendingGoalPath=allowGoalPick?this.options.goalPath:undefined;
  const selectedGoal=()=>allowGoalPick?goalMap.get(listPick.value):undefined;
  const isGoalTarget=()=>!!(selectedGoal()||pendingGoalPath||this.taskSource.goal);
  const activeSource=()=>{
   const goal=selectedGoal();
   if(goal)return this.plugin.goalTasks(goal.path);
   if(pendingGoalPath)return this.plugin.goalTasks(pendingGoalPath);
   return this.taskSource;
  };
  const destinationText=node('p',destination,'wb-hint','正在读取写入位置…');

  const defaultsBox=node('div',el,'wb-batch-defaults');
  const defaultsGrid=node('div',defaultsBox,'wb-batch-defaults-grid');
  const prioLabel=node('label',defaultsGrid,'wb-field','默认优先级');
  const prioritySelect=node('select',prioLabel);
  prioritySelect.setAttribute('aria-label','默认优先级');
  prioritySelect.dataset.wbFocus='batch-add-priority';
  for(const [value,info] of Object.entries(priorities)){
   const option=node('option',prioritySelect,'',value==='normal'?'无优先级':info.label);
   option.value=value;
  }
  prioritySelect.value='normal';

  const stateLabel=node('label',defaultsGrid,'wb-field','初始状态');
  const stateSelect=node('select',stateLabel);
  stateSelect.setAttribute('aria-label','初始状态');
  stateSelect.dataset.wbFocus='batch-add-state';
  for(const [value,label] of [['pending','待开始'],['doing','进行中']] as const){
   const option=node('option',stateSelect,'',label);
   option.value=value;
  }
  stateSelect.value='pending';

  const schedLabel=node('label',defaultsGrid,'wb-field','计划日期');
  const scheduledInput=node('input',schedLabel);
  scheduledInput.type='date';
  scheduledInput.setAttribute('aria-label','默认计划日期');
  scheduledInput.dataset.wbFocus='batch-add-scheduled';

  const dueLabel=node('label',defaultsGrid,'wb-field','截止日期');
  const dueInput=node('input',dueLabel);
  dueInput.type='date';
  dueInput.setAttribute('aria-label','默认截止日期');
  dueInput.dataset.wbFocus='batch-add-due';

  const toggles=node('div',defaultsBox,'wb-batch-toggles');
  const focusLabel=node('label',toggles,'wb-batch-toggle');
  const focusCheck=node('input',focusLabel,'wb-batch-check');
  focusCheck.type='checkbox';
  focusCheck.checked=!!this.options.focused;
  focusCheck.dataset.wbFocus='batch-add-focus';
  const focusText=node('span',focusLabel,'',isGoalTarget()?'默认标记关注':'默认加入今日聚焦');

  const descLabel=node('label',toggles,'wb-batch-toggle');
  const descCheck=node('input',descLabel,'wb-batch-check');
  descCheck.type='checkbox';
  descCheck.checked=false;
  descCheck.dataset.wbFocus='batch-add-descendants';
  node('span',descLabel,'','同时应用到下级子任务');
  if(baseDepth===3)descLabel.hidden=true;

  const inputGroup=node('label',el,'wb-field wb-batch-input-field');
  const inputHead=node('span',inputGroup,'wb-batch-input-head');
  node('span',inputHead,'',parent?'批量'+childTerm+'大纲':'批量任务大纲');
  node('span',inputHead,'wb-batch-input-tip','支持单行覆盖：!高 @明天 @计划今天 @进行中 *'+(baseDepth===1&&!this.taskSource.goal?' #清单':''));
  const textarea=node('textarea',inputGroup,'wb-batch-textarea');
  textarea.rows=8;
  textarea.setAttribute('aria-label','批量任务大纲');
  textarea.dataset.wbFocus='batch-add-input';
  textarea.placeholder=baseDepth===1
   ?'每行一条任务，可用 2 空格或 Tab 缩进创建子任务与孙任务（最多三层）\n例如：\n准备周报 !高 @明天\n  整理数据 @计划今天\n    核对口径\n  发给团队'
   :baseDepth===2
    ?'每行一条子任务，可用 2 空格或 Tab 缩进继续拆孙任务\n例如：\n整理数据 !高 @今天\n  核对口径\n发给团队 @明天'
    :'每行一条孙任务（三层已是上限，不支持继续缩进）\n例如：\n核对口径 !高\n确认截图 @明天';
  this.linkSuggests.push(attachLinkSuggest(this.plugin,textarea));

  textarea.addEventListener('keydown',event=>{
   if(event.isComposing||event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey)return;
   event.preventDefault();
   const start=textarea.selectionStart??0;
   const end=textarea.selectionEnd??start;
   const next=indentOutlineText(textarea.value,start,end,event.shiftKey);
   textarea.value=next.text;
   textarea.setSelectionRange(next.start,next.end);
   textarea.dispatchEvent(new Event('input',{bubbles:true}));
  });

  const previewHost=node('div',el,'wb-batch-preview');
  const previewSummary=node('div',previewHost,'wb-batch-preview-head');
  const previewBody=node('div',previewHost,'wb-batch-preview-body');

  const status=node('p',el,'wb-form-status');
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');

  const actions=node('div',el,'wb-modal-actions');
  node('span',actions,'wb-kbd-hint',modKey()+' + Enter 保存 · Tab 缩进');
  const cancel=button(actions,'取消',()=>this.requestClose(),'wb-quiet');
  let refreshBtn!:HTMLButtonElement;
  let refreshSeq=0;

  const currentDefaults=():BatchTaskDefaults=>({
   priority:prioritySelect.value as Priority,
   scheduled:scheduledInput.value,
   due:dueInput.value,
   state:stateSelect.value==='doing'?'doing':'pending',
   focused:focusCheck.checked,
   applyToDescendants:baseDepth<3&&descCheck.checked,
  });

  const visibleListNames=()=>lists.map(entry=>entry.name);
  const parseCurrent=()=>{
   const now=this.taskSource.capture.environment.now();
   const today=calendarDate(localCalendar(now));
   return {
    today,
    result:parseBatchOutline(textarea.value,{
     baseDepth,
     now,
     today,
     defaults:currentDefaults(),
     defaultList:isGoalTarget()?GOAL_TASK_SECTION.heading:(listPick.value||this.options.list),
     visibleLists:visibleListNames(),
     isGoal:isGoalTarget(),
    }),
   };
  };

  let submit!:HTMLButtonElement;
  const renderPreview=()=>{
   focusText.textContent=isGoalTarget()?'默认标记关注':'默认加入今日聚焦';
   const {today,result}=parseCurrent();
   previewBody.replaceChildren();
   previewHost.classList.toggle('has-errors',result.errors.length>0);
   if(!textarea.value.trim()){
    previewSummary.textContent='输入或粘贴多行任务后，这里会实时预览层级与生效属性。';
    submit.textContent='添加'+childTerm;
    submit.disabled=true;
    return;
   }
   if(result.errors.length){
    previewSummary.textContent=`发现 ${result.errors.length} 处问题，修正后即可写入`;
    const listEl=node('ul',previewBody,'wb-batch-errors');
    for(const err of result.errors){
     const prefix=err.lineNumber>0?`第 ${err.lineNumber} 行：`:'';
     node('li',listEl,'wb-batch-error-item',prefix+err.message);
    }
    submit.textContent='添加'+childTerm;
    submit.disabled=true;
    return;
   }
   const [c1,c2,c3]=result.countsByDepth;
   const parts:string[]=[];
   if(c1)parts.push(c1+' 条根任务');
   if(c2)parts.push(c2+' 条子任务');
   if(c3)parts.push(c3+' 条孙任务');
   previewSummary.textContent=`即将写入 ${result.totalNodes} 条`+(parts.length?`（${parts.join(' · ')}）`:'');
   const treeEl=node('div',previewBody,'wb-batch-tree');
   const defaultListName=listPick.value||this.options.list;
   const paintNode=(item:BatchTaskNode,relDepth:number)=>{
    const rowEl=node('div',treeEl,'wb-batch-preview-row');
    rowEl.setCssProps({'--wb-preview-depth':String(relDepth)});
    const mark=node('span',rowEl,'wb-batch-preview-mark'+(item.state==='doing'?' is-doing':''));
    icon(mark,item.state==='doing'?'play':'circle');
    node('span',rowEl,'wb-batch-preview-title',item.title);
    const meta=node('span',rowEl,'wb-batch-preview-meta');
    if(item.list&&!isGoalTarget()&&item.list!==defaultListName){
     node('span',meta,'wb-batch-chip is-list','#'+item.list);
    }
    if(item.priority!=='normal'){
     const tone=item.priority==='highest'||item.priority==='high'?' is-high':item.priority==='medium'?' is-med':'';
     node('span',meta,'wb-batch-chip'+tone,'!'+priorities[item.priority].label);
    }
    if(item.scheduled)node('span',meta,'wb-batch-chip is-sched','计划 '+shortDate(item.scheduled,today));
    if(item.due)node('span',meta,'wb-batch-chip is-due','截止 '+shortDate(item.due,today));
    if(item.focused)node('span',meta,'wb-batch-chip is-focus',isGoalTarget()?'关注':'聚焦');
    if(item.pinned)node('span',meta,'wb-batch-chip','置顶');
    if(item.recurrence){
     const rule=parseRecurrenceRule(item.recurrence);
     node('span',meta,'wb-batch-chip',rule?formatRecurrenceLabel(rule):item.recurrence);
    }
    for(const child of item.children)paintNode(child,relDepth+1);
   };
   for(const root of result.roots)paintNode(root,0);
   submit.textContent=`添加 ${result.totalNodes} 条${childTerm}`;
   submit.disabled=this.busy||!this.target||result.totalNodes===0||result.errors.length>0;
  };

  submit=button(actions,'添加'+childTerm,async()=>{
   if(this.busy||!this.target)return;
   const {result}=parseCurrent();
   if(!result.totalNodes||result.errors.length){renderPreview();return;}
   this.busy=true;
   const controls:[HTMLElement,...HTMLElement[]]=[submit,cancel,refreshBtn,listPick,prioritySelect,stateSelect,scheduledInput,dueInput,focusCheck,descCheck,textarea];
   for(const control of controls)(control as HTMLButtonElement).disabled=true;
   status.textContent='正在写入…';
   const goal=selectedGoal();
   const goalPath=goal?.path??pendingGoalPath??this.taskSource.goal?.path;
   const goalName=goal?.title??(goalPath?goalPath.split('/').pop()?.replace(/\.md$/i,'')??'':'');
   const source=activeSource();
   const defaultList=goalPath?GOAL_TASK_SECTION.heading:listPick.value;
   let written=false;
   try{
    if(parent){
     const added=await source.addSubtaskTrees(parent,result.roots.map(toNodeInput));
     written=true;
     this.options.created?.({list:parent.list,...(goalPath?{goalPath}:{}),ids:added.ids,total:added.total,undo:added.undo});
    }else{
     const added=await source.addTrees(
      result.roots.map(root=>({list:goalPath?GOAL_TASK_SECTION.heading:(root.list||defaultList),node:toNodeInput(root)})),
      this.target
     );
     written=true;
     this.options.created?.({list:goalPath?goalName:defaultList,...(goalPath?{goalPath}:{}),ids:added.ids,total:added.total,undo:added.undo});
    }
    this.plugin.refresh();
    this.finish();
   }catch(error){
    status.textContent=errorText(error)+'。输入已保留。';
   }finally{
    this.busy=false;
    cancel.disabled=false;
    if(!written){
     for(const control of controls)(control as HTMLButtonElement).disabled=false;
     renderPreview();
    }
   }
  },'wb-primary');
  submit.disabled=true;
  submit.dataset.wbFocus='batch-add-submit';

  const refresh=async()=>{
   const seq=++refreshSeq;
   if(parent){
    if(!this.plugin.data.allowed(parent.path)){
     this.target=undefined;
     destinationText.textContent='父任务所在笔记目前不可用。';
     renderPreview();
     return;
    }
    const parentName=this.taskSource.display(parent)||'未命名任务';
    this.target={kind:'note',path:parent.path};
    destinationText.textContent='写入：'+parent.path+' · 作为「'+parentName+'」的'+childTerm;
    status.textContent='';
    renderPreview();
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
    status.textContent='';
    renderPreview();
   }catch{
    if(this.closed||seq!==refreshSeq)return;
    this.target=undefined;
    destinationText.textContent=goal||source.goal?'请检查目标笔记是否仍在指定目录。':'请启用核心日记，并在工作台设置中允许日记目录。';
    renderPreview();
   }
  };

  refreshBtn=button(destination,'刷新写入位置',()=>{if(!this.busy)void refresh();},'wb-text-button');
  listPick.addEventListener('change',()=>{
   userPickedDest=true;
   pendingGoalPath=undefined;
   void refresh();
  });
  for(const control of [prioritySelect,stateSelect,scheduledInput,dueInput,focusCheck,descCheck,textarea]){
   control.addEventListener('input',renderPreview);
   control.addEventListener('change',renderPreview);
  }

  this.signature=()=>textarea.value.trim();
  this.baseline=this.signature();

  if(allowGoalPick){
   void this.plugin.goals.list(false).then(all=>{
    if(this.closed)return;
    const activeGoals=all.filter(goal=>goal.status==='active').sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.title.localeCompare(b.title,'zh-CN'));
    if(!activeGoals.length){
     if(pendingGoalPath){pendingGoalPath=undefined;void refresh();}
     return;
    }
    const prevValue=listPick.value;
    goalMap.clear();
    listPick.replaceChildren();
    const listGroup=node('optgroup',listPick);
    listGroup.label=this.plugin.t('listDestGroup');
    for(const entry of lists){
     const option=node('option',listGroup,'',entry.name);
     option.value=entry.name;
    }
    const goalGroup=node('optgroup',listPick);
    goalGroup.label=this.plugin.t('goalDestGroup');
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
    void refresh();
   }).catch(()=>{
    if(!this.closed&&pendingGoalPath){pendingGoalPath=undefined;void refresh();}
   });
  }

  renderPreview();
  void refresh();

  el.addEventListener('keydown',event=>{
   if(event.isComposing)return;
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.requestClose();}
  },true);

  this.submitKeys=(event:KeyboardEvent)=>{
   if(event.key!=='Enter'||!(event.ctrlKey||event.metaKey)||event.isComposing)return;
   const target=event.target;
   if(!isNodeTarget(target)||!el.contains(target))return;
   event.preventDefault();
   event.stopImmediatePropagation();
   submit.click();
  };
  this.boundSubmitWin=el.ownerDocument.defaultView??window;
  this.boundSubmitWin.addEventListener('keydown',this.submitKeys,true);
  if(!Platform.isMobile)textarea.focus();
 }
}
