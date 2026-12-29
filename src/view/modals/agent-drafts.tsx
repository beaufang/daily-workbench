import { createRef, render } from 'preact';
import { agentSourceCitation, type AgentTaskDraft } from '../../agent-gateway';
import type HomePlugin from '../../main';
import type { Target } from '../../settings';
import type { Priority } from '../../task-view-settings';
import { readLists, visibleLists } from '../../workbench/lists';
import { priorities } from '../../workbench/metadata';
import { errorText } from '../dom';
import { WorkbenchModal } from '../modal';
import { bindRecordPrivacy } from '../record-privacy';

interface ReviewDraft extends AgentTaskDraft {keep:boolean;expanded:boolean}

function TaskFields({row,index,lists,locked,changed}:{row:ReviewDraft;index:number;lists:string[];locked:boolean;changed:()=>void}){
 return <fieldset class="wb-agent-task">
  <legend><label class="wb-agent-keep">
   <input class="wb-checkbox" type="checkbox" checked={row.keep} disabled={locked} aria-label={'保留任务草稿 '+index}
    onChange={e=>{row.keep=e.currentTarget.checked;changed();}}/><span>{'任务 '+index}</span>
  </label></legend>
  <label class="wb-field">名称<input type="text" value={row.title} disabled={locked} maxLength={1000}
   onInput={e=>{row.title=e.currentTarget.value;}}/></label>
  <div class="wb-agent-grid">
   <label class="wb-field">清单<select value={row.list} disabled={locked} onChange={e=>{row.list=e.currentTarget.value;changed();}}>
    {lists.map(name=><option key={name} value={name}>{name}</option>)}
   </select></label>
   <label class="wb-field">截止日期<input type="date" value={row.due} disabled={locked} onInput={e=>{row.due=e.currentTarget.value;}}/></label>
   <label class="wb-field">优先级<select value={row.priority} disabled={locked} onChange={e=>{row.priority=e.currentTarget.value as Priority;}}>
    {Object.entries(priorities).map(([key,item])=><option key={key} value={key}>{item.label}</option>)}
   </select></label>
  </div>
  <details class="wb-agent-extra" open={row.expanded} onToggle={e=>{row.expanded=e.currentTarget.open;}}>
   <summary>{row.steps.length||row.source?'子任务与来源':'补充子任务或来源（可选）'}</summary>
   <label class="wb-field">子任务<textarea rows={3} value={row.steps.join('\n')} disabled={locked}
    placeholder="每行一项。缩进两个空格添加孙任务。" onInput={e=>{row.steps=e.currentTarget.value.split(/\r?\n/);}}/></label>
   <label class="wb-field">来源记录<input type="text" value={row.source} disabled={locked} placeholder="[[日记#时间标题]]"
    onInput={e=>{row.source=e.currentTarget.value;}}/></label>
  </details>
 </fieldset>;
}

export class AgentTaskReviewModal extends WorkbenchModal {
 private baseline?:{target:Target;contents:string|null};
 private revision=0;
 private rows:ReviewDraft[]=[];

