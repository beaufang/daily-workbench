import { render } from 'preact';
import type HomePlugin from '../main';
import { coreDailyConfig } from '../features/capture';
import { completeVaultTask, scanVaultTasks, type VaultTaskEntry, type VaultTaskSnapshot } from '../workbench/vault-tasks';
import { node, errorText, runAction } from './dom';
import { tooltip } from './task-signals';
import type { ViewSession } from './session';

export function mountVaultTasks(parent:HTMLElement,signal:AbortSignal,plugin:HomePlugin,session:ViewSession,current:()=>boolean,failed:(message:string)=>void){
 const details=node('details',parent,'wb-legacy wb-vault-tasks');
 const title=plugin.t('vaultTasks');
 const groups=new Map<string,VaultTaskEntry[]>();
 const finished=new Set<VaultTaskEntry>();
 let loading=false,result:VaultTaskSnapshot|undefined,error='';
 const live=()=>!signal.aborted&&details.isConnected&&current();
 const complete=async(button:HTMLButtonElement,entry:VaultTaskEntry)=>{
  button.disabled=true;
  try{
   const {undo}=await completeVaultTask(plugin.data,entry);
   session.undoAction={label:'撤销',run:undo};
   session.flash('已完成库内笔记任务','ok',undefined,true);
   finished.add(entry);
   if(live())draw();
  }catch(caught){button.disabled=false;failed(errorText(caught));}
 };
 const row=(entry:VaultTaskEntry)=>{
  const clean=plugin.data.sanitize(entry.text,entry.path).text;
  return <div class="wb-vault-task-row" key={entry.line}>
   <button type="button" class="wb-checkbox wb-checkbox-btn is-sm" role="checkbox" aria-checked="false" aria-label={'完成 '+clean}
    onClick={e=>{const button=e.currentTarget;runAction(()=>complete(button,entry));}}/>
   <button type="button" class="wb-vault-task-text" ref={tooltip(clean+'，定位原笔记第 '+(entry.line+1)+' 行')}
    onClick={()=>runAction(()=>plugin.openTarget({kind:'note',path:entry.path,line:entry.line}))}>{clean}</button>
  </div>;
 };
 const draw=()=>render(<>
  <summary class="wb-vault-tasks-summary">{title+(result?' · '+result.items.length+(result.truncated?'+':''):plugin.resolvedLocale()==='zh'?'（展开加载）':'')}</summary>
  {loading&&<div class="wb-vault-tasks-body">
   {error?<p class="wb-warning">{error}</p>:!result?<p class="wb-hint">正在扫描日记之外的允许目录…</p>:
    !result.items.length?<p class="wb-hint">日记之外的允许笔记中暂无未完成复选框。</p>:
    Array.from(groups,([path,entries])=><div key={path} class="wb-vault-task-group">
     <button type="button" class="wb-vault-task-file" ref={tooltip('打开笔记 '+path)}
      onClick={()=>runAction(()=>plugin.openTarget({kind:'note',path}))}>{path.replace(/\.md$/i,'')}</button>
     {entries.map(entry=>finished.has(entry)?null:row(entry))}
    </div>)}
  </div>}
 </>,details);
 const load=async()=>{
  if(!details.open||loading||!live())return;
  loading=true;draw();
  try{
   const daily=coreDailyConfig(plugin.app,plugin.settings.dailySource)?.folder.path;
   result=await scanVaultTasks(plugin.data,daily,plugin.settings.vaultTasks.folders,undefined,
    (path,text)=>plugin.goals.isGoalNote(path,text),path=>plugin.workbench.isDaily(path));
   if(!live())return;
   for(const item of result.items){
    const group=groups.get(item.path);
    if(group)group.push(item);else groups.set(item.path,[item]);
   }
  }catch(caught){error=errorText(caught);}
  if(live())draw();
 };
 signal.addEventListener('abort',()=>render(null,details),{once:true});
 details.addEventListener('toggle',()=>runAction(load),{signal});
 draw();
}
