import { ItemView, Modal, Notice, type WorkspaceLeaf } from 'obsidian';
import type HomePlugin from '../main';
import type { GoalStatus, LongTermGoal } from '../workbench/long-term-goals';
import type { WorkbenchRecord } from '../workbench/parse';
import { walk } from '../workbench/tree';
import { button, errorText, node } from './dom';

export const LONG_TERM_GOALS_VIEW='obsidian-home-long-term-goals';
const statusLabel:Record<LongTermGoal['status'],string>={active:'进行中',completed:'已完成',abandoned:'已废弃',invalid:'状态无效'};

interface GoalInput {
 title:string;
 label:string;
 multiline?:boolean;
 save:(value:string)=>Promise<void>;
}
class GoalInputModal extends Modal {
 constructor(plugin:HomePlugin,private readonly options:GoalInput){super(plugin.app);}
 onOpen(){
  const {title,label,multiline,save}=this.options;
  this.titleEl.textContent=title;
  this.contentEl.classList.add('wb-modal','wb-goal-modal');
  const form=node('form',this.contentEl);
  const field=node('label',form,'wb-goal-field',label);
  const input=node(multiline?'textarea':'input',field);
  input.required=true;
  input.maxLength=multiline?10000:1000;
  const status=node('p',form,'wb-form-status');
  status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close());
  const submit=node('button',actions,'wb-primary','保存');
  submit.type='submit';
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(submit.disabled)return;
   submit.disabled=cancel.disabled=input.readOnly=true;
   status.textContent='';
   void save(input.value).then(()=>this.close()).catch(error=>{
    status.textContent=errorText(error);
    submit.disabled=cancel.disabled=input.readOnly=false;
    input.focus();
   });
  });
  input.focus();
 }
}

