import { hasControlChars, normalizePath } from './source';
import type { RecordSuggestion } from './record-completion';

export interface RecordLink {name:string;path:string}
export function normalizeRecordLinks(raw:unknown):RecordLink[]{
 if(!Array.isArray(raw))return [];
 const result:RecordLink[]=[];const names=new Set<string>();
 for(const value of raw){
  if(!value||typeof value!=='object')continue;
  const entry=value as {name?:unknown;path?:unknown};
  if(typeof entry.name!=='string'||typeof entry.path!=='string')continue;
  const name=entry.name.trim();const path=normalizePath(entry.path);const key=name.toLocaleLowerCase();
  if(!name||name.length>40||hasControlChars(name)||/[@[\]]/.test(name)||!path||!/\.md$/i.test(path)||/[[\]#^|]/.test(path)||names.has(key))continue;
  names.add(key);result.push({name,path});
 }
 return result;
}
export function quickLinkSuggestions(links:RecordLink[],query:string,host:{allowed(path:string):boolean;exists(path:string):boolean;sanitize(text:string,path:string):{text:string};shortest(path:string):string},limit:number):RecordSuggestion[]{
 const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 return normalizeRecordLinks(links).filter(link=>host.allowed(link.path)&&host.exists(link.path)&&host.allowed(link.path)&&host.sanitize(link.name,link.path).text===link.name)
  .filter(link=>words.every(word=>(link.name+' '+link.path).toLocaleLowerCase().includes(word)))
  .slice(0,limit).map(link=>({kind:'quick',label:link.name,path:link.path,value:'[['+host.shortest(link.path)+']]'}));
}
