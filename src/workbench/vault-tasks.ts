import type { HomeDataService } from '../data-service';
import { markdownLines } from '../markdown';
import { normalizePath, SourceError } from '../source';

export interface VaultTaskEntry {
 path:string;
 line:number;
 raw:string;
 text:string;
 state:'pending'|'doing';
 heading:string;
}

export interface VaultTaskSnapshot {
 items:VaultTaskEntry[];
 truncated:boolean;
}

function within(path:string,root:string){return path===root||path.startsWith(root+'/');}

export async function scanVaultTasks(
 data:HomeDataService,
 dailyRoot:string|undefined,
 folders:readonly string[],
 limit=150,
 excludeNote?:(path:string,text:string)=>boolean,
 isDaily?:(path:string)=>boolean
):Promise<VaultTaskSnapshot> {
 const roots=folders.map(f=>normalizePath(f)).filter((f):f is string=>!!f&&data.allowed(f));
 const entries=roots.length
  ?(await Promise.all(roots.map(root=>data.list(root).catch(()=>[])))).flat()
  :await data.list();
 const seen=new Set<string>();
 const items:VaultTaskEntry[]=[];
 let truncated=false;
 const daily=dailyRoot?normalizePath(dailyRoot):null;
 for(const entry of entries){
  if(entry.folder||!/\.md$/i.test(entry.path)||seen.has(entry.path))continue;
  seen.add(entry.path);
  if(!data.allowed(entry.path))continue;
  if(daily&&within(entry.path,daily))continue;
  if(isDaily?.(entry.path))continue;
  let text='';
  try{text=await data.read(entry.path);}catch{continue;}
  if(excludeNote?.(entry.path,text))continue;
  let heading='';
  for(const row of markdownLines(text)){
   if(row.heading){heading=row.heading.text;continue;}
   if(!row.active)continue;
   const match=row.text.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ /])\]\s+(.+?)\s*$/);
   if(!match)continue;
   items.push({
    path:entry.path,
    line:row.line,
    raw:row.text,
    text:match[2],
    state:match[1]==='/'?'doing':'pending',
    heading,
   });
   if(items.length>=limit){truncated=true;return {items,truncated};}
  }
 }
 return {items,truncated};
}

export async function completeVaultTask(data:HomeDataService,entry:VaultTaskEntry):Promise<{undo:()=>Promise<void>}> {
 if(!data.allowed(entry.path))throw new SourceError('forbidden');
 let before='',after='';
 await data.process(entry.path,text=>{
  const lines=markdownLines(text);
  const row=lines[entry.line];
  if(!row||row.text!==entry.raw)throw new SourceError('stale');
  const replaced=row.text.replace(/^(\s*(?:[-+*]|\d+[.)])\s+\[)[ /](\])/, '$1x$2');
  if(replaced===row.text)throw new SourceError('conflict');
  const ending=text.slice(row.start,row.end).match(/\r?\n$/)?.[0]||'';
  before=text;
  after=text.slice(0,row.start)+replaced+ending+text.slice(row.end);
  return after;
 });
 data.invalidate(entry.path);
 let undone=false;
 return {
  undo:async()=>{
   if(undone)throw new SourceError('conflict');
   await data.process(entry.path,text=>{
    if(text!==after)throw new SourceError('stale');
    return before;
   });
   data.invalidate(entry.path);
   undone=true;
  }
 };
}
