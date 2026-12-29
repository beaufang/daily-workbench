import type HomePlugin from '../../main';
import type { GoalFolderMatch } from '../../workbench/long-term-goals';
import { WorkbenchModal } from '../modal';

export class GoalRecoveryModal extends WorkbenchModal {
 private controller?:AbortController;
 private groups?:GoalFolderMatch[];
 private selected?:GoalFolderMatch;
 private failed=false;
 constructor(private readonly plugin:HomePlugin,private readonly recovered:(archived:boolean)=>void,private readonly chooseFolder:()=>void){
  super(plugin.app);
 }
 onOpen(){
  this.contentEl.classList.add('wb-goal-recovery');
  this.present('找回已有目标',()=>this.folders());
  void this.search();
 }
 protected dispose(){this.controller?.abort();}
 private async search(){
  this.controller?.abort();
  const {signal}=this.controller=new AbortController();
  this.groups=this.selected=undefined;
  this.error='';
  this.failed=false;
  this.update();
  try{
   const groups=await this.plugin.goals.discoverFolders(signal);
   if(signal.aborted)return;
   this.groups=groups;
   if(groups.length===1)this.selected=groups[0];
  }catch{if(signal.aborted)return;this.failed=true;}
  this.update();
 }
 private folders(){
  const {groups,selected,busy}=this;
  const found=!!groups?.length;
  const status=this.failed?'无法读取笔记目录，请稍后重试。':!groups?'正在查找目标笔记…':
   !found?'未找到目标笔记。请确认文件已同步、索引已完成，且目标目录未被排除。':
   '找到 '+groups.length+' 个目录。确认后仅切换本机目录，原笔记不变。数量包含子目录。';
  return <>
   <p role="status">{status}</p>
   <div class="wb-recovery-folders" role={found?'radiogroup':undefined} aria-label={found?'目标目录':undefined}>
    {groups?.map(group=>{
     const count=group.titles.length;
     const summary=count+' 个目标'+(group.archived?'，含 '+group.archived+' 个归档':'');
     return <label class="wb-recovery-folder" key={group.folder}>
      <input type="radio" name="wb-goal-folder" value={group.folder} checked={selected===group} disabled={busy}
       onChange={()=>{this.selected=group;this.error='';this.update();}}/>
      <span>
       <span class="wb-label wb-recovery-name">{group.folder+(group.folder===this.plugin.goals.folder?'（当前）':'')}</span>
       <span class="wb-hint">{summary+' · '+group.titles.slice(0,3).join('、')+(count>3?'…':'')}</span>
      </span>
     </label>;
    })}
   </div>
   {found&&<p class="wb-form-status" role="alert">{this.error}</p>}
   <div class="wb-modal-actions">
    <button type="button" disabled={busy} onClick={()=>this.close()}>取消</button>
    {found?<><button type="button" disabled={busy} onClick={()=>void this.search()}>重新查找</button>
     <button type="button" class="wb-primary" disabled={busy||!selected} onClick={()=>{
      if(selected)this.submit(()=>this.plugin.setGoalFolder(selected.folder,'local'),()=>{
       this.close();this.recovered(selected.archived===selected.titles.length);
      });
     }}>使用所选目录</button></>:(groups||this.failed)&&<>
      <button type="button" onClick={()=>{this.close();this.chooseFolder();}}>手动选择目录</button>
      <button type="button" class="wb-primary" onClick={()=>void this.search()}>重新查找</button>
     </>}
   </div>
  </>;
 }
}
