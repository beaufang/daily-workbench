import { createRef, render } from 'preact';
import type HomePlugin from './main';
import { normalizeRecordLinks, type RecordLink } from './record-links';
import type { SettingsEditor } from './settings-ui';
import { Icon } from './view/modal';
import { NotePickerModal } from './view/modals/pickers';

interface RowState {
 key:string;
 nameKey:string;
 pathKey:string;
 link?:RecordLink;
 index:number;
 name:string;
 path:string;
 error:string;
 invalid?:'name'|'path';
 nameRef:ReturnType<typeof createRef<HTMLInputElement>>;
 pathRef:ReturnType<typeof createRef<HTMLInputElement>>;
}

export function renderRecordLinkSettings(parent:HTMLElement,p:HomePlugin,editor:SettingsEditor){
 p.text(parent,p.t('settingsLinksHint'),'wb-hint');
 const list=parent.createDiv({cls:'wb-settings-rows wb-shortcut-form'});
 const links=p.settings.recordLinks;

 const makeState=(link?:RecordLink,index=-1):RowState=>{
  const key='record-link-'+(link?encodeURIComponent(link.name):'new');
  const nameKey=key+'-name',pathKey=key+'-path';
  return {
   key,nameKey,pathKey,link,index,
   name:editor.draft(nameKey,link?.name||''),
   path:editor.draft(pathKey,link?.path||''),
   error:'',
   nameRef:createRef<HTMLInputElement>(),
   pathRef:createRef<HTMLInputElement>(),
  };
 };

 const rows:RowState[]=[...links.map((link,i)=>makeState(link,i)),makeState()];

 const done=(row:RowState)=>{editor.drafts.delete(row.nameKey);editor.drafts.delete(row.pathKey);};
 const clear=(row:RowState)=>{
  if(!row.error&&!row.invalid)return;
  row.error='';row.invalid=undefined;paint();
 };
 const fail=(row:RowState,text:string,field:'name'|'path')=>{
  row.error=text;row.invalid=field;paint();
  (field==='name'?row.nameRef:row.pathRef).current?.focus();
 };

 const commit=(row:RowState,focusTarget?:string)=>{
  const {link}=row;
  clear(row);
  if(!normalizeRecordLinks([{name:row.name,path:'Notes/笔记.md'}]).length){fail(row,p.t('settingsLinkErrName'),'name');return;}
  const normalized=normalizeRecordLinks([{name:row.name,path:row.path}])[0];
  if(!normalized){fail(row,p.t('settingsLinkErrPath'),'path');return;}
  if(p.settings.recordLinks.some(entry=>entry!==link&&entry.name.toLocaleLowerCase()===normalized.name.toLocaleLowerCase())){fail(row,p.t('settingsLinkErrDup'),'name');return;}
  if(!p.data.allowed(normalized.path)){fail(row,p.t('settingsLinkErrForbidden'),'path');return;}
  if(!p.app.vault.getFileByPath(normalized.path)){fail(row,p.t('settingsLinkErrMissing'),'path');return;}
  if(p.data.sanitize(normalized.name,normalized.path).text!==normalized.name){fail(row,p.t('settingsLinkErrSanitize'),'name');return;}
  const nextFocus=focusTarget??(link?'record-link-'+encodeURIComponent(normalized.name)+'-name':'record-link-new-name');
  void editor.commit(()=>{
   const before=p.settings.recordLinks;const i=link?before.indexOf(link):-1;
   if(link&&i<0)throw Error(p.t('settingsLinkChanged'));
   p.settings.recordLinks=link?before.map((entry,pos)=>pos===i?normalized:entry):[...before,normalized];
   return()=>{p.settings.recordLinks=before;};
  },()=>done(row),nextFocus);
 };

 const paint=()=>{
  render(rows.map(row=>{
   const {key,nameKey,pathKey,link,index}=row;
   const unavailable=!!link&&(!p.data.allowed(link.path)||!p.app.vault.getFileByPath(link.path));
   const onKeyDown=(field:'name'|'path')=>(event:KeyboardEvent)=>{
    if(event.key==='Enter'&&!event.isComposing){
     event.preventDefault();
     const targetKey=link?'record-link-'+encodeURIComponent(row.name.trim()||link.name)+'-'+field:'record-link-new-name';
     commit(row,targetKey);
    }
   };
   const pickNote=()=>{
    void new NotePickerModal(p,selected=>{
     row.path=selected+'.md';
     editor.drafts.set(pathKey,row.path);
     row.error='';row.invalid=undefined;
     paint();
     if(link&&row.path!==link.path)commit(row,'record-link-'+encodeURIComponent(row.name.trim()||link.name)+'-path');
    }).load();
   };
   const remove=()=>{
    if(!link)return;
    const neighbor=links[index+1]??links[index-1];
    const nextFocus=neighbor?'record-link-'+encodeURIComponent(neighbor.name)+'-name':'record-link-new-name';
    void editor.commit(()=>{
     const before=p.settings.recordLinks;
     p.settings.recordLinks=before.filter(entry=>entry!==link);
     return()=>{p.settings.recordLinks=before;};
    },()=>done(row),nextFocus);
   };
   return <div key={key} class={'wb-link-item'+(link?'':' is-new')+(unavailable?' is-unavailable':'')}
    onFocusOut={link?event=>{
     const item=event.currentTarget;
     (item.ownerDocument.defaultView??window).requestAnimationFrame(()=>{
      if(!item.isConnected||editor.busy)return;
      const active=item.ownerDocument.activeElement;
      if(active&&item.contains(active))return;
      if(row.name.trim()===link.name&&row.path.trim()===link.path){done(row);return;}
      commit(row);
     });
    }:undefined}>
    <div class="wb-link-row">
     <input ref={row.nameRef} class="wb-link-name" type="text" value={row.name}
      placeholder={link?p.t('settingsLinkNamePlaceholder'):p.t('settingsLinkNewNamePlaceholder')}
      data-wb-setting={nameKey} aria-label={link?link.name+' - '+p.t('settingsTabEntries'):p.t('settingsLinkNamePlaceholder')}
      aria-describedby={key+'-error'} aria-invalid={row.invalid==='name'?'true':undefined}
      onInput={event=>{row.name=event.currentTarget.value;editor.drafts.set(nameKey,row.name);clear(row);}}
      onKeyDown={onKeyDown('name')}/>
     <span class="wb-link-arrow" aria-hidden="true"><Icon name="arrow-right"/></span>
     <input ref={row.pathRef} class="wb-link-path" type="text" value={row.path}
      placeholder={p.t('settingsLinkPathPlaceholder')}
      data-wb-setting={pathKey} aria-label={link?link.name+' - '+p.t('settingsLinkPickAria'):p.t('settingsLinkPickAria')}
      aria-describedby={key+'-error'} aria-invalid={row.invalid==='path'?'true':undefined}
      onInput={event=>{row.path=event.currentTarget.value;editor.drafts.set(pathKey,row.path);clear(row);}}
      onKeyDown={onKeyDown('path')}/>
     <button type="button" class="wb-link-icon-btn" data-wb-setting={key+'-pick'} aria-label={p.t('settingsLinkPickAria')} onClick={pickNote}>
      <Icon name="folder-open"/>
     </button>
     {link?<button type="button" class="wb-link-icon-btn is-danger" data-wb-setting={key+'-remove'} aria-label={'移除快捷双链'+link.name} onClick={remove}>
      <Icon name="trash-2"/>
     </button>:<button type="button" class="wb-link-add-btn mod-cta" data-wb-setting={key+'-save'} aria-label="添加快捷双链" onClick={()=>commit(row,'record-link-new-name')}>
      {p.t('settingsListAdd')}
     </button>}
    </div>
    <div id={key+'-error'} class="wb-settings-error" role="status" aria-live="polite">{row.error}</div>
    {unavailable&&<div class="wb-link-warn" role="status">{p.t('settingsLinkUnavailable')}</div>}
   </div>;
  }),list);
 };

 paint();
 return ()=>render(null,list);
}
