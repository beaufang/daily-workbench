import type { StoreEntry } from './source';
export interface LinkSuggestion {path:string;label:string;alias?:string;value:string}
export interface LinkCandidateHost {
 list():Promise<StoreEntry[]>;
 allowed(path:string):boolean;
 sanitize(text:string,path:string):{text:string};
 file(path:string):unknown;
 cache(file:unknown):{frontmatter?:{aliases?:unknown}}|null;
 fuzzySearch(query:string):((text:string)=>{score:number}|null)|null;
}
function aliasList(raw:unknown):string[]{if(Array.isArray(raw))return raw.filter((item):item is string=>typeof item==='string');return typeof raw==='string'?[raw]:[];}
export async function linkCandidates(host:LinkCandidateHost,query:string,limit:number):Promise<LinkSuggestion[]>{
 const entries=await host.list();
 const names=new Map<string,number>();
 for(const entry of entries)if(/\.md$/i.test(entry.path)){const name=entry.path.split('/').pop()!;names.set(name,(names.get(name)??0)+1);}
 const shortest=(entry:string)=>{const full=entry.replace(/\.md$/i,'');const name=full.split('/').pop()!+'.md';return names.get(name)===1?full.split('/').pop()!:full;};
 const trimmed=query.trim();
 const fuzzy=trimmed?host.fuzzySearch(trimmed):null;
 const suggestions:LinkSuggestion[]=[];
 for(const entry of entries){
  if(!host.allowed(entry.path)||!/\.md$/i.test(entry.path))continue;
  const file=host.file(entry.path);if(!file||!host.allowed(entry.path))continue;
  const cache=host.cache(file);if(!host.allowed(entry.path))continue;
  const path=entry.path.replace(/\.md$/i,'');if(/[\[\]#^|\r\n]/.test(path))continue;
  const target=shortest(entry.path);
  suggestions.push({path:entry.path,label:path.split('/').at(-1)!,value:'[['+target+']]'});
  for(const alias of aliasList(cache?.frontmatter?.aliases)){
   if(!alias.trim()||/[\[\]|\r\n]/.test(alias)||host.sanitize(alias,entry.path).text!==alias)continue;
   suggestions.push({path:entry.path,label:alias,alias,value:'[['+target+'|'+alias+']]'});
  }
 }
 const scored=suggestions.filter(item=>host.allowed(item.path)).map(item=>({item,score:trimmed?(fuzzy?(fuzzy(item.alias||item.label+' '+item.path)?.score):undefined):0}));
 return scored.filter((row):row is {item:LinkSuggestion;score:number}=>row.score!==undefined)
  .sort((a,b)=>b.score-a.score||a.item.label.localeCompare(b.item.label)||a.item.path.localeCompare(b.item.path))
  .slice(0,limit).map(row=>row.item);
}
