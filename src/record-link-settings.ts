import type HomePlugin from './main';
import { normalizeRecordLinks, type RecordLink } from './record-links';
import { settingsError, settingsKey, type SettingsEditor } from './settings-ui';
import { icon } from './view/dom';
import { NotePickerModal } from './view/modals/pickers';

export function renderRecordLinkSettings(parent:HTMLElement,p:HomePlugin,editor:SettingsEditor){
 p.text(parent,p.t('settingsLinksHint'),'wb-hint');
 const list=parent.createDiv({cls:'wb-settings-rows wb-shortcut-form'});
 const links=p.settings.recordLinks;

 const renderRow=(link?:RecordLink,index=-1)=>{
  const key='record-link-'+(link?encodeURIComponent(link.name):'new');
  const nameKey=key+'-name',pathKey=key+'-path';
  let name=editor.draft(nameKey,link?.name||''),path=editor.draft(pathKey,link?.path||'');
  const unavailable=!!link&&(!p.data.allowed(link.path)||!p.app.vault.getFileByPath(link.path));

  const item=list.createDiv({cls:'wb-link-item'+(link?'':' is-new')+(unavailable?' is-unavailable':'')});
  const row=item.createDiv({cls:'wb-link-row'});

  const nameInput=row.createEl('input',{cls:'wb-link-name',type:'text'});
  nameInput.placeholder=link?'触发名':'新增触发名，如 AI';
  nameInput.value=name;
  settingsKey(nameInput,nameKey,link?link.name+'的快捷双链名称':'快捷双链名称');

  const arrow=row.createSpan({cls:'wb-link-arrow'});
  arrow.setAttribute('aria-hidden','true');
  icon(arrow,'arrow-right');

  const pathInput=row.createEl('input',{cls:'wb-link-path',type:'text'});
  pathInput.placeholder='Notes/常用笔记.md';
  pathInput.value=path;
  settingsKey(pathInput,pathKey,link?link.name+'的目标笔记':'快捷双链目标笔记');

  const pickBtn=row.createEl('button',{cls:'wb-link-icon-btn',attr:{type:'button'}});
  icon(pickBtn,'folder-open');
  pickBtn.setAttribute('aria-label','选择目标笔记');
  settingsKey(pickBtn,key+'-pick','选择快捷双链目标笔记');

  const error=settingsError(item);
  error.id=key+'-error';
  if(unavailable){
   const warn=item.createDiv({cls:'wb-link-warn',text:p.t('settingsLinkUnavailable')});
   warn.setAttribute('role','status');
  }

  const clear=()=>{error.textContent='';nameInput.removeAttribute('aria-invalid');pathInput.removeAttribute('aria-invalid');};
  const fail=(text:string,input:HTMLInputElement)=>{error.textContent=text;input.setAttribute('aria-invalid','true');input.focus();};
  const done=()=>{editor.drafts.delete(nameKey);editor.drafts.delete(pathKey);};

  const commit=(focusTarget?:string)=>{
   clear();
   if(!normalizeRecordLinks([{name,path:'Notes/笔记.md'}]).length){fail('请输入 1–40 字的名称，不含 @、方括号或换行。',nameInput);return;}
   const normalized=normalizeRecordLinks([{name,path}])[0];
   if(!normalized){fail('请填写有效的库内笔记路径，包含 .md 扩展名。',pathInput);return;}
   if(p.settings.recordLinks.some(entry=>entry!==link&&entry.name.toLocaleLowerCase()===normalized.name.toLocaleLowerCase())){fail('已有同名快捷双链，请使用其他名称。',nameInput);return;}
   if(!p.data.allowed(normalized.path)){fail('目标不在允许访问的范围内，请检查访问范围。',pathInput);return;}
   if(!p.app.vault.getFileByPath(normalized.path)){fail('找不到目标笔记，请选择笔记或检查路径。',pathInput);return;}
   if(p.data.sanitize(normalized.name,normalized.path).text!==normalized.name){fail('名称包含不可用的来源，请使用其他名称。',nameInput);return;}
   const nextFocus=focusTarget??(link?'record-link-'+encodeURIComponent(normalized.name)+'-name':'record-link-new-name');
   void editor.commit(()=>{
    const before=p.settings.recordLinks;const i=link?before.indexOf(link):-1;
    if(link&&i<0)throw Error(p.t('settingsLinkChanged'));
    p.settings.recordLinks=link?before.map((entry,pos)=>pos===i?normalized:entry):[...before,normalized];
    return()=>{p.settings.recordLinks=before;};
   },done,nextFocus);
  };

  const onInput=(field:'name'|'path',value:string)=>{
   if(field==='name'){name=value;editor.drafts.set(nameKey,value);}
   else{path=value;editor.drafts.set(pathKey,value);}
   clear();
  };
  nameInput.addEventListener('input',()=>onInput('name',nameInput.value));
  pathInput.addEventListener('input',()=>onInput('path',pathInput.value));

  pickBtn.addEventListener('click',()=>{
   void new NotePickerModal(p,selected=>{
    path=selected+'.md';pathInput.value=path;editor.drafts.set(pathKey,path);clear();
    if(link&&path!==link.path)commit('record-link-'+encodeURIComponent(name.trim()||link.name)+'-path');
   }).load();
  });

  if(link){
   const removeBtn=row.createEl('button',{cls:'wb-link-icon-btn is-danger',attr:{type:'button'}});
   icon(removeBtn,'trash-2');
   settingsKey(removeBtn,key+'-remove','移除快捷双链'+link.name);
   removeBtn.addEventListener('click',()=>{
    const neighbor=links[index+1]??links[index-1];
    const nextFocus=neighbor?'record-link-'+encodeURIComponent(neighbor.name)+'-name':'record-link-new-name';
    void editor.commit(()=>{
     const before=p.settings.recordLinks;
     p.settings.recordLinks=before.filter(entry=>entry!==link);
     return()=>{p.settings.recordLinks=before;};
    },done,nextFocus);
   });
   const maybeAutoSave=()=>{
    if(!item.isConnected||editor.busy)return;
    const active=item.ownerDocument.activeElement;
    if(active&&item.contains(active))return;
    if(name.trim()===link.name&&path.trim()===link.path){done();return;}
    commit();
   };
   item.addEventListener('focusout',()=>{(item.ownerDocument.defaultView??window).requestAnimationFrame(maybeAutoSave);});
  }else{
   const addBtn=row.createEl('button',{cls:'wb-link-add-btn mod-cta',text:p.t('settingsListAdd'),attr:{type:'button'}});
   settingsKey(addBtn,key+'-save','添加快捷双链');
   addBtn.addEventListener('click',()=>commit('record-link-new-name'));
  }

  for(const [field,input] of [['name',nameInput],['path',pathInput]] as const){
   input.setAttribute('aria-describedby',error.id);
   input.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing){
     event.preventDefault();
     const targetKey=link?'record-link-'+encodeURIComponent(name.trim()||link.name)+'-'+field:'record-link-new-name';
     commit(targetKey);
    }
   });
  }
 };

 for(const [i,link] of links.entries())renderRow(link,i);
 renderRow();
}