 constructor(
  readonly plugin:HomePlugin,
  private readonly drafts:readonly AgentTaskDraft[],
  private readonly saved:(count:number,undo:()=>Promise<void>)=>void,
  private readonly closedReview:()=>void,
 ){super(plugin.app);}

 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.titleEl.classList.add('wb-modal-title');this.contentEl.classList.add('wb-agent-review');
  const lists=visibleLists(readLists(this.plugin.settings)).map(list=>list.name);
  this.rows=this.drafts.map(draft=>({...draft,list:lists.includes(draft.list)?draft.list:lists[0]??'',keep:true,expanded:!!(draft.steps.length||draft.source)}));
  this.present('审阅任务草稿',()=>{
   const selected=this.rows.filter(row=>row.keep);
   const all=selected.length===this.rows.length;
   return <>
    <div class="wb-agent-bar">
     <div class="wb-agent-bar-left">
      <span class="wb-hint">{this.baseline?'写入今日日记 '+this.baseline.target.path:'正在检查写入位置…'}</span>
      <span class="wb-review-stat">{'已选 '+selected.length+' / '+this.rows.length+' 项'}</span>
     </div>
     <button type="button" class="wb-review-pill" disabled={this.busy}
      onClick={()=>{for(const row of this.rows)row.keep=!all;this.update();}}>{all?'取消全选':'全选'}</button>
    </div>
    <div class="wb-agent-list">{this.rows.map((row,i)=>
     <TaskFields key={i} row={row} index={i+1} lists={lists} locked={this.busy} changed={()=>this.update()}/>)}</div>
    <p class="wb-form-status" role="status">{this.busy?'正在写入…':this.error}</p>
    <div class="wb-modal-actions">
     <button type="button" class="wb-text-button" onClick={()=>void this.readTarget()}>更新写入位置</button>
     <button type="button" class="wb-quiet" onClick={()=>this.close()}>取消</button>
     <button type="button" class="wb-primary" data-wb-focus="agent-confirm-tasks" disabled={this.busy||!this.baseline||!selected.some(row=>row.list)}
      onClick={()=>this.confirm(selected)}>确认写入</button>
    </div>
   </>;
  },false);
  void this.readTarget();
 }
 protected dispose(){this.revision++;this.closedReview();}
 protected onFailure(){this.error+='。草稿已保留，可更新写入位置后重试。';this.update();}
 private async readTarget(){
  if(this.busy)return;
  const revision=++this.revision;
  this.baseline=undefined;this.error='';this.update();
  try{
   const target=await this.plugin.workbench.preview();
   if(revision!==this.revision)return;
   const file=await this.plugin.data.stat(target.path);
   const contents=file?await this.plugin.data.read(target.path):null;
   if(revision!==this.revision)return;
   this.baseline={target,contents};
  }catch(error){if(revision===this.revision)this.error=errorText(error);}
  this.update();
 }
 private confirm(rows:ReviewDraft[]){
  const baseline=this.baseline;
  if(!baseline||!rows.length)return;
  this.submit(async()=>{
   const sources=rows.some(row=>row.source.trim());
   const records=sources?(await this.plugin.records.snapshot()).items:[];
   if(sources)await this.plugin.data.ensureLinkCandidates();
   const allowed=new Set(visibleLists(readLists(this.plugin.settings)).map(list=>list.name));
   const requests=rows.map(({list,title,steps,due,priority,source})=>{
    if(!allowed.has(list))throw Error('请选择一个当前可见的清单。');
    const note=source.trim()?'来源：'+agentSourceCitation(this.plugin,source.trim(),records):'';
    return {list,input:{title,steps:steps.length?steps:[''],due,priority,note}};
   });
   return this.plugin.workbench.addMany(requests,baseline.target,baseline.contents);
  },result=>{try{this.saved(result.ids.length,result.undo);}finally{this.close();}});
 }
}

export class AgentRecordReviewModal extends WorkbenchModal {
 private unbindPrivacy?:()=>void;
 private readonly preview=createRef<HTMLTextAreaElement>();
 private expanded=false;
 constructor(
  readonly plugin:HomePlugin,
  private readonly draft:string,
  private readonly apply:(draft:string,mode:'replace'|'append')=>Promise<void>,
  private readonly closedReview:()=>void,
 ){super(plugin.app);}
 protected dispose(){this.unbindPrivacy?.();this.unbindPrivacy=undefined;this.closedReview();}
 private put(mode:'replace'|'append'){
  const value=this.preview.current!.value;
  if(!value.trim()){this.error='请填写记录草稿。';this.update();return;}
  this.submit(()=>this.apply(value,mode));
 }
 onOpen(){
  this.modalEl.classList.add('wb-shell-modal','wb-review-modal');
  this.titleEl.classList.add('wb-modal-title');this.contentEl.classList.add('wb-agent-record');
  this.unbindPrivacy=bindRecordPrivacy(this.plugin,[this.modalEl,this.contentEl]);
  const cancel=createRef<HTMLButtonElement>();
  this.present('已有未提交的记录草稿',()=> <>
   <p class="wb-hint">选择怎样把 Agent 草稿接到记录框。</p>
   <textarea ref={this.preview} class="wb-agent-preview" defaultValue={this.draft} rows={14} aria-label="Agent 长文草稿预览" hidden={!this.expanded} disabled={this.busy}/>
   <p class="wb-form-status" role="status">{this.error}</p>
   <div class="wb-modal-actions">
    <button type="button" class="wb-quiet" ref={cancel} onClick={()=>this.close()}>取消</button>
    <button type="button" class="wb-text-button" hidden={this.expanded} onClick={()=>{
     this.expanded=true;render('预览 Agent 记录草稿',this.titleEl);this.update();
     if(!this.plugin.recordPrivacy)this.preview.current?.focus();
    }}>另开长文预览</button>
    <button type="button" class="wb-text-button" data-wb-focus="agent-record-replace" onClick={()=>this.put('replace')}>替换</button>
    <button type="button" class="wb-primary" data-wb-focus="agent-record-append" onClick={()=>this.put('append')}>追加</button>
   </div>
  </>,false);
  cancel.current?.focus();
 }
}
