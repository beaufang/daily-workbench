import { Component, Notice, setTooltip, TFile, type App } from 'obsidian';
import type { HomeDataService } from '../data-service';
import type { MessageKey } from '../i18n';
import type HomePlugin from '../main';
import { extractImageEmbeds, IMAGE_TOKEN_PATTERN } from '../record-render';
import { renderMarkdown } from '../markdown-render';
import { recordMetrics } from '../record-studio-state';
import { hardenRendered } from '../render-safe';
import type { Target } from '../settings';
import { render } from 'preact';
import { Icon } from './modal';
import { runAction, errorText, node } from './dom';
import type { RecordInput } from './record-input';

export interface PreviewHost {
 app:App;
 data:HomeDataService;
 openTarget(target:Target):Promise<void>;
 openOrCreateLink?(target:Target,sourcePath:string):Promise<void>;
 t?(key:MessageKey):string;
}

export interface FormatToolbarOptions {
 quickInsert?:boolean;
 className?:string;
 onAction?:()=>void;
}

interface FormatProps extends FormatToolbarOptions {input:RecordInput}

function FormatGroups({input,quickInsert,onAction}:FormatProps){
 const action=(label:string,icon:string,run:()=>void,key:string)=>
  <button type="button" class="wb-icon-button" aria-label={label} data-wb-focus={key} ref={el=>{if(el)setTooltip(el,label);}}
   onMouseDown={e=>e.preventDefault()} onClick={()=>runAction(()=>{run();onAction?.();})}><Icon name={icon}/></button>;
 return <>
  <div class="wb-longform-group">
   {action('加粗','bold',()=>input.format({kind:'wrap',marker:'**'}),'fmt-bold')}
   {action('斜体','italic',()=>input.format({kind:'wrap',marker:'*'}),'fmt-italic')}
   {action('高亮','highlighter',()=>input.format({kind:'wrap',marker:'=='}),'fmt-highlight')}
   {action('行内代码','code',()=>input.format({kind:'wrap',marker:'`'}),'fmt-code')}
   {action('链接','link',()=>input.format({kind:'link'}),'fmt-link')}
  </div>
  <div class="wb-longform-group">
   {action('小节标题（四级）','heading-4',()=>input.editMarkdown('heading4'),'fmt-heading4')}
   {action('引用','quote',()=>input.editMarkdown('quote'),'fmt-quote')}
   {action('代码块','code-2',()=>input.editMarkdown('codeblock'),'fmt-codeblock')}
   {action('无序列表','list',()=>input.editMarkdown('bullet'),'fmt-bullet')}
   {action('编号列表','list-ordered',()=>input.editMarkdown('ordered'),'fmt-ordered')}
   {action('任务项','list-todo',()=>input.editMarkdown('task'),'fmt-task')}
  </div>
  {quickInsert&&<div class="wb-longform-group">
   {action('插入 #标签','hash',()=>input.insertSnippet('#'),'fmt-tag')}
   {action('插入 [[双链]]','link-2',()=>input.insertSnippet('[['),'fmt-wikilink')}
   {action('插入 @快捷双链','at-sign',()=>input.insertSnippet('@'),'fmt-quicklink')}
  </div>}
 </>;
}

export function FormatToolbar(props:FormatProps){
 return <div class={'wb-longform-tools'+(props.className?' '+props.className:'')} role="toolbar" aria-label="正文格式">
  <FormatGroups {...props}/>
 </div>;
}

export function renderFormatToolbar(parent:HTMLElement,input:RecordInput,options:FormatToolbarOptions={}){
 const tools=node('div',parent,'wb-longform-tools'+(options.className?' '+options.className:''));
 tools.setAttribute('role','toolbar');tools.setAttribute('aria-label','正文格式');
 render(<FormatGroups input={input} {...options}/>,tools);
 return tools;
}

export function formatMetricsLabel(text:string):string {
 const {chars,paragraphs}=recordMetrics(text);
 if(!chars)return '0 字';
 return chars+' 字 · '+paragraphs+' 段';
}