export class LongTermGoalsView extends ItemView {
 private selected?:string;
 private archived=false;
 private revision=0;
 private refreshTimer?:number;
 private opened=false;
 constructor(leaf:WorkspaceLeaf,private readonly plugin:HomePlugin){super(leaf);}
 getViewType(){return LONG_TERM_GOALS_VIEW;}
 getDisplayText(){return '长期目标';}
 getIcon(){return 'target';}
 async onOpen(){
  this.opened=true;
  this.contentEl.classList.add('obsidian-home','home-workbench','wb-goals');
  const update=(path:string)=>{
   const folder=this.plugin.goals.folder;
   if(!folder||!(path===folder||path.startsWith(folder+'/')||folder.startsWith(path+'/')))return;
   window.clearTimeout(this.refreshTimer);
   this.refreshTimer=window.setTimeout(()=>void this.refresh(),120);
  };
  const vault=this.app.vault;
  this.registerEvent(vault.on('create',file=>update(file.path)));
  this.registerEvent(vault.on('modify',file=>update(file.path)));
  this.registerEvent(vault.on('delete',file=>update(file.path)));
  this.registerEvent(vault.on('rename',(file,oldPath)=>{
   if(this.selected&&(this.selected===oldPath||this.selected.startsWith(oldPath+'/')))this.selected=file.path+this.selected.slice(oldPath.length);
   update(oldPath);update(file.path);
  }));
  await this.refresh();
 }
 async onClose(){
  this.opened=false;
  window.clearTimeout(this.refreshTimer);
  this.contentEl.replaceChildren();
 }
 async refresh(){
  if(!this.opened)return;
  window.clearTimeout(this.refreshTimer);
  const revision=++this.revision;
  try{
   const goals=await this.plugin.goals.list();
   if(this.opened&&this.revision===revision)this.renderGoals(goals);
  }catch(error){
   if(!this.opened||this.revision!==revision)return;
   this.contentEl.replaceChildren();
   const root=node('div',this.contentEl,'wb-goals-page');
   node('p',root,'wb-warning',errorText(error));
   button(root,'重试',()=>this.refresh());
  }
 }
 private input(options:GoalInput){new GoalInputModal(this.plugin,options).open();}
 private create(){
  this.input({title:'新建长期目标',label:'目标名称',save:async name=>{
   this.selected=await this.plugin.goals.create(name);
   this.archived=false;
   await this.refresh();
  }});
 }
 private async status(goal:LongTermGoal,status:GoalStatus){
  await this.plugin.goals.setStatus(goal,status);
  this.archived=status!=='active';
  await this.refresh();
 }
 private renderGoals(goals:LongTermGoal[]){
  this.contentEl.replaceChildren();
  const page=node('div',this.contentEl,'wb-goals-page');
  const head=node('header',page,'wb-goals-header');
  node('h2',head,'','长期目标');
  const folder=this.plugin.goals.folder;
  if(!folder||!this.plugin.data.allowed(folder)){
   node('p',page,'wb-hint','请在工作台设置中指定长期目标目录。');
   button(page,'打开设置',()=>this.plugin.openSettings(),'wb-primary');
   return;
  }
  button(head,'新建目标',()=>this.create(),'wb-primary').dataset.wbGoalAction='create';
  const goal=goals.find(item=>item.path===this.selected);
  if(goal){this.renderGoal(page,goal);return;}
  this.selected=undefined;
  const filters=node('nav',page,'wb-goals-actions');
  filters.setAttribute('aria-label','目标状态');
  for(const [archived,label] of [[false,'进行中'],[true,'归档']] as const){
   const tab=button(filters,label,()=>{this.archived=archived;this.renderGoals(goals);},'wb-pill-trigger');
   tab.setAttribute('aria-pressed',String(this.archived===archived));
   tab.dataset.wbGoalAction=archived?'archived':'active';
  }
  const rows=goals.filter(item=>this.archived?(item.status==='completed'||item.status==='abandoned'):(item.status==='active'||item.status==='invalid'));
  rows.sort((a,b)=>this.archived?(b.closedOn??'').localeCompare(a.closedOn??'')||a.title.localeCompare(b.title):a.title.localeCompare(b.title));
  if(!rows.length){
   node('p',page,'wb-hint',this.archived?'暂无归档目标。':'暂无进行中的目标。');
   return;
  }
  const list=node('ul',page,'wb-goals-list');
  for(const item of rows){
   const row=node('li',list,'wb-goals-list-row');
   const open=button(row,item.title,()=>{this.selected=item.path;this.renderGoals(goals);},'wb-goals-name');
   open.dataset.wbGoalPath=item.path;
   const pending=item.tasks.flatMap(task=>[...walk(task)]).filter(task=>task.depth<=3&&['pending','doing','paused'].includes(task.state)).length;
   const meta=item.status==='active'?pending+' 项待办':statusLabel[item.status]+(item.closedOn?' · '+item.closedOn:'');
   node('span',row,'wb-hint',meta);
  }
 }
 private renderGoal(page:HTMLElement,goal:LongTermGoal){
  button(page,'返回目标列表',()=>{this.selected=undefined;return this.refresh();},'wb-text-button').dataset.wbGoalAction='back';
  const info=node('section',page,'wb-goals-card');
  const heading=node('div',info,'wb-goals-header');
  node('h3',heading,'',goal.title);
  const label=node('span',heading,'wb-goals-status',statusLabel[goal.status]);
  label.dataset.wbGoalStatus=goal.status;
  const dates=[goal.created&&'创建于 '+goal.created,goal.closedOn&&'关闭于 '+goal.closedOn].filter(Boolean);
  if(dates.length)node('p',info,'wb-hint',dates.join(' · '));
  const controls=node('div',info,'wb-goals-actions');
  button(controls,'打开笔记',()=>this.plugin.openTarget({kind:'note',path:goal.path})).dataset.wbGoalAction='note';
  if(goal.status==='active'){
   button(controls,'完成目标',()=>this.status(goal,'completed')).dataset.wbGoalAction='complete';
   button(controls,'废弃目标',()=>this.status(goal,'abandoned')).dataset.wbGoalAction='abandon';
  }else if(goal.status!=='invalid'){
   button(controls,'重新开启',()=>this.status(goal,'active')).dataset.wbGoalAction='reopen';
  }else{
   node('p',info,'wb-warning','请在原笔记中将 status 设为 active、completed 或 abandoned。');
  }
  const tasks=node('section',page,'wb-goals-card');
  const tasksHead=node('div',tasks,'wb-goals-header');
  node('h4',tasksHead,'','任务');
  if(goal.status==='active')button(tasksHead,'添加任务',()=>this.addTask(goal),'wb-primary').dataset.wbGoalAction='add-task';
  if(!goal.tasks.length)node('p',tasks,'wb-hint','暂无任务。');
  else this.renderTasks(tasks,goal,goal.tasks);
  const progress=node('section',page,'wb-goals-card');
  const progressHead=node('div',progress,'wb-goals-header');
  node('h4',progressHead,'','进展');
  if(goal.status==='active')button(progressHead,'记录进展',()=>{
   this.input({title:'记录进展',label:'进展内容',multiline:true,save:async value=>{
    await this.plugin.goals.addProgress(goal.path,value);await this.refresh();
   }});
  }).dataset.wbGoalAction='add-progress';
  node('p',progress,goal.progress?'wb-goals-progress':'wb-hint',goal.progress||'暂无进展记录。');
 }
 private addTask(goal:LongTermGoal,parent?:WorkbenchRecord){
  this.input({title:parent?'添加子任务':'添加任务',label:'任务内容',save:async value=>{
   await this.plugin.goals.addTask(goal.path,value,parent);await this.refresh();
  }});
 }
 private renderTasks(container:HTMLElement,goal:LongTermGoal,tasks:WorkbenchRecord[]){
  const list=node('ul',container,'wb-goals-task-list');
  for(const task of tasks){
   const item=node('li',list);
   const row=node('div',item,'wb-goals-task');
   row.dataset.wbGoalTask=task.id;
   const toggle=node('input',row);
   toggle.type='checkbox';
   toggle.checked=task.state==='done';
   toggle.indeterminate=task.state==='doing'||task.state==='paused'||task.state==='abandoned';
   toggle.setAttribute('aria-label',(toggle.checked?'重新打开任务：':'完成任务：')+task.title);
   toggle.disabled=goal.status!=='active'||!!task.problem;
   toggle.addEventListener('change',()=>{
    toggle.disabled=true;
    void this.plugin.goals.toggleTask(task).catch(error=>new Notice(errorText(error))).finally(()=>this.refresh());
   });
   button(row,task.title,()=>this.plugin.openTarget({kind:'note',path:goal.path,line:task.line}),'wb-goals-name');
   if(task.due)node('span',row,'wb-hint',task.due);
   if(goal.status==='active'&&task.depth<3&&!task.problem)button(row,'添加子任务',()=>this.addTask(goal,task),'wb-text-button').dataset.wbGoalAction='add-child';
   if(task.problem)node('p',item,'wb-hint',task.problem);
   if(task.children.length&&task.depth<=3)this.renderTasks(item,goal,task.children);
  }
 }
}
