import type { HomeDataService } from './data-service';
import { fenceClose, fenceOpen, markdownLines } from './markdown';
import { listReviewNotes } from './record-topics';
import { SourceError } from './source';

export interface NoteHighlight {
 path:string;
 line:number;
 offset:number;
 text:string;
}

export function scanNoteHighlights(text:string,path:string):NoteHighlight[] {
 const lines=markdownLines(text);
 const blank=(part:string)=>part.replace(/[^\r\n]/g,' ');
 let quotedFence:ReturnType<typeof fenceOpen>=null;
 const prose=lines.map(line=>{
  const raw=text.slice(line.start,line.end);
  if(!line.active){quotedFence=null;return blank(raw);}
  const quoted=line.text.replace(/^(?: {0,3}>[ \t]?)+/,'');
  if(quoted===line.text){quotedFence=null;return raw;}
  if(quotedFence){
   if(fenceClose(quoted,quotedFence))quotedFence=null;
   return blank(raw);
  }
  quotedFence=fenceOpen(quoted);
  return quotedFence?blank(raw):raw;
 }).join('');
 const tokens=/\\[\\=]|(?<!\x60)(\x60+)(?!\x60)(?:(?!\r?\n[ \t]*\r?\n)[\s\S])*?(?<!\x60)\1(?!\x60)|<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)|<(?<code>pre|code)\b[^>]*>[\s\S]*?<\/\k<code>>|<\/?[a-z][^>\r\n]*>|!?\[\[[^\]\r\n]+\]\]|\]\([^\r\n)]*\)/gi;
 const highlights:NoteHighlight[]=[];
 const masked=prose.replace(tokens,part=>part.replace(/[^\r\n]/g,'\0'));
 const matches=masked.matchAll(/(?<![=])==(?!=)(?=\S)((?:(?!==|\r?\n[ \t]*\r?\n)[\s\S])+?)(?<=\S)==(?!=)/g);
 let line=0;
 for(const match of matches){
  const offset=match.index;
  while(lines[line+1]&&lines[line+1].start<=offset)line++;
  const excerpt=prose.slice(offset+2,offset+match[0].length-2).replace(/<!--[\s\S]*?-->|%%[\s\S]*?%%/g,'').replace(/\r?\n(?: {0,3}>[ \t]?)+/g,'\n').trim();
  if(excerpt)highlights.push({path,line,offset,text:excerpt});
 }
 return highlights;
}

function takeRandom<T>(pool:T[],random:()=>number):T {
 const index=Math.floor(random()*pool.length);
 const chosen=pool[index];
 pool[index]=pool[pool.length-1];
 pool.pop();
 return chosen;
}

export async function sampleNoteHighlights(data:HomeDataService,folders:readonly string[],previous:readonly NoteHighlight[],signal?:AbortSignal,random=Math.random):Promise<NoteHighlight[]> {
 const batchSize=3;
 const {entries,failed}=await listReviewNotes(data,folders);
 const recent=new Map<string,Set<number>>();
 for(const item of previous){
  const offsets=recent.get(item.path)??new Set<number>();
  offsets.add(item.offset);recent.set(item.path,offsets);
 }
 const picked:NoteHighlight[]=[];
 const spare:NoteHighlight[]=[];
 const repeats:NoteHighlight[]=[];
 let unreadable=failed;
 let inspected=0;
 while(entries.length&&picked.length<batchSize&&(inspected<batchSize*2||picked.length+spare.length<batchSize)){
  signal?.throwIfAborted();
  const {path}=takeRandom(entries,random);
  inspected++;
  if(!data.allowed(path))continue;
  let text:string;
  try{text=await data.read(path);}catch{unreadable=true;continue;}
  signal?.throwIfAborted();
  if(!data.allowed(path)||!text.includes('=='))continue;
  const matches=scanNoteHighlights(text,path);
  let pickedFromNote=false;
  while(matches.length&&(!pickedFromNote||spare.length<batchSize-1)){
   const item=takeRandom(matches,random);
   if(!data.sanitize(item.text,path).text.trim())continue;
   if(recent.get(path)?.has(item.offset)){
    if(repeats.length<batchSize)repeats.push(item);
   }else if(pickedFromNote)spare.push(item);
   else{picked.push(item);pickedFromNote=true;}
  }
 }
 signal?.throwIfAborted();
 if(!picked.length&&!repeats.length&&unreadable)throw new SourceError();
 return [...picked,...spare,...repeats].filter(item=>data.allowed(item.path)).slice(0,batchSize);
}
