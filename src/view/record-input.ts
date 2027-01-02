import { RecordLivePreview } from './record-live-preview';
import { AbstractInputSuggest, getAllTags, Notice, Platform, prepareFuzzySearch, type App } from 'obsidian';
import { formatText, type TextFormat } from '../format-text';
import { editRecordMarkdown, type MarkdownAction } from '../record-markdown';
import { EDITOR_FORMATS, effectiveFormatKeys, matchesHotkey } from '../format-keys';
import type { HomeDataService } from '../data-service';
import { recordCompletion, type RecordCompletion, type RecordSuggestion } from '../record-completion';
import { errorText } from './dom';
import { embedAttachment } from '../capture-service';
import { renderAttachmentChips } from './record-files';
import { refreshAfterComposition } from './input-suggest';
import { quickLinkSuggestions } from '../record-links';
import { isAutoFetchSafeUrl, markdownLink, plainUrlText } from '../link-title';
import { fetchLinkTitle } from '../page-title';
import { demoteRecordBlockHeadings } from '../record-search';

export interface RecordSelection {anchor:number;head:number}
interface RecordInputOptions {
 label:string;placeholder?:string;value:string;onChange:(text:string)=>void;onSubmit:()=>void;
 onPasteFiles?:(files:File[])=>Promise<string|undefined>;onUndoWrite?:()=>void;
}
interface InputSnapshot {text:string;selection:RecordSelection}

export function recordSelection(el:HTMLDivElement):RecordSelection|null {
 const selection=el.ownerDocument.getSelection();if(!selection?.anchorNode||!selection.focusNode||!el.contains(selection.anchorNode)||!el.contains(selection.focusNode))return null;
 const offset=(node:Node,end:number)=>{const range=el.ownerDocument.createRange();range.selectNodeContents(el);range.setEnd(node,end);return range.toString().length;};
 const anchor=offset(selection.anchorNode,selection.anchorOffset);
 return {anchor,head:selection.isCollapsed?anchor:offset(selection.focusNode,selection.focusOffset)};
}
export function restoreRecordSelection(el:HTMLDivElement,position:RecordSelection){
 const locate=(offset:number):[Node,number]=>{
  const walker=el.ownerDocument.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let node:Node|null,last:Node=el;
  while((node=walker.nextNode())){
   last=node;
   const text=node.textContent??'';
   if(offset<text.length||(offset===text.length&&!text.endsWith('\n')))return [node,offset];
   offset-=text.length;
  }
  return [last,last===el?el.childNodes.length:last.textContent?.length||0];
 };
 const anchor=locate(position.anchor);
 const head=position.head===position.anchor?anchor:locate(position.head);
 el.ownerDocument.getSelection()?.setBaseAndExtent(...anchor,...head);
}

