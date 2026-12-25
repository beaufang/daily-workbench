import { afterEach, describe, expect, it, vi } from 'vitest';
import { hardenRendered, hitPosition, markHits } from '../src/render-safe';
import type { Target } from '../src/settings';

type FakeNode=FakeText|FakeElement|FakeFragment;
interface FakeText {
 kind:'text';
 data:string;
 parentElement:FakeElement|null;
 children:FakeNode[];
 replaceWith:(fragment:FakeFragment)=>void;
}
interface FakeElement {
 kind:'element';
 tagName:string;
 className:string;
 textContent:string;
 parentElement:FakeElement|null;
 children:FakeNode[];
 ownerDocument:FakeDocument;
 attrs:Record<string,string>;
 listeners:Record<string,((event:{preventDefault:()=>void;stopPropagation:()=>void})=>void)[]>;
 classList:{add:(...names:string[])=>void;remove:(...names:string[])=>void;contains:(name:string)=>boolean;toggle:(name:string,force?:boolean)=>boolean};
 getAttribute:(name:string)=>string|null;
 setAttribute:(name:string,value:string)=>void;
 removeAttribute:(name:string)=>void;
 getAttributeNames:()=>string[];
 addEventListener:(name:string,fn:(event:{preventDefault:()=>void;stopPropagation:()=>void})=>void)=>void;
 click:()=>void;
 replaceWith:(node:FakeNode)=>void;
 querySelectorAll:(selector:string)=>FakeElement[];
 closest:(selector:string)=>FakeElement|null;
 append:(...items:(FakeNode|string)[])=>void;
 tabIndex?:number;
}
interface FakeFragment {
 createEl:(tag:string,options:{cls:string;text:string})=>FakeElement;
 kind:'fragment';
 parentElement:FakeElement|null;
 children:FakeNode[];
 append:(...items:(FakeNode|string)[])=>void;
}
interface FakeDocument {
 createElement:(tag:string)=>FakeElement;
 createTextNode:(data:string)=>FakeText;
 defaultView:{createFragment:()=>FakeFragment};
 createTreeWalker:(root:FakeElement,whatToShow:number)=>{currentNode:FakeText|null;nextNode:()=>FakeText|null};
}