export function syncPrivacyButton(el:HTMLButtonElement,enabled:boolean,plugin:HomePlugin){
 render(<Icon name={enabled?'eye-off':'eye'}/>,el);
 const label=enabled?plugin.t('recordPrivacyOff'):plugin.t('recordPrivacyOn');
 el.setAttribute('aria-pressed',String(enabled));
 el.setAttribute('aria-label',label);
 el.classList.toggle('is-active',enabled);
 setTooltip(el,label);
}

function previewImageNode(plugin:PreviewHost,raw:string,sourcePath:string):HTMLElement|null {
 const link=raw.split('#')[0].trim();if(!link)return null;
 const file=plugin.app.metadataCache.getFirstLinkpathDest(link,sourcePath);
 if(!(file instanceof TFile)||!plugin.data.allowed(file.path))return null;
 const image=createEl('img');
 image.className='wb-record-image';
 image.src=plugin.app.vault.getResourcePath(file);
 image.alt=file.name;
 image.draggable=false;
 image.loading='lazy';
 image.addEventListener('click',event=>{
  event.preventDefault();
  event.stopPropagation();
  void plugin.openTarget({kind:'note',path:file.path}).catch(error=>new Notice(errorText(error)));
 });
 return image;
}

function insertPreviewImages(plugin:PreviewHost,content:HTMLElement,images:string[],sourcePath:string){
 if(!images.length)return;
 const walker=content.ownerDocument.createTreeWalker(content,NodeFilter.SHOW_TEXT);
 const hits:Text[]=[];
 for(let current=walker.nextNode() as Text|null;current;current=walker.nextNode() as Text|null){
  if(/\uE000\d+\uE001/.test(current.data))hits.push(current);
 }
 for(const current of hits){
  const data=current.data;
  IMAGE_TOKEN_PATTERN.lastIndex=0;
  if(!IMAGE_TOKEN_PATTERN.test(data))continue;
  const fragment=createFragment();
  let cursor=0;
  let match:RegExpExecArray|null;
  IMAGE_TOKEN_PATTERN.lastIndex=0;
  while((match=IMAGE_TOKEN_PATTERN.exec(data))){
   if(match.index>cursor)fragment.append(data.slice(cursor,match.index));
   const raw=images[+match[1]];
   const image=raw===undefined?null:previewImageNode(plugin,raw,sourcePath);
   if(image)fragment.append(image);
   cursor=IMAGE_TOKEN_PATTERN.lastIndex;
  }
  if(cursor<data.length)fragment.append(data.slice(cursor));
  current.replaceWith(fragment);
 }
}

export { bindRecordPrivacy, maskPrivacyToast, type BindPrivacyOptions, type RecordPrivacyHost } from './record-privacy';

export async function renderMarkdownPreview(plugin:PreviewHost,host:HTMLElement,text:string,sourcePath:string,component:Component):Promise<void> {
 host.replaceChildren();
 const clean=text.trim();
 if(!clean){
  node('p',host,'wb-studio-preview-empty','暂无内容，切换到编辑模式输入后即可在此实时预览。');
  return;
 }
 const body=node('div',host,'wb-record-text wb-studio-preview-body');
 const extracted=extractImageEmbeds(text);
 try{
  await plugin.data.ensureLinkCandidates().catch(()=>undefined);
  await renderMarkdown(plugin.app,extracted.text,body,sourcePath,component);
  hardenRendered(body,(raw,from)=>plugin.data.resolveInteractiveLink(raw,from),sourcePath,{
   tags:false,
   open:target=>{void plugin.openTarget(target).catch(error=>new Notice(errorText(error)));},
   create:target=>{void (plugin.openOrCreateLink?plugin.openOrCreateLink(target,sourcePath):plugin.openTarget(target)).catch(error=>new Notice(errorText(error)));},
   decorateUnresolved:(anchor,target)=>{if(plugin.t)setTooltip(anchor,plugin.t('unresolvedLinkCreate').replace('{name}',target.path.replace(/\.md$/i,'')));},
   tabbableLinks:false,
  });
  insertPreviewImages(plugin,body,extracted.images,sourcePath);
 }catch{
  body.textContent=text;
 }
}
