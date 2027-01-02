import type { HomeDataService } from './data-service';
import { fenceClose, fenceOpen } from './markdown';
import { normalizeTag } from './markdown-tokens';
import type { RecordEntry } from './record-service';

export interface ParsedRecordQuery {
 include:string[];
 exclude:string[];
 tags:string[];
}

export interface TextSpan {
 start:number;
 end:number;
}

const searchTextCache=new WeakMap<HomeDataService,WeakMap<RecordEntry,{text:string;path:string;policyVer:number;lower:string}>>();

export function parseRecordQuery(raw:string):ParsedRecordQuery {
 const include:string[]=[];
 const exclude:string[]=[];
 const tags:string[]=[];
 const seenInclude=new Set<string>();
 const seenExclude=new Set<string>();
 const seenTags=new Set<string>();
 const source=raw.replace(/\u3000/g,' ').trim();
 if(!source)return {include,exclude,tags};
 let i=0;
 const len=source.length;
 const pushUnique=(list:string[],seen:Set<string>,value:string)=>{
  if(!value||seen.has(value))return;
  seen.add(value);
  list.push(value);
 };
 while(i<len){
  while(i<len&&/\s/.test(source[i]))i++;
  if(i>=len)break;
  let negated=false;
  if(source[i]==='-'&&i+1<len&&!/\s/.test(source[i+1])){
   negated=true;
   i++;
  }
  let token='';
  let quoted=false;
  if(source[i]==='"'||source[i]==='“'){
   const close=source[i]==='"'?'"':'”';
   quoted=true;
   i++;
   const start=i;
   while(i<len&&source[i]!==close)i++;
   token=source.slice(start,i).trim();
   if(i<len&&source[i]===close)i++;
  }else{
   const start=i;
   while(i<len&&!/\s/.test(source[i]))i++;
   token=source.slice(start,i);
  }
  if(!token)continue;
  if(!quoted&&!negated&&token.startsWith('#')){
   const tag=normalizeTag(token);
   if(tag){
    pushUnique(tags,seenTags,tag);
    continue;
   }
  }
  const lower=token.toLocaleLowerCase();
  if(negated)pushUnique(exclude,seenExclude,lower);
  else pushUnique(include,seenInclude,lower);
 }
 return {include,exclude,tags};
}

export function searchableRecordText(record:RecordEntry,data:HomeDataService):string {
 const policyVer=data.policyVersion;
 let byRecord=searchTextCache.get(data);
 if(!byRecord){byRecord=new WeakMap();searchTextCache.set(data,byRecord);}
 const cached=byRecord.get(record);
 if(cached&&cached.text===record.text&&cached.path===record.path&&cached.policyVer===policyVer){
  return cached.lower;
 }
 const lower=data.sanitize(record.text,record.path).text.toLocaleLowerCase();
 byRecord.set(record,{text:record.text,path:record.path,policyVer,lower});
 return lower;
}

export function matchesRecordQuery(lowerText:string,query:ParsedRecordQuery):boolean {
 for(const term of query.include){
  if(!lowerText.includes(term))return false;
 }
 for(const term of query.exclude){
  if(lowerText.includes(term))return false;
 }
 return true;
}

export function findHighlightSpans(text:string,terms:readonly string[]):TextSpan[] {
 if(!text||!terms.length)return [];
 const lower=text.toLocaleLowerCase();
 if(lower.length!==text.length)return [];
 const spans:TextSpan[]=[];
 for(const term of terms){
  if(!term)continue;
  let from=0;
  let at=lower.indexOf(term,from);
  while(at>=0){
   spans.push({start:at,end:at+term.length});
   from=at+term.length;
   at=lower.indexOf(term,from);
  }
 }
 if(spans.length<=1)return spans;
 spans.sort((a,b)=>a.start-b.start||b.end-a.end);
 const merged:TextSpan[]=[spans[0]];
 for(let i=1;i<spans.length;i++){
  const next=spans[i];
  const last=merged[merged.length-1];
  if(next.start<=last.end){
   if(next.end>last.end)last.end=next.end;
  }else{
   merged.push(next);
  }
 }
 return merged;
}

export function firstHighlightSpan(text:string,terms:readonly string[]):TextSpan|null {
 if(!text||!terms.length)return null;
 const lower=text.toLocaleLowerCase();
 if(lower.length!==text.length)return null;
 let best:TextSpan|null=null;
 for(const term of terms){
  if(!term)continue;
  const at=lower.indexOf(term);
  if(at<0)continue;
  const candidate={start:at,end:at+term.length};
  if(!best||candidate.start<best.start||(candidate.start===best.start&&candidate.end>best.end)){
   best=candidate;
  }
 }
 return best;
}

export function demoteRecordBlockHeadings(text:string):{text:string;demoted:number} {
 const normalized=text.replace(/\r\n|\r/g,'\n');
 const lines=normalized.split('\n');
 let fence:{mark:string;length:number}|undefined;
 let demoted=0;
 const out=lines.map(line=>{
  if(fence){
   if(fenceClose(line,fence))fence=undefined;
   return line;
  }
  const opened=fenceOpen(line);
  if(opened){
   fence=opened;
   return line;
  }
  const match=/^( {0,3})#{1,3}(\s+.*|\s*)$/.exec(line);
  if(!match)return line;
  demoted++;
  return match[1]+'####'+match[2];
 });
 return {text:demoted?out.join('\n'):normalized,demoted};
}
