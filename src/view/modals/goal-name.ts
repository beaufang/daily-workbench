import { Modal, setTooltip } from 'obsidian';
import type HomePlugin from '../../main';
import { button, errorText, icon, node } from '../dom';

export class GoalNameModal extends Modal {
 private search?:AbortController;
 constructor(private readonly plugin:HomePlugin,private readonly select:(path:string,archived:boolean,created:boolean)=>void){super(plugin.app);}
 onClose(){this.search?.abort();}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-goal-add');
  this.titleEl.classList.add('wb-modal-title');
  this.titleEl.textContent='新建目标';
  this.contentEl.classList.add('wb-modal');
  const tabs=node('div',this.contentEl,'wb-review-tabs');
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','目标来源');
  const create=button(tabs,'新建笔记',()=>switchMode(false),'wb-review-tab');
  const link=button(tabs,'关联已有',()=>switchMode(true),'wb-review-tab');
  const form=node('form',this.contentEl);
  const fresh=node('div',form);
  const label=node('label',fresh,'wb-field','目标名称');
  const name=node('input',label);name.required=true;name.maxLength=120;name.placeholder='例如，读完十二本书';
  const folder=node('div',fresh,'wb-goal-destination');
  icon(folder,'folder');node('span',folder,'',this.plugin.goals.folder);
  const existing=node('div',form);
  const bar=node('div',existing,'wb-goal-find');
  const query=node('input',bar);query.type='search';query.placeholder='搜索目标名称或目录';query.setAttribute('aria-label',query.placeholder);
  const retry=button(bar,'',()=>scan(),'wb-quiet');
  icon(retry,'refresh-cw');retry.setAttribute('aria-label','重新查找');setTooltip(retry,'重新查找');
  const list=node('div',existing,'wb-goal-files');
  const hint=node('div',existing,'wb-hint');hint.setAttribute('role','status');
  const status=node('p',form,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close(),'wb-quiet');
  const submit=node('button',actions,'wb-primary');submit.type='submit';
  const {goals}=this.plugin;
  let files:Awaited<ReturnType<typeof goals.discoverFiles>>=[];
  let selected='',linking=false;
  const filter=()=>{
   list.empty();selected='';submit.disabled=true;submit.textContent='关联目标';
   const keyword=query.value.trim().toLowerCase();
   const matches=files.filter(file=>file.path.toLowerCase().includes(keyword));
   hint.textContent=!files.length?'未找到目标笔记。请确认笔记已同步并完成索引。':!matches.length?'没有匹配的目标，试试其他名称或目录。':'只关联所选笔记，保留当前目标目录和原文件。';
   for(const {path,archived} of matches){
    const known=goals.owns(path);
    const row=node('label',list,'wb-goal-file');
    const radio=node('input',row);radio.type='radio';radio.name='goal';radio.value=path;
    const info=node('span',row,'wb-goal-file-info');
    const slash=path.lastIndexOf('/');
    node('span',info,'wb-label wb-goal-file-name',path.slice(slash+1,-3));
    node('span',info,'',slash<0?'库根目录':path.slice(0,slash));
    node('span',row,'wb-goal-file-state',known?(archived?'已在归档':'已在列表'):archived?'归档':'进行中');
    radio.addEventListener('change',()=>{
     list.querySelector('.is-selected')?.classList.remove('is-selected');row.classList.add('is-selected');
     selected=path;status.textContent='';submit.disabled=false;
     submit.textContent=known?'打开目标':'关联目标';
     hint.textContent=known?'这篇笔记已在目标列表中，可直接打开。':'只关联所选笔记，保留当前目标目录和原文件。';
    });
   }
  };
  const scan=async()=>{
   this.search?.abort();
   this.search=new AbortController();
   const {signal}=this.search;
   files=[];filter();status.textContent='';hint.textContent='正在查找目标笔记…';query.disabled=true;
   try{
    const found=await goals.discoverFiles(signal);
    if(signal.aborted)return;
    files=found.sort((a,b)=>Number(goals.owns(a.path))-Number(goals.owns(b.path))||Number(a.archived)-Number(b.archived)||a.path.localeCompare(b.path,'zh-CN'));
    filter();
   }catch{if(!signal.aborted)hint.textContent='读取失败，请重新查找。';}
   finally{if(!signal.aborted){query.disabled=false;query.focus();}}
  };
  const switchMode=(existingMode:boolean)=>{
   linking=existingMode;
   fresh.hidden=name.disabled=linking;existing.hidden=!linking;
   create.setAttribute('aria-pressed',String(!linking));link.setAttribute('aria-pressed',String(linking));
   status.textContent='';
   if(linking){if(!this.search)void scan();else query.focus();}
   else{
    this.search?.abort();this.search=undefined;
    submit.disabled=false;submit.textContent='新建';name.focus();
   }
  };
  query.addEventListener('input',filter);
  query.addEventListener('keydown',event=>{
   if(event.isComposing||!['ArrowDown','Enter'].includes(event.key))return;
   event.preventDefault();
   const first=list.querySelector('input');
   first?.click();first?.focus();
  });
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(submit.disabled)return;
   form.inert=true;create.disabled=link.disabled=cancel.disabled=submit.disabled=true;
   status.textContent='';
   const save=async()=>{
    const path=linking?selected:await goals.create(name.value);
    const archived=linking&&await this.plugin.setGoalLink(path,true);
    this.close();
    this.select(path,archived,!linking);
   };
   void save().catch(error=>{
    status.textContent=errorText(error);
    form.inert=false;create.disabled=link.disabled=cancel.disabled=submit.disabled=false;
    (linking?query:name).focus();
   });
  });
  switchMode(false);
 }
}
