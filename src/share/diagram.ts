import { Component, loadMermaid, MarkdownRenderer, requireApiVersion, type App } from 'obsidian';
import { sans, type Theme } from './art';

type Pele={render:(source:string,options:{fontFamily:string;imageSchemes:string[];linkSchemes:string[]})=>{svg:string}};

async function diagramSvg(source:string,doc:Document,app:App,path:string){
 if(requireApiVersion('1.15.0')){
  await loadMermaid();
  const pele=(window as Window&{pele?:Pele}).pele;
  if(!pele)throw Error('Pele unavailable');
  return pele.render(source,{fontFamily:sans,imageSchemes:[],linkSchemes:[]}).svg;
 }
 const component=new Component();
 const host=doc.defaultView!.createDiv();
 component.load();
 try{
  const fence='~'.repeat(Math.max(3,...Array.from(source.matchAll(/~+/g),m=>m[0].length+1)));
  await MarkdownRenderer.render(app,fence+'mermaid\n'+source+'\n'+fence,host,path,component);
  const svg=host.querySelector('.mermaid svg');
  if(!svg||svg.querySelector('.error-icon,.error-text'))throw Error('Mermaid unavailable');
  return new XMLSerializer().serializeToString(svg);
 }finally{component.unload();host.remove();}
}

async function rasterize(svg:string,doc:Document,theme:Theme){
 const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
 if(root.localName!=='svg'||root.querySelector('image,script,iframe,object,embed'))throw Error('Unsupported diagram');
 const [,,width,height]=(root.getAttribute('viewBox')??'').split(/[\s,]+/).map(Number);
 if(!(width>0&&height>0&&Number.isFinite(width+height)))throw Error('Invalid diagram size');
 const scale=Math.min(3.5,1396/width,1800/height);
 const canvas=doc.defaultView!.createEl('canvas');
 canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 root.setAttribute('width',String(canvas.width));root.setAttribute('height',String(canvas.height));
 const colors={bg:theme.paper,fg:theme.ink,muted:theme.muted,line:theme.ink,surface:theme.codeBg,
  'surface-alt':theme.wash,border:theme.accent,accent:theme.accent};
 for(const [key,color] of Object.entries(colors))root.style.setProperty('--pele-'+key,color);
 const img=doc.defaultView!.createEl('img');
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(root));
 await img.decode();
 const ctx=canvas.getContext('2d')!;
 ctx.drawImage(img,0,0,canvas.width,canvas.height);
 ctx.getImageData(0,0,1,1);
 return canvas;
}

export async function renderDiagrams(sources:string[],theme:Theme,doc:Document,app:App,path:string,cancelled:()=>boolean){
 const images=new Map<string,HTMLCanvasElement>();
 let pixels=0;
 for(const source of new Set(sources)){
  if(cancelled()||pixels>=12_000_000)break;
  if(!source.trim()||source.length>50_000)continue;
  try{
   const svg=await diagramSvg(source,doc,app,path);
   if(cancelled())break;
   const canvas=await rasterize(svg,doc,theme);
   pixels+=canvas.width*canvas.height;
   images.set(source,canvas);
  }catch{continue;}
 }
 return images;
}