function createFakeDom(){
 const makeText=(data:string,parent:FakeElement|null=null):FakeText=>{
  const node:FakeText={
   kind:'text',
   data,
   parentElement:parent,
   children:[],
   replaceWith(fragment:FakeFragment){
    if(!node.parentElement)return;
    const siblings=node.parentElement.children;
    const at=siblings.indexOf(node);
    if(at<0)return;
    for(const child of fragment.children)child.parentElement=node.parentElement;
    siblings.splice(at,1,...fragment.children);
    node.parentElement=null;
   },
  };
  return node;
 };
 const appendTo=(target:FakeNode,parent:FakeElement|null,items:(FakeNode|string)[])=>{
  for(const item of items){
   if(typeof item==='string')target.children.push(makeText(item,parent));
   else if(item.kind==='fragment'){
    for(const child of item.children){child.parentElement=parent;target.children.push(child);}
   }else{
    item.parentElement=parent;
    target.children.push(item);
   }
  }
 };
 const matchesPart=(el:FakeElement,part:string)=>{
  if(part.startsWith('.'))return el.className.split(/\s+/).includes(part.slice(1));
  return el.tagName.toLowerCase()===part.toLowerCase();
 };
 const doc:FakeDocument={
  createTextNode(data:string){return makeText(data,null);},
  createElement(tag:string){
   const attrs:Record<string,string>={};
   const listeners:Record<string,((event:{preventDefault:()=>void;stopPropagation:()=>void})=>void)[]>={};
   const classes=()=>el.className.split(/\s+/).filter(Boolean);
   const setClasses=(next:string[])=>{el.className=next.join(' ');};
   const el:FakeElement={
    kind:'element',
    tagName:tag.toLowerCase(),
    className:'',
    attrs,
    listeners,
    get textContent(){
     return el.children.map(child=>child.kind==='text'?child.data:child.kind==='element'?child.textContent:'').join('');
    },
    set textContent(value:string){
     el.children=value?[makeText(value,el)]:[];
    },
    parentElement:null,
    children:[],
    ownerDocument:doc,
    classList:{
     add(...names:string[]){const cur=new Set(classes());for(const n of names)if(n)cur.add(n);setClasses([...cur]);},
     remove(...names:string[]){const drop=new Set(names);setClasses(classes().filter(n=>!drop.has(n)));},
     contains(name:string){return classes().includes(name);},
     toggle(name:string,force?:boolean){
      const cur=new Set(classes());
      const next=force??!cur.has(name);
      if(next)cur.add(name);else cur.delete(name);
      setClasses([...cur]);
      return next;
     },
    },
    getAttribute(name:string){return Object.hasOwn(attrs,name)?attrs[name]:null;},
    setAttribute(name:string,value:string){attrs[name]=value;},
    removeAttribute(name:string){delete attrs[name];},
    getAttributeNames(){return Object.keys(attrs);},
    addEventListener(name:string,fn){(listeners[name]??=[]).push(fn);},
    click(){
     const event={preventDefault(){},stopPropagation(){}};
     for(const fn of listeners.click??[])fn(event);
    },
    replaceWith(next:FakeNode){
     if(!el.parentElement)return;
     const siblings=el.parentElement.children;
     const at=siblings.indexOf(el);
     if(at<0)return;
     next.parentElement=el.parentElement;
     siblings.splice(at,1,next);
     el.parentElement=null;
    },
    querySelectorAll(selector:string){
     const parts=selector.split(',').map(part=>part.trim()).filter(Boolean);
     const out:FakeElement[]=[];
     const walk=(node:FakeNode)=>{
      if(node.kind!=='element')return;
      if(parts.some(part=>part==='*'||matchesPart(node,part)))out.push(node);
      for(const child of node.children)walk(child);
     };
     for(const child of el.children)walk(child);
     return out;
    },
    closest(selector:string){
     const parts=selector.split(',').map(part=>part.trim()).filter(Boolean);
     let cursor:FakeElement|null=el;
     while(cursor){
      if(parts.some(part=>matchesPart(cursor!,part)))return cursor;
      cursor=cursor.parentElement;
     }
     return null;
    },
    append(...items:(FakeNode|string)[]){appendTo(el,el,items);},
   };
   return el;
  },
  defaultView:{createFragment(){
   const fragment:FakeFragment={
    kind:'fragment',
    createEl(tag,options){
     const el=doc.createElement(tag);
     el.className=options.cls;el.textContent=options.text;fragment.append(el);
     return el;
    },
    parentElement:null,
    children:[],
    append(...items:(FakeNode|string)[]){appendTo(fragment,null,items);},
   };
   return fragment;
  }},
  createTreeWalker(root:FakeElement){
   const list:FakeText[]=[];
   const visit=(node:FakeNode)=>{
    if(node.kind==='text'){list.push(node as FakeText);return;}
    for(const child of node.children)visit(child);
   };
   visit(root);
   let cursor=-1;
   return {
    get currentNode(){return cursor>=0&&cursor<list.length?list[cursor]:null;},
    nextNode(){cursor+=1;return cursor<list.length?list[cursor]:null;},
   };
  },
 };
 const collectMarks=(el:FakeElement):FakeElement[]=>{
  const out:FakeElement[]=[];
  const walk=(node:FakeNode)=>{
   if(node.kind==='element'){
    const element=node as FakeElement;
    if(element.tagName==='mark'&&element.className.split(/\s+/).includes('wb-hit'))out.push(element);
    for(const child of element.children)walk(child);
   }
  };
  walk(el);
  return out;
 };
 return {doc,collectMarks};
}

afterEach(()=>{vi.unstubAllGlobals();});

