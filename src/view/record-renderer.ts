import { Component, Notice, setIcon, setTooltip, TFile } from 'obsidian';
import type HomePlugin from '../main';
import { renderMarkdown } from '../markdown-render';
import { extractImageEmbeds, IMAGE_TOKEN_PATTERN } from '../record-render';
import type { RecordEntry } from '../record-service';
import { recordId, recordKey, type AnnotationMeta } from '../record-timeline';
import { hardenRendered, markHits } from '../render-safe';
import { button, copyText, docId, errorText } from './dom';

const MAX_MARKUP_CACHE=600;

function extractInlineTodoTitle(li:HTMLElement):string {
 const parts:string[]=[];
 for(const child of Array.from(li.childNodes)){
  if(child.nodeType===3){
   parts.push(child.textContent??'');
   continue;
  }
  if(child.nodeType!==1)continue;
  const el=child as HTMLElement;
  if(el.matches('ul,ol,input,.wb-inline-todo-promote'))continue;
  parts.push(el.textContent??'');
 }
 return parts.join('').replace(/\s+/g,' ').trim();
}

export class RecordMarkdown {
 private readonly recordMarkup=new Map<string,{path:string;node:HTMLElement}>();
 private component?:Component;
 constructor(
  private readonly plugin:HomePlugin,
  private readonly filterByTag:(tag:string,shift?:boolean)=>void,
  private readonly promoteInlineTodo?:(row:RecordEntry,title:string)=>void
 ){}
 clear(){this.recordMarkup.clear();}
 detach(){this.component?.unload();this.component=undefined;}
 private async renderRow(
  row:RecordEntry,
  meta:AnnotationMeta,
  query:string,
  doc:Document,
  component:Component,
  current:()=>boolean
 ):Promise<HTMLElement|undefined>{
  const id=recordId(row);
  const rKey=recordKey(row);
  const refLink=meta.annotationLinks.get(rKey);
  const refSource=refLink?meta.annotationSource.get(rKey):undefined;
  const noteAnn=meta.noteAnnotations.get(rKey);
  const cut=row.text.indexOf('\n');
  const inner=(refSource||noteAnn)?(cut>=0?row.text.slice(cut+1):''):row.text;
  const needle=query.trim();
  const cacheKey=needle?'':'r:'+row.path+':'+id+'@'+row.version+(refSource?'|ref':'')+(noteAnn?'|noteref':'')+'#'+this.plugin.data.treeVersion+':'+this.plugin.data.policyVersion+'@'+docId(doc);
  const cached=cacheKey?this.recordMarkup.get(cacheKey):undefined;
  if(cached&&cached.path===row.path){
   this.recordMarkup.delete(cacheKey);
   this.recordMarkup.set(cacheKey,cached);
   return cached.node;
  }
  const win=doc.defaultView!;
  const content=win.createDiv('wb-record-text');
  const extracted=extractImageEmbeds(inner);
  try{
   await renderMarkdown(this.plugin.app,extracted.text,content,row.path,component);
   if(!current()||this.component!==component)return undefined;
   hardenRendered(content,(raw,sourcePath)=>this.plugin.data.resolveInteractiveLink(raw,sourcePath),row.path,{
    tags:true,
    openTag:(tag,shift)=>this.filterByTag(tag,shift),
    open:target=>{void this.plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},
    create:target=>{void this.plugin.openOrCreateLink(target,row.path).catch(error=>new Notice(errorText(error)));},
    decorateUnresolved:(anchor,target)=>{setTooltip(anchor,this.plugin.t('unresolvedLinkCreate').replace('{name}',target.path.replace(/\.md$/i,'')));},
    tabbableLinks:false
   });
   this.insertRecordImages(content,extracted.images,row.path);
   this.attachCodeCopyButtons(content);
   if(this.promoteInlineTodo)this.attachInlineTodoButtons(content,row);
   markHits(content,query);
  }catch{
   if(!current()||this.component!==component)return undefined;
   content.textContent=inner;
  }
  if(cacheKey)this.rememberRecordMarkup(cacheKey,row.path,content);
  return content;
 }
 async build(shown:readonly RecordEntry[],meta:AnnotationMeta,query:string,doc:Document,current:()=>boolean){
  this.detach();
  const component=new Component();component.load();this.component=component;
  const nodes=new Map<string,HTMLElement>();
  for(const row of shown){
   if(!current()||this.component!==component)return undefined;
   const content=await this.renderRow(row,meta,query,doc,component,current);
   if(!content)return undefined;
   nodes.set(recordId(row),content);
  }
  return nodes;
 }
 async buildMissing(
  rows:readonly RecordEntry[],
  existing:Map<string,HTMLElement>,
  meta:AnnotationMeta,
  query:string,
  doc:Document,
  current:()=>boolean
 ):Promise<boolean>{
  let component=this.component;
  if(!component){component=new Component();component.load();this.component=component;}
  let added=false;
  for(const row of rows){
   const id=recordId(row);
   if(existing.has(id))continue;
   if(!current()||this.component!==component)return false;
   const content=await this.renderRow(row,meta,query,doc,component,current);
   if(!content)return false;
   existing.set(id,content);
   added=true;
  }
  return added;
 }

