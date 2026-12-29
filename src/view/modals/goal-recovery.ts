import { Modal } from 'obsidian';
import type HomePlugin from '../../main';
import type { GoalFolderMatch } from '../../workbench/long-term-goals';
import { button, errorText, node } from '../dom';

export class GoalRecoveryModal extends Modal {
 private readonly controller=new AbortController();
 constructor(private readonly plugin:HomePlugin,private readonly recovered:(archived:boolean)=>void,private readonly chooseFolder:()=>void){
  super(plugin.app);
 }
 onOpen(){
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.textContent='找回已有目标';
  this.contentEl.classList.add('wb-modal','wb-goal-recovery');
  void this.search();
 }
 onClose(){this.controller.abort();}
 private async search(){
  const root=this.contentEl;
  root.empty();
  const status=node('p',root,'','正在查找目标笔记…');
  status.setAttribute('role','status');
  const options=node('div',root,'wb-recovery-folders');
  const actions=node('div',root,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close());
  const {signal}=this.controller;
  let groups:GoalFolderMatch[]|undefined;
  try{groups=await this.plugin.goals.discoverFolders(signal);}
  catch{status.textContent='无法读取笔记目录，请稍后重试。';}
  if(signal.aborted)return;
  if(!groups?.length){
   if(groups)status.textContent='未找到目标笔记。请确认文件已同步、索引已完成，且目标目录未被排除。';
   button(actions,'手动选择目录',()=>{this.close();this.chooseFolder();});
   button(actions,'重新查找',()=>this.search(),'wb-primary');
   return;
  }
  status.textContent='找到 '+groups.length+' 个目录。确认后仅切换本机目录，原笔记不变。数量包含子目录。';
  options.setAttribute('role','radiogroup');options.setAttribute('aria-label','目标目录');
  const error=node('p',root,'wb-form-status');error.setAttribute('role','alert');
  actions.before(error);
  const retry=button(actions,'重新查找',()=>this.search());
  let selected:GoalFolderMatch|undefined;
  const confirm=button(actions,'使用所选目录',async()=>{
   if(!selected||confirm.disabled)return;
   const group=selected;
   confirm.disabled=cancel.disabled=retry.disabled=true;
   const inputs=options.querySelectorAll('input');
   inputs.forEach(input=>input.disabled=true);
   try{
    await this.plugin.setGoalFolder(group.folder,'local');
    this.close();
    this.recovered(group.archived===group.titles.length);
   }catch(e){
    error.textContent=errorText(e);
    confirm.disabled=cancel.disabled=retry.disabled=false;
    inputs.forEach(input=>input.disabled=false);
   }
  },'wb-primary');
  confirm.disabled=true;
  for(const group of groups){
   const label=node('label',options,'wb-recovery-folder');
   const radio=node('input',label);radio.type='radio';radio.name='wb-goal-folder';radio.value=group.folder;
   const info=node('span',label);
   node('span',info,'wb-label wb-recovery-name',group.folder+(group.folder===this.plugin.goals.folder?'（当前）':''));
   const count=group.titles.length;
   const summary=count+' 个目标'+(group.archived?'，含 '+group.archived+' 个归档':'');
   node('span',info,'wb-hint',summary+' · '+group.titles.slice(0,3).join('、')+(count>3?'…':''));
   const select=()=>{selected=group;confirm.disabled=false;error.textContent='';};
   radio.addEventListener('change',select);
   if(groups.length===1){radio.checked=true;select();}
  }
 }
}
