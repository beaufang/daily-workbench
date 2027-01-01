import { setTooltip } from 'obsidian';
import { createRef } from 'preact';
import type HomePlugin from '../../main';
import { Icon, WorkbenchModal } from '../modal';

export class GoalNameModal extends WorkbenchModal {
 private search?:AbortController;
 private files:Awaited<ReturnType<HomePlugin['goals']['discoverFiles']>>=[];
 private linking=false;
 private enableCheckin=false;
 private selected='';
 private keyword='';
 private loading=false;
 private failed=false;
 private readonly name=createRef<HTMLInputElement>();
 private readonly query=createRef<HTMLInputElement>();
 constructor(private readonly plugin:HomePlugin,private readonly select:(path:string,archived:boolean,created:boolean)=>void){super(plugin.app);}
 protected dispose(){this.search?.abort();}
 onOpen(){
  this.modalEl.classList.add('wb-goal-add');
  this.titleEl.classList.add('wb-modal-title');
  this.present('新建目标',()=>this.editor());
  this.name.current?.focus();
 }

 private async scan(){
  this.search?.abort();
  const {signal}=this.search=new AbortController();
  const {goals}=this.plugin;
  this.files=[];
  this.selected=this.error='';
  this.loading=true;
  this.failed=false;
  this.update();
  try{
   const found=await goals.discoverFiles(signal);
   if(signal.aborted)return;
   this.files=found.sort((a,b)=>Number(goals.owns(a.path))-Number(goals.owns(b.path))||Number(a.archived)-Number(b.archived)||a.path.localeCompare(b.path,'zh-CN'));
  }catch{if(!signal.aborted)this.failed=true;}
  finally{
   if(!signal.aborted){this.loading=false;this.update();this.query.current?.focus();}
  }
 }

 private switchMode(linking:boolean){
  this.linking=linking;
  this.error='';
  if(linking&&!this.search){void this.scan();return;}
  if(!linking){this.search?.abort();this.search=undefined;}
  this.update();
  (linking?this.query:this.name).current?.focus();
 }

 private editor(){
  const {goals}=this.plugin;
  const {linking,selected,busy}=this;
  const matches=this.files.filter(file=>file.path.toLowerCase().includes(this.keyword));
  const known=!!selected&&goals.owns(selected);
  const hint=this.loading?'正在查找目标笔记…':this.failed?'读取失败，请重新查找。':
   !this.files.length?'未找到目标笔记。请确认笔记已同步并完成索引。':
   !matches.length?'没有匹配的目标，试试其他名称或目录。':
   known?'这篇笔记已在目标列表中，可直接打开。':'只关联所选笔记，保留当前目标目录和原文件。';
  return <>
   <div class="wb-review-tabs" role="group" aria-label="目标来源">
    <button type="button" class="wb-review-tab" aria-pressed={!linking} disabled={busy} onClick={()=>this.switchMode(false)}>新建笔记</button>
    <button type="button" class="wb-review-tab" aria-pressed={linking} disabled={busy} onClick={()=>this.switchMode(true)}>关联已有</button>
   </div>
   <form inert={busy} onSubmit={event=>{
    event.preventDefault();
    if(linking&&!selected)return;
    this.submit(async()=>{
     const path=linking?selected:await goals.create(this.name.current!.value,{checkin:this.enableCheckin});
     const archived=linking&&await this.plugin.setGoalLink(path,true);
     return {path,archived};
    },({path,archived})=>{this.close();this.select(path,archived,!linking);});
   }}>
    <div hidden={linking}>
     <label class="wb-field">目标名称<input ref={this.name} disabled={linking} required maxLength={120} placeholder="例如，读完十二本书"/></label>
     <label class="wb-goal-checkin-opt">
      <input class="wb-checkbox" type="checkbox" checked={this.enableCheckin} disabled={linking||busy}
       onChange={event=>{this.enableCheckin=event.currentTarget.checked;this.update();}}/>
      <span>{this.plugin.t('goalCreateCheckin')}</span>
     </label>
     <div class="wb-goal-destination"><Icon name="folder"/><span>{goals.folder}</span></div>
    </div>
    <div hidden={!linking}>
     <div class="wb-goal-find">
      <input ref={this.query} type="search" disabled={this.loading} placeholder="搜索目标名称或目录" aria-label="搜索目标名称或目录"
       onInput={event=>{this.keyword=event.currentTarget.value.trim().toLowerCase();this.selected='';this.update();}}
       onKeyDown={event=>{
        if(event.isComposing||!['ArrowDown','Enter'].includes(event.key))return;
        event.preventDefault();
        const first=this.contentEl.querySelector<HTMLInputElement>('.wb-goal-files input');
        first?.click();first?.focus();
       }}/>
      <button type="button" class="wb-quiet" aria-label="重新查找" ref={this.tooltip} onClick={()=>void this.scan()}><Icon name="refresh-cw"/></button>
     </div>
     <div class="wb-goal-files">{matches.map(({path,archived})=>{
      const slash=path.lastIndexOf('/');
      return <label key={path} class={'wb-goal-file'+(selected===path?' is-selected':'')}>
       <input type="radio" name="goal" value={path} checked={selected===path}
        onChange={()=>{this.selected=path;this.error='';this.update();}}/>
       <span class="wb-goal-file-info"><span class="wb-label wb-goal-file-name">{path.slice(slash+1,-3)}</span>
        <span>{slash<0?'库根目录':path.slice(0,slash)}</span>
       </span>
       <span class="wb-goal-file-state">{goals.owns(path)?(archived?'已在归档':'已在列表'):archived?'归档':'进行中'}</span>
      </label>;
     })}</div>
     <div class="wb-hint" role="status">{hint}</div>
    </div>
    <p class="wb-form-status" role="status">{this.error}</p>
    <div class="wb-modal-actions">
     <button type="button" class="wb-quiet" disabled={busy} onClick={()=>this.close()}>取消</button>
     <button type="submit" class="wb-primary" disabled={busy||linking&&!selected}>{!linking?'新建':known?'打开目标':'关联目标'}</button>
    </div>
   </form>
  </>;
 }
 private readonly tooltip=(el:HTMLButtonElement|null)=>{if(el)setTooltip(el,'重新查找');};
 protected onFailure(){(this.linking?this.query:this.name).current?.focus();}
}