 prune(){
  for(const [key,entry] of this.recordMarkup)if(!this.plugin.data.allowed(entry.path))this.recordMarkup.delete(key);
 }
 private rememberRecordMarkup(key:string,path:string,el:HTMLElement){
  this.recordMarkup.set(key,{path,node:el});
  if(this.recordMarkup.size>MAX_MARKUP_CACHE){const oldest=this.recordMarkup.keys().next();if(!oldest.done)this.recordMarkup.delete(oldest.value);}
 }
 private insertRecordImages(content:HTMLElement,images:string[],sourcePath:string){
  const walker=content.ownerDocument.createTreeWalker(content,NodeFilter.SHOW_TEXT);const hits:Text[]=[];
  for(let current=walker.nextNode() as Text|null;current;current=walker.nextNode() as Text|null)if(/\uE000\d+\uE001/.test(current.data))hits.push(current);
  for(const current of hits)this.replaceImageTokens(current,images,sourcePath);
 }
 private replaceImageTokens(textNode:Text,images:string[],sourcePath:string){
  const data=textNode.data;IMAGE_TOKEN_PATTERN.lastIndex=0;if(!IMAGE_TOKEN_PATTERN.test(data))return;
  const fragment=textNode.ownerDocument.defaultView!.createFragment();let cursor=0;let match:RegExpExecArray|null;
  IMAGE_TOKEN_PATTERN.lastIndex=0;
  while((match=IMAGE_TOKEN_PATTERN.exec(data))){
   if(match.index>cursor)fragment.append(data.slice(cursor,match.index));
   const raw=images[+match[1]];
   if(raw!==undefined)this.recordImage(raw,sourcePath,fragment);
   cursor=IMAGE_TOKEN_PATTERN.lastIndex;
  }
  if(cursor<data.length)fragment.append(data.slice(cursor));
  textNode.replaceWith(fragment);
 }
 private recordImage(raw:string,sourcePath:string,fragment:DocumentFragment){
  const link=raw.split('#')[0].trim();if(!link)return;
  const file=this.plugin.app.metadataCache.getFirstLinkpathDest(link,sourcePath);
  if(!(file instanceof TFile)||!this.plugin.data.allowed(file.path))return;
  const image=fragment.createEl('img');
  image.className='wb-record-image';image.src=this.plugin.app.vault.getResourcePath(file);image.alt=file.name;image.setAttribute('role','button');image.setAttribute('aria-label','打开图片：'+file.name);image.tabIndex=0;image.draggable=false;image.loading='lazy';
  const openImg=(event:Event)=>{event.preventDefault();event.stopPropagation();void this.plugin.openTarget({kind:'note',path:file.path}).catch(error=>new Notice(errorText(error)));};
  image.addEventListener('click',openImg);
  image.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&!event.isComposing)openImg(event);});
 }
 private attachCodeCopyButtons(content:HTMLElement){
  for(const pre of Array.from(content.querySelectorAll<HTMLElement>('pre'))){
   if(pre.querySelector('.wb-code-copy'))continue;
   pre.classList.add('wb-code-block');
   const btn=button(pre,this.plugin.t('copyCode'),async()=>{
    const code=pre.querySelector('code')?.textContent??pre.textContent??'';
    if(await copyText(code)){
     btn.textContent=this.plugin.t('copied');
     window.setTimeout(()=>{if(btn.isConnected)btn.textContent=this.plugin.t('copyCode');},1400);
    }
   },'wb-code-copy');
   btn.tabIndex=-1;
   btn.setAttribute('aria-label','复制代码块');
  }
 }
 private attachInlineTodoButtons(content:HTMLElement,row:RecordEntry){
  const onPromote=this.promoteInlineTodo;
  if(!onPromote)return;
  const win=content.ownerDocument.defaultView!;
  for(const li of Array.from(content.querySelectorAll<HTMLElement>('li.task-list-item'))){
   if(li.querySelector(':scope > .wb-inline-todo-promote'))continue;
   const box=li.querySelector<HTMLInputElement>(':scope > input.task-list-item-checkbox');
   if(!box||box.checked)continue;
   const title=extractInlineTodoTitle(li);
   if(!title)continue;
   const btn=win.createEl('button',{cls:'wb-inline-todo-promote'});
   btn.type='button';
   btn.tabIndex=-1;
   const label=this.plugin.t('recordInlineTodoPromote');
   btn.setAttribute('aria-label',label+'：'+title);
   setTooltip(btn,label);
   setIcon(btn,'list-todo');
   btn.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    onPromote(row,title);
   });
   const nested=li.querySelector(':scope > ul, :scope > ol');
   if(nested)li.insertBefore(btn,nested);
   else li.appendChild(btn);
  }
 }
}