export class RecordInput extends AbstractInputSuggest<RecordSuggestion> {
 readonly inputEl:HTMLDivElement;
 private options:RecordInputOptions;
 private readonly cleanups:(()=>void)[]=[];
 private composing=false;
 private preview?:RecordLivePreview;
 private inactive=false;
 private disabled=false;
 private request=0;
 private completion?:{token:RecordCompletion;text:string};
 private savedSelection?:RecordSelection;
 private history:InputSnapshot[]=[];
 private historyIndex=0;
 private beforeSelection?:RecordSelection;
 private inputType='';
 private lastInputType='';
 private lastInputAt=0;
 private inserting=false;
 private skipNextInput=false;
 private readonly compositionWaiters:(()=>void)[]=[];
 private plainPasteAt=0;
 private suggestCache?:{kind:'link'|'tag';treeVer:number;contentVer:number;policyVer:number;hasCand:boolean;items:RecordSuggestion[]};
 private boundWin?:Window;
 readonly attachmentBar:HTMLDivElement;
 private attachments:string[]=[];
 private renderedChips='';
 constructor(app:App,readonly data:HomeDataService,container:HTMLElement,options:RecordInputOptions){
  const el=container.createDiv();el.className='wb-record-input';el.contentEditable='plaintext-only';el.setAttribute('role','textbox');el.setAttribute('aria-multiline','true');el.setAttribute('aria-autocomplete','list');el.spellcheck=true;
  super(app,el);this.inputEl=el;this.options=options;this.limit=30;el.setAttribute('aria-label',options.label);el.setAttribute('aria-description','输入 [[ 搜索笔记，输入 # 搜索标签，输入 @ 搜索快捷双链。列表中按 Tab 缩进，Shift+Tab 减少缩进');el.dataset.placeholder=options.placeholder||'';el.textContent=options.value;this.resetHistory();
  const listen=(target:EventTarget,name:string,listener:EventListener,capture=false)=>{target.addEventListener(name,listener,capture);this.cleanups.push(()=>target.removeEventListener(name,listener,capture));};
  listen(el,'input',()=>{if(this.skipNextInput){this.skipNextInput=false;return;}if(!this.composing&&!this.inserting)this.remember();this.options.onChange(this.value);this.updateEmpty();this.syncAttachments();});
  listen(el,'compositionstart',()=>{this.composing=true;this.beforeSelection=recordSelection(el)||undefined;this.dismiss();},true);
  listen(el,'compositionend',()=>{this.composing=false;this.inputType='composition';this.remember();this.options.onChange(this.value);this.updateEmpty();this.syncAttachments();this.skipNextInput=true;refreshAfterComposition(el,()=>!this.inactive&&!this.disabled&&!this.composing);queueMicrotask(()=>{this.skipNextInput=false;});this.finishComposition();});
  listen(el,'beforeinput',event=>{const input=event as InputEvent;if(this.composing||input.isComposing)return;this.beforeSelection=recordSelection(el)||undefined;this.inputType=input.inputType;if(['historyUndo','historyRedo'].includes(input.inputType)){event.preventDefault();this.travel(input.inputType==='historyRedo');}else if(['insertParagraph','insertLineBreak'].includes(input.inputType)){event.preventDefault();if(!this.editMarkdown(input.inputType==='insertLineBreak'?'break':'enter'))this.insert('\n');}});
  listen(el,'paste',event=>{const paste=event as ClipboardEvent;if(this.composing)return;const files=Array.from(paste.clipboardData?.files??[]);if(files.length){event.preventDefault();void this.receiveFiles(files);return;}event.preventDefault();const text=paste.clipboardData?.getData('text/plain');if(!text)return;const url=this.takePlainPaste()?null:plainUrlText(text);if(url){this.insertUrlWithAutoTitle(url);return;}const clean=text.split('\0').join('').replace(/\r\n?/g,'\n');const demoted=demoteRecordBlockHeadings(clean);this.insert(demoted.text);if(demoted.demoted>0)new Notice('已自动将粘贴内容中的 1–3 级标题降为四级标题');});
  listen(el,'dragover',event=>{const drag=event as DragEvent;if(!Array.from(drag.dataTransfer?.types??[]).includes('Files'))return;event.preventDefault();if(drag.dataTransfer)drag.dataTransfer.dropEffect='copy';el.classList.add('is-dropping');});
  listen(el,'dragleave',()=>el.classList.remove('is-dropping'));
  listen(el,'drop',event=>{const drop=event as DragEvent;el.classList.remove('is-dropping');if(this.composing)return;const files=Array.from(drop.dataTransfer?.files??[]);if(!files.length)return;event.preventDefault();void this.receiveFiles(files);});
  listen(el,'keydown',event=>{const press=event as KeyboardEvent;const key=press.key;if(['ArrowLeft','ArrowRight','Home','End'].includes(key)){this.lastInputType='';this.dismiss();}if((press.ctrlKey||press.metaKey)&&!press.altKey&&key.toLowerCase()==='v')this.plainPasteAt=press.shiftKey?Date.now():0;});
  listen(el,'mouseup',()=>{this.lastInputType='';this.dismiss();});
  if(!Platform.isMobile){
   this.preview=new RecordLivePreview(el,()=>recordSelection(el),selection=>restoreRecordSelection(el,selection),()=>this.composing);
   listen(el,'mousedown',event=>this.handleCheckbox(event as MouseEvent));
   listen(el,'click',event=>this.handleCheckbox(event as MouseEvent));
  }
  this.bindWindowKeys();
  this.attachmentBar=container.createDiv();this.attachmentBar.className='wb-attachment-bar';this.attachmentBar.setAttribute('role','list');this.attachmentBar.setAttribute('aria-label','待提交附件');
  this.updateEmpty();this.syncAttachments();
 }
 private handleCheckbox(event:MouseEvent){
  if(this.inactive||this.disabled||this.composing||event.button!==0||event.defaultPrevented||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return;
  const task=this.preview?.taskAt(event.target);
  if(!task)return;
  event.preventDefault();
  event.stopPropagation();
  if(event.type!=='click')return;
  const {offset,checked}=task;
  const selection=recordSelection(this.inputEl)??{anchor:offset+2,head:offset+2};
  const scroll=this.inputEl.scrollTop;
  this.dismiss();
  this.insert(checked?' ':'x',offset,offset+1,selection);
  this.inputEl.scrollTop=scroll;
 }
 private onWinKey=(event:KeyboardEvent)=>{
  const el=this.inputEl;
  if(!(event.target as Node|null)?.nodeType||!el.contains(event.target as Node)||this.composing||event.isComposing||this.disabled||this.inactive)return;
  const name=event.key.toLowerCase();const mod=(event.ctrlKey||event.metaKey)&&!event.altKey;
  if(mod&&(name==='z'||name==='y')){
   event.preventDefault();event.stopImmediatePropagation();
   const redo=name==='y'||event.shiftKey;
   if(!redo&&!this.historyIndex)this.options.onUndoWrite?.();
   else this.travel(redo);
   return;
  }
  if(mod&&event.key==='Enter'){event.preventDefault();event.stopImmediatePropagation();this.dismiss();if(!this.inactive&&!this.disabled)this.options.onSubmit();return;}
  if(!event.defaultPrevented&&!mod&&!event.altKey&&!this.completion&&['Enter','Tab'].includes(event.key)){
   const action=event.key==='Tab'?(event.shiftKey?'outdent':'indent'):(event.shiftKey?'break':'enter');
   if(this.editMarkdown(action)){event.preventDefault();event.stopImmediatePropagation();return;}
  }
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  const command=EDITOR_FORMATS.find(item=>effectiveFormatKeys(this.app,item.id,item.defaults).some(binding=>matchesHotkey(event,binding,Platform.isMacOS)));
  if(!command)return;const position=recordSelection(el);if(!position)return;
  event.preventDefault();event.stopImmediatePropagation();this.dismiss();
  const result=formatText(this.value,position,command.format);this.insert(result.text,0,this.value.length,result.selection);
 };
 private bindWindowKeys(){
  if(this.inactive)return;
  const win=this.inputEl.ownerDocument.defaultView??window;
  if(this.boundWin===win)return;
  this.boundWin?.removeEventListener('keydown',this.onWinKey,true);
  this.boundWin=win;
  win.addEventListener('keydown',this.onWinKey,true);
 }
 get value(){return this.inputEl.textContent||'';}
 set value(value:string){if(value!==this.value){this.inputEl.textContent=value;this.resetHistory();}this.updateEmpty();this.syncAttachments();}
 commitValue(value:string){this.value=value;this.resetHistory();}
 override getValue(){return this.value;}
 override setValue(value:string){this.value=value;}
 get selection(){return this.savedSelection??recordSelection(this.inputEl);}
 format(format:TextFormat){
  const selection=recordSelection(this.inputEl);if(!selection||this.composing||this.disabled)return;
  this.dismiss();const result=formatText(this.value,selection,format);this.insert(result.text,0,this.value.length,result.selection);
 }
 insertSnippet(snippet:string){
  if(this.composing||this.disabled||this.inactive)return;
  this.inputEl.focus({preventScroll:true});
  const position=recordSelection(this.inputEl)??{anchor:this.value.length,head:this.value.length};
  const start=Math.min(position.anchor,position.head);const end=Math.max(position.anchor,position.head);
  this.insert(snippet,start,end);
  this.skipNextInput=true;
  try{this.inputEl.dispatchEvent(new Event('input',{bubbles:true}));}
  finally{this.skipNextInput=false;}
 }
 append(text:string){
  if(this.composing||this.disabled||this.inactive)return;
  const end=this.value.length;
  this.insert(text,end,end);
 }
 replace(text:string){
  if(this.composing||this.disabled||this.inactive)return;
  this.insert(text,0,this.value.length);
 }
 editMarkdown(action:MarkdownAction){
  const selection=recordSelection(this.inputEl);if(!selection||this.composing||this.disabled)return false;
  const result=editRecordMarkdown(this.value,selection,action);if(!result)return false;
  this.dismiss();this.insert(result.text,0,this.value.length,result.selection);return true;
 }
 get isComposing(){return this.composing;}
 get attachmentPaths(){return [...this.attachments];}
 restoreAttachments(paths:string[]){this.attachments=paths.filter(path=>this.data.allowed(path));this.renderedChips='';this.syncAttachments();}
 readyToRender(){return this.composing?new Promise<void>(resolve=>this.compositionWaiters.push(resolve)):Promise.resolve();}
 private finishComposition(){for(const finish of this.compositionWaiters.splice(0))finish();}
 setDisabled(disabled:boolean){if(this.disabled===disabled&&this.inputEl.getAttribute('aria-disabled')===String(disabled))return;this.disabled=disabled;this.inputEl.contentEditable=disabled?'false':'plaintext-only';this.inputEl.setAttribute('aria-disabled',String(disabled));if(disabled)this.dismiss();}
 private updateEmpty(){this.preview?.changed();this.inputEl.classList.toggle('is-empty',!this.value);if(this.value.endsWith('\n')&&this.inputEl.lastChild?.nodeName!=='BR')this.inputEl.createEl('br');}
 private resetHistory(){this.history=[{text:this.value,selection:{anchor:this.value.length,head:this.value.length}}];this.historyIndex=0;this.lastInputType='';}
 private remember(){
  const previous=this.history[this.historyIndex];const selection=recordSelection(this.inputEl)||{anchor:this.value.length,head:this.value.length};if(previous.text===this.value)return;
  const now=Date.now();const merge=['insertText','deleteContentBackward','deleteContentForward'].includes(this.inputType)&&this.inputType===this.lastInputType&&now-this.lastInputAt<500&&this.beforeSelection?.anchor===previous.selection.anchor&&this.beforeSelection.head===previous.selection.head;
  if(!merge){previous.selection=this.beforeSelection||previous.selection;this.history.splice(this.historyIndex+1);this.history.push({text:this.value,selection});if(this.history.length>100)this.history.shift();this.historyIndex=this.history.length-1;}
  else this.history[this.historyIndex]={text:this.value,selection};
  this.lastInputType=this.inputType;this.lastInputAt=now;this.inputType='';this.beforeSelection=undefined;
 }
 private travel(redo:boolean){
  const next=this.historyIndex+(redo?1:-1);if(next<0||next>=this.history.length)return;
  this.dismiss();this.historyIndex=next;const snapshot=this.history[next];this.inputEl.textContent=snapshot.text;restoreRecordSelection(this.inputEl,snapshot.selection);this.lastInputType='';this.options.onChange(this.value);this.updateEmpty();this.syncAttachments();
 }
 private dismiss(){this.request++;this.completion=undefined;this.close();}
 beforeRender(){
  this.savedSelection=this.inputEl.ownerDocument.activeElement===this.inputEl?recordSelection(this.inputEl)||undefined:undefined;this.dismiss();
 }
 mount(container:HTMLElement){container.appendChild(this.inputEl);container.appendChild(this.attachmentBar);this.bindWindowKeys();this.preview?.bind();}
 restoreFocus(){if(this.savedSelection){restoreRecordSelection(this.inputEl,this.savedSelection);this.inputEl.focus({preventScroll:true});this.savedSelection=undefined;}}
 destroy(){this.inactive=true;this.preview?.destroy();this.suggestCache=undefined;this.finishComposition();this.dismiss();this.boundWin?.removeEventListener('keydown',this.onWinKey,true);this.boundWin=undefined;for(const cleanup of this.cleanups)cleanup();this.inputEl.remove();this.attachmentBar.remove();}
 receiveFiles(files:File[]){
  const handler=this.options.onPasteFiles;if(!handler||this.inactive||this.disabled)return;
  void handler(files).then(text=>{if(!text||this.inactive||this.disabled)return;this.insert(text);for(const embed of text.split('\n')){const match=/^!\[\[(.+)\]\]$/.exec(embed.trim());if(match&&!this.attachments.includes(match[1]))this.attachments.push(match[1]);}this.syncAttachments();}).catch(error=>new Notice(errorText(error)));
 }
 private syncAttachments(){
  this.attachments=this.attachments.filter(path=>this.value.includes(embedAttachment(path)));
  const signature=this.attachments.join('\n');if(signature===this.renderedChips)return;
  this.renderedChips=signature;renderAttachmentChips(this.attachmentBar,this.attachments,this.app,path=>this.removeAttachment(path));
 }
 private removeAttachment(path:string){
  if(this.disabled||this.inactive)return;
  const embed=embedAttachment(path);const index=this.value.indexOf(embed);
  if(index>=0)this.insert('',index,index+embed.length);
  this.attachments=this.attachments.filter(item=>item!==path);this.syncAttachments();
 }
 private insert(text:string,start?:number,end?:number,selection?:RecordSelection){
  if(this.disabled||this.inactive)return;
  const position=recordSelection(this.inputEl);if(start===undefined){if(!position)return;start=Math.min(position.anchor,position.head);end=Math.max(position.anchor,position.head);}
  this.inputEl.focus({preventScroll:true});
  const to=end??start;
  this.beforeSelection=selection&&position?position:{anchor:start,head:to};this.inputType='replacement';this.inserting=true;
  const before=this.value;
  const next=before.slice(0,start)+text+before.slice(to);
  try{
   this.inputEl.textContent=next;
   if(next.endsWith('\n'))this.inputEl.createEl('br');
   restoreRecordSelection(this.inputEl,selection??{anchor:start+text.length,head:start+text.length});
  }finally{this.inserting=false;}
  this.remember();this.options.onChange(this.value);this.updateEmpty();this.syncAttachments();
 }
 private takePlainPaste(){
  const plain=this.plainPasteAt>0&&Date.now()-this.plainPasteAt<800;
  this.plainPasteAt=0;return plain;
 }
 private insertUrlWithAutoTitle(url:string){
  const position=recordSelection(this.inputEl);
  if(!position){this.insert(url);return;}
  const start=Math.min(position.anchor,position.head);
  const end=Math.max(position.anchor,position.head);
  const selected=end>start?this.value.slice(start,end).trim():'';
  if(selected&&!plainUrlText(selected)){
   this.insert(markdownLink(selected,url),start,end);
   return;
  }
  this.insert(url);
  if(this.data.settings.autoFetchLinkTitle&&isAutoFetchSafeUrl(url))void this.applyLinkTitle(start,start+url.length,url);
 }
 private async applyLinkTitle(start:number,end:number,url:string){
  const title=await fetchLinkTitle(url);
  if(!title||this.inactive||this.disabled||!this.inputEl.isConnected||this.composing)return;
  if(this.value.slice(start,end)!==url)return;
  this.dismiss();
  const link=markdownLink(title,url);const delta=link.length-url.length;
  const focused=this.inputEl.ownerDocument.activeElement===this.inputEl;
  const selection=focused?recordSelection(this.inputEl):undefined;
  if(selection){
   const lo=Math.min(selection.anchor,selection.head),hi=Math.max(selection.anchor,selection.head);
   if(lo<end&&hi>start)return;
   const shift=(offset:number)=>offset<=start?offset:offset>=end?offset+delta:undefined;
   const anchor=shift(selection.anchor),head=shift(selection.head);
   if(anchor===undefined||head===undefined)return;
   this.insert(link,start,end,{anchor,head});
   return;
  }
  const text=this.value;
  this.beforeSelection={anchor:start,head:end};
  this.inputType='replacement';
  this.inputEl.textContent=text.slice(0,start)+link+text.slice(end);
  this.remember();this.options.onChange(this.value);this.updateEmpty();this.syncAttachments();
 }
 protected override async getSuggestions(_query:string):Promise<RecordSuggestion[]>{
  const request=++this.request;const text=this.value;const selection=recordSelection(this.inputEl);
  const token=selection&&recordCompletion(text,selection.anchor,selection.head);this.completion=undefined;
  if(this.inactive||this.disabled||this.composing||!token||!this.inputEl.isConnected)return [];
  const valid=()=>request===this.request&&!this.inactive&&!this.composing&&this.inputEl.isConnected&&this.value===text;
  try{
   if(token.kind==='quick'){
    await this.data.ensureLinkCandidates();
    const result=quickLinkSuggestions(this.data.settings.recordLinks,token.query,{allowed:path=>this.data.allowed(path),exists:path=>!!this.app.vault.getFileByPath(path),sanitize:(value,path)=>this.data.sanitize(value,path),shortest:path=>this.data.shortestLink(path)},this.limit);
    if(result.length){this.completion={token,text};return result;}
    if(!this.data.settings.recordLinks.length&&!token.query.trim()){
     this.completion={token,text};
     return [{kind:'quick',path:'',label:'尚未配置快捷双链',value:''}];
    }
    return [];
   }
   await this.data.ensureLinkCandidates();if(!valid())return [];
   const treeVer=this.data.treeVersion;
   const contentVer=this.data.contentVersion;
   const policyVer=this.data.policyVersion;
   const hasCand=this.data.hasLinkCandidates();
   let suggestions:RecordSuggestion[];
   if(this.suggestCache&&this.suggestCache.kind===token.kind&&this.suggestCache.treeVer===treeVer&&this.suggestCache.contentVer===contentVer&&this.suggestCache.policyVer===policyVer&&this.suggestCache.hasCand===hasCand){
    suggestions=this.suggestCache.items;
   }else{
    const entries=await this.data.list();if(!valid())return [];
    suggestions=[];const tags=new Set<string>();
    for(const entry of entries){
     if(!this.data.allowed(entry.path)||!/\.md$/i.test(entry.path))continue;
     const file=this.app.vault.getFileByPath(entry.path);if(!file||!this.data.allowed(entry.path))continue;
     const cache=this.app.metadataCache.getFileCache(file);if(!this.data.allowed(entry.path))continue;
     if(token.kind==='link'){
      const path=entry.path.replace(/\.md$/i,'');if(/[[\]#^|\r\n]/.test(path))continue;
      const label=path.split('/').at(-1)!;const target=this.data.shortestLink(entry.path);suggestions.push({kind:'link',path:entry.path,label,value:'[['+target+']]'});
      const frontmatter:Record<string,unknown>|undefined=cache?.frontmatter;const raw=frontmatter?.aliases;const aliases:unknown[]=Array.isArray(raw)?raw:typeof raw==='string'?[raw]:[];
      for(const alias of aliases)if(typeof alias==='string'&&alias.trim()&&!/[[\]|\r\n]/.test(alias)&&this.data.sanitize(alias,entry.path).text===alias)suggestions.push({kind:'link',path:entry.path,label:alias,alias,value:'[['+target+'|'+alias+']]'});
     }else if(cache)for(const tag of getAllTags(cache)||[]){if(!/^#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*$/u.test(tag)||tags.has(tag)||this.data.sanitize(tag,entry.path).text!==tag)continue;tags.add(tag);suggestions.push({kind:'tag',path:entry.path,label:tag,value:tag});}
    }
    if(!valid())return [];
    if(treeVer===this.data.treeVersion&&contentVer===this.data.contentVersion&&policyVer===this.data.policyVersion&&hasCand===this.data.hasLinkCandidates()){
     this.suggestCache={kind:token.kind,treeVer,contentVer,policyVer,hasCand,items:suggestions};
    }
   }
   const fuzzy=prepareFuzzySearch(token.query.trim());
   const ranked=suggestions.filter(item=>this.data.allowed(item.path)).map(item=>({item,score:token.query.trim()?fuzzy(token.kind==='tag'?item.label.slice(1):item.alias||item.label+' '+item.path)?.score:0})).filter((row):row is {item:RecordSuggestion;score:number}=>row.score!==undefined).sort((a,b)=>b.score-a.score||a.item.label.localeCompare(b.item.label)||a.item.path.localeCompare(b.item.path));
   const result=ranked.slice(0,this.limit).map(row=>row.item);if(result.length)this.completion={token,text};return result;
  }catch{return [];}
 }
 override renderSuggestion(value:RecordSuggestion,el:HTMLElement){
  if(value.kind==='quick'&&!value.path&&!value.value){
   el.classList.add('wb-record-suggestion','is-guide');
   const title=el.createDiv();title.textContent=value.label;
   const hint=el.createEl('small');hint.textContent='前往「设置 → 记录双链」添加常用笔记';
   return;
  }
  if(!this.data.allowed(value.path)){el.textContent='来源不可用';return;}
  el.classList.add('wb-record-suggestion');const title=el.createDiv();title.textContent=value.label;
  if(value.kind!=='tag'){const path=el.createEl('small');path.textContent=value.path;}
 }
 override selectSuggestion(value:RecordSuggestion,event:MouseEvent|KeyboardEvent){
  if(event?.type==='keydown')event.preventDefault();
  const completion=this.completion;
  if(value.kind==='quick'&&!value.path&&!value.value){this.dismiss();return;}
  if(!completion||completion.text!==this.value||!this.data.allowed(value.path)||this.composing){this.dismiss();return;}
  if(value.kind==='quick'&&(!this.app.vault.getFileByPath(value.path)||!this.data.settings.recordLinks.some(link=>link.path===value.path&&link.name===value.label))){this.dismiss();return;}
  this.dismiss();this.insert(value.value,completion.token.start,completion.token.end);
 }
}
