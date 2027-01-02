import type { Target } from './settings';
import { internalLinkLabel, recordLinkTarget } from './record-render';
import { normalizeTag, textTagSpans } from './markdown-tokens';
import { findHighlightSpans, parseRecordQuery } from './record-search';

export interface RenderedLink { target:Target; unresolved?:boolean }
type OpenTag=(tag:string,shift:boolean)=>void;
export function hardenRendered(content:HTMLElement,resolve:(raw:string,sourcePath:string)=>Target|RenderedLink|null,sourcePath:string,options:{tags?:boolean;openTag?:OpenTag;open?:(target:Target)=>void;create?:(target:Target)=>void;decorateUnresolved?:(anchor:HTMLAnchorElement,target:Target)=>void;tabbableLinks?:boolean}={}){
 const doc=content.ownerDocument;
 for(const el of Array.from(content.querySelectorAll<HTMLElement>('img,picture,source,track,audio,video,iframe,object,embed,canvas,form,select,textarea,button,input,script,style,link,meta,.internal-embed,.markdown-embed,.file-embed'))){
  if(el.instanceOf(HTMLInputElement)&&el.classList.contains('task-list-item-checkbox')){const clone=doc.defaultView!.createEl('input');clone.type='checkbox';clone.className=el.className;clone.checked=el.checked;clone.disabled=true;clone.tabIndex=-1;el.replaceWith(clone);continue;}
  el.remove();
 }
 for(const el of Array.from(content.querySelectorAll<HTMLElement>('*'))){el.removeAttribute('style');el.removeAttribute('srcdoc');el.removeAttribute('title');for(const name of Array.from(el.getAttributeNames()))if(/^on/i.test(name))el.removeAttribute(name);}
 for(const anchor of Array.from(content.querySelectorAll<HTMLAnchorElement>('a'))){
  if(options.tags&&anchor.classList.contains('tag')){
   const tag=normalizeTag(anchor.textContent);
   if(tag){bindTag(anchor,tag,options.openTag);continue;}
   anchor.replaceWith(doc.createTextNode(anchor.textContent||''));
   continue;
  }
  const rawHref=anchor.getAttribute('data-href')||anchor.getAttribute('href')||'';
  const internal=anchor.classList.contains('internal-link');
  let unresolved=false;
  const target=recordLinkTarget(rawHref,internal,raw=>{
   const resolved=resolve(raw,sourcePath);
   if(!resolved)return null;
   if('target' in resolved){unresolved=!!resolved.unresolved;return resolved.target;}
   return resolved;
  });
  if(target){
   if(target.kind!=='url')anchor.textContent=internalLinkLabel(rawHref,anchor.textContent||'',target.path,target.heading);
   anchor.classList.add('wb-record-link');
   anchor.classList.toggle('is-unresolved',unresolved);
   if(unresolved)options.decorateUnresolved?.(anchor,target);
   anchor.addEventListener('click',event=>{
    event.preventDefault();event.stopPropagation();
    if(unresolved&&options.create)options.create(target);
    else options.open?.(target);
   });
  }
  else anchor.replaceWith(doc.createTextNode(anchor.textContent||''));
 }
 if(options.tags)markTags(content,options.openTag);
 if(options.tabbableLinks===false)for(const anchor of Array.from(content.querySelectorAll<HTMLAnchorElement>('a')))anchor.tabIndex=-1;
 return content;
}

function bindTag(anchor:HTMLAnchorElement,tag:string,openTag?:OpenTag){
 anchor.classList.add('tag');anchor.setAttribute('href',tag);
 if(openTag)anchor.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openTag(tag,event.shiftKey);});
}
function markTags(content:HTMLElement,openTag?:OpenTag){
 const doc=content.ownerDocument;
 const walker=doc.createTreeWalker(content,NodeFilter.SHOW_TEXT);const nodes:Text[]=[];
 while(walker.nextNode()){const node=walker.currentNode as Text;if(!node.data.includes('#'))continue;const parent=node.parentElement;if(!parent||parent.closest('a,code,pre'))continue;nodes.push(node);}
 for(const node of nodes){
  const text=node.data;
  const matches=textTagSpans(text);
  if(!matches.length)continue;
  const fragment=doc.defaultView!.createFragment();let offset=0;
  for(const match of matches){
   fragment.append(text.slice(offset,match.start));
   const tag=fragment.createEl('a',{text:match.text});bindTag(tag,match.tag,openTag);
   offset=match.end;
  }
  fragment.append(text.slice(offset));
  node.replaceWith(fragment);
 }
}

const SEPARATORS='·、，,；;：:|/';
export function hitPosition(data:string,needle:string,from=0):number{
 const lower=data.toLocaleLowerCase();
 return lower.length===data.length?lower.indexOf(needle,from):-1;
}
export function markHits(content:HTMLElement,query:string){
 const terms=parseRecordQuery(query).include;if(!terms.length)return;
 const doc=content.ownerDocument;
 const walker=doc.createTreeWalker(content,NodeFilter.SHOW_TEXT);const nodes:{node:Text;spans:{start:number;end:number}[]}[]=[];
 while(walker.nextNode()){
  const node=walker.currentNode as Text;if(!node.data.trim())continue;
  const parent=node.parentElement;if(!parent||parent.closest('a,code,pre,mark,.tag'))continue;
  const spans=findHighlightSpans(node.data,terms);
  if(!spans.length)continue;
  nodes.push({node,spans});
 }
 for(const {node,spans} of nodes){
  const text=node.data;
  let index=0;const fragment=doc.defaultView!.createFragment();
  for(const span of spans){
   if(span.start>index)fragment.append(text.slice(index,span.start));
   fragment.createEl('mark',{cls:'wb-hit',text:text.slice(span.start,span.end)});
   index=span.end;
  }
  if(index<text.length)fragment.append(text.slice(index));
  node.replaceWith(fragment);
 }
}
export function inlinePreview(rendered:HTMLElement):DocumentFragment{
 const doc=rendered.ownerDocument;
 const fragment=doc.defaultView!.createFragment();
 const first=rendered.querySelector('p,li')||rendered;
 const nodes:Node[]=[];
 let trimNext=false;
 const tail=()=>{for(let index=nodes.length-1;index>=0;index--){const node=nodes[index];if(node.nodeType!==3)return '';const text=node.textContent??'';if(!text)continue;return text;}return '';};
 for(const node of Array.from(first.childNodes)){
  if(node.nodeType===3){
   let text=(node.textContent??'').replace(/\s*\n\s*/g,' ').replace(/[ \t]{2,}/g,' ');
   if(trimNext){text=text.replace(/^\s+/,'');trimNext=false;}
   node.textContent=text;
  }
  if(node.nodeType===1&&(node as HTMLElement).tagName==='BR'){
   const before=tail().trim();
   if(before&&!SEPARATORS.includes(before.slice(-1))){
    const last=nodes[nodes.length-1];if(last&&last.nodeType===3)last.textContent=(last.textContent??'').replace(/\s+$/,'');
    nodes.push(doc.createTextNode(' · '));
   }
   trimNext=true;
   continue;
  }
  nodes.push(node);
  if(node.nodeType!==3)trimNext=false;
 }
 for(const node of nodes)if(node.nodeType===3)node.textContent=(node.textContent??'').replace(/(?:·\s*){2,}/g,'· ');
 fragment.append(...nodes);
 return fragment;
}