describe('搜索命中高亮 markHits',()=>{
 it('命中位于句首、句中或多次出现时均保留原文并包裹 mark.wb-hit',()=>{
  vi.stubGlobal('NodeFilter',{SHOW_TEXT:4});
  const {doc,collectMarks}=createFakeDom();
  const root=doc.createElement('div');
  const p=doc.createElement('p');
  p.append('金句：知识需要点滴积累，再记一句金句。');
  root.append(p);

  markHits(root as unknown as HTMLElement,'金句');

  expect(p.textContent).toBe('金句：知识需要点滴积累，再记一句金句。');
  expect(collectMarks(root).map(mark=>mark.textContent)).toEqual(['金句','金句']);
  expect(p.children.map(child=>child.kind==='text'?child.data:child.kind==='element'?`<${child.tagName}.${child.className}>${child.textContent}</mark>`:'')).toEqual([
   '<mark.wb-hit>金句</mark>',
   '：知识需要点滴积累，再记一句',
   '<mark.wb-hit>金句</mark>',
   '。',
  ]);
 });

 it('大小写不敏感匹配时保留原文字面大小写，且跳过链接、代码与标签内部',()=>{
  vi.stubGlobal('NodeFilter',{SHOW_TEXT:4});
  const {doc,collectMarks}=createFakeDom();
  const root=doc.createElement('div');
  const p=doc.createElement('p');
  const code=doc.createElement('code');
  code.textContent='Obsidian';
  const link=doc.createElement('a');
  link.textContent='Obsidian';
  const tag=doc.createElement('span');
  tag.className='tag';
  tag.textContent='#Obsidian';
  p.append('阅读 Obsidian 文档：',code,' ',link,' ',tag);
  root.append(p);

  markHits(root as unknown as HTMLElement,'obsidian');

  expect(p.textContent).toBe('阅读 Obsidian 文档：Obsidian Obsidian #Obsidian');
  expect(collectMarks(root).map(mark=>mark.textContent)).toEqual(['Obsidian']);
 });

 it('空白查询不改动节点，长度变化的大小写折叠安全返回未命中',()=>{
  vi.stubGlobal('NodeFilter',{SHOW_TEXT:4});
  const {doc,collectMarks}=createFakeDom();
  const root=doc.createElement('div');
  root.append('金句：原样保留');

  markHits(root as unknown as HTMLElement,'   ');

  expect(root.textContent).toBe('金句：原样保留');
  expect(collectMarks(root)).toEqual([]);
  expect(hitPosition('İtest','i')).toBe(-1);
 });
});

describe('hardenRendered 双链点击与未创建态',()=>{
 const makeAnchor=(doc:FakeDocument,href:string,text:string,cls='internal-link',dataHref=href)=>{
  const a=doc.createElement('a');
  a.className=cls;
  a.setAttribute('href',href);
  if(dataHref)a.setAttribute('data-href',dataHref);
  a.textContent=text;
  return a;
 };

 it('未创建双链保留可点锚点、标记 is-unresolved、保留别名并回调 create',()=>{
  const {doc}=createFakeDom();
  const root=doc.createElement('div');
  const unresolvedBare=makeAnchor(doc,'新想法','新想法');
  const unresolvedAlias=makeAnchor(doc,'Notes/草稿','自定义显示名');
  const resolved=makeAnchor(doc,'Notes/已存在','Notes/已存在');
  const blocked=makeAnchor(doc,'Private/秘','Private/秘');
  const external=makeAnchor(doc,'https://example.com','外链','external-link','');
  root.append(unresolvedBare,unresolvedAlias,resolved,blocked,external);

  const opened:Target[]=[];
  const created:Target[]=[];
  const decorated:string[]=[];
  hardenRendered(root as unknown as HTMLElement,raw=>{
   if(raw==='新想法')return {target:{kind:'note',path:'新想法.md'},unresolved:true};
   if(raw==='Notes/草稿')return {target:{kind:'note',path:'Notes/草稿.md'},unresolved:true};
   if(raw==='Notes/已存在')return {target:{kind:'note',path:'Notes/已存在.md'},unresolved:false};
   return null;
  },'Daily/2026-12-25.md',{
   open:target=>opened.push(target),
   create:target=>created.push(target),
   decorateUnresolved:(_anchor,target)=>decorated.push(target.path),
  });

  expect(unresolvedBare.classList.contains('wb-record-link')).toBe(true);
  expect(unresolvedBare.classList.contains('is-unresolved')).toBe(true);
  expect(unresolvedBare.textContent).toBe('新想法');
  expect(unresolvedAlias.textContent).toBe('自定义显示名');
  expect(decorated).toEqual(['新想法.md','Notes/草稿.md']);

  expect(resolved.classList.contains('wb-record-link')).toBe(true);
  expect(resolved.classList.contains('is-unresolved')).toBe(false);
  expect(resolved.textContent).toBe('已存在');

  expect(blocked.parentElement).toBeNull();
  expect(root.children.some(child=>child.kind==='text'&&child.data==='Private/秘')).toBe(true);

  expect(external.classList.contains('is-unresolved')).toBe(false);

  unresolvedBare.click();
  resolved.click();
  external.click();
  expect(created).toEqual([{kind:'note',path:'新想法.md'}]);
  expect(opened).toEqual([{kind:'note',path:'Notes/已存在.md'},{kind:'url',path:'https://example.com/'}]);
 });
});
