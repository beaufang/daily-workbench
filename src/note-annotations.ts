import type { HomeDataService } from './data-service';
import { fenceClose, fenceOpen, findHighlightSpans, markdownLines, maskHighlightText, splitRawLines } from './markdown';
import type { RecordEntry } from './record-service';

export const ANNOTATION_KINDS=['quote','question','disagree','action'] as const;
export type AnnotationKind=typeof ANNOTATION_KINDS[number];
export function isAnnotationKind(value:unknown):value is AnnotationKind {
 return typeof value==='string'&&(ANNOTATION_KINDS as readonly string[]).includes(value);
}
export const ANNOTATION_KIND_META:Record<AnnotationKind,{zh:string;en:string;icon:string}>={
 quote:{zh:'金句',en:'Quote',icon:'sparkles'},
 question:{zh:'疑问',en:'Question',icon:'help-circle'},
 disagree:{zh:'商榷',en:'Disagree',icon:'scale'},
 action:{zh:'待实践',en:'Action',icon:'check-square'},
};

export interface QuoteAnchorMeta {
 pre?:string;
 suf?:string;
 end?:string;
 kind?:AnnotationKind;
}

export function withQuoteKind(meta:QuoteAnchorMeta|undefined,kind:AnnotationKind|undefined):QuoteAnchorMeta|undefined {
 const next:QuoteAnchorMeta={};
 if(meta?.pre)next.pre=meta.pre;
 if(meta?.suf)next.suf=meta.suf;
 if(meta?.end)next.end=meta.end;
 if(isAnnotationKind(kind))next.kind=kind;
 return next.pre||next.suf||next.end||next.kind?next:undefined;
}

export interface NoteAnnotation {
 row:RecordEntry;
 notePath:string;
 heading?:string;
 rawLink:string;
 quote:string;
 comment:string;
 kind?:AnnotationKind;
 quoteMeta?:QuoteAnchorMeta;
}

export type AnchorConfidence='exact'|'fuzzy'|'section'|'orphaned';

export interface LocatedAnnotation {
 annotation:NoteAnnotation;
 confidence:AnchorConfidence;
 from?:number;
 to?:number;
 line?:number;
 projFrom?:number;
 projTo?:number;
}

export interface PendingNoteQuote {
 notePath:string;
 noteName:string;
 heading?:string;
 quote:string;
 kind?:AnnotationKind;
 quoteMeta?:QuoteAnchorMeta;
 from?:number;
 to?:number;
}

export interface ProjectedMarkdown {
 text:string;
 map:number[];
 endMap:number[];
}

export interface PreparedNoteSource {
 source:string;
 projected:ProjectedMarkdown;
}

export const QUOTE_MAX_LENGTH=600;
export const QUOTE_CONTEXT_LEN=24;
export const QUOTE_END_TAIL_LEN=32;
export const QUOTE_META_COMMENT_PATTERN=/(?:^|\n)[ \t]*<!--\s*wb:quote\s+([^\r\n]*?)\s*-->[ \t]*(?=\n|$)|[ \t]*<!--\s*wb:quote\s+([^\r\n]*?)\s*-->/g;
const QUOTE_META_ATTR_PATTERN=/\b(pre|suf|end|kind)="((?:\\.|[^"\\])*)"/g;

function escapeMetaValue(value:string):string {
 return value
  .replace(/\\/g,'\\\\')
  .replace(/"/g,'\\"')
  .replace(/\r/g,'\\r')
  .replace(/\n/g,'\\n')
  .replace(/--/g,'\\u002d\\u002d');
}

function unescapeMetaValue(value:string):string {
 return value.replace(/\\(u002d|r|n|"|\\)/g,(_m,code:string)=>{
  if(code==='u002d')return '-';
  if(code==='r')return '\r';
  if(code==='n')return '\n';
  return code;
 });
}

export function formatQuoteMetaComment(meta?:QuoteAnchorMeta):string {
 if(!meta)return '';
 const attrs:string[]=[];
 if(meta.pre)attrs.push('pre="'+escapeMetaValue(meta.pre)+'"');
 if(meta.suf)attrs.push('suf="'+escapeMetaValue(meta.suf)+'"');
 if(meta.end)attrs.push('end="'+escapeMetaValue(meta.end)+'"');
 if(isAnnotationKind(meta.kind))attrs.push('kind="'+meta.kind+'"');
 return attrs.length?'<!-- wb:quote '+attrs.join(' ')+' -->':'';
}

export function parseQuoteMetaComment(text:string):QuoteAnchorMeta|undefined {
 QUOTE_META_COMMENT_PATTERN.lastIndex=0;
 const match=QUOTE_META_COMMENT_PATTERN.exec(text);
 QUOTE_META_COMMENT_PATTERN.lastIndex=0;
 if(!match)return undefined;
 const rawAttrs=(match[1]??match[2]??'').trim();
 if(!rawAttrs)return undefined;
 const result:QuoteAnchorMeta={};
 QUOTE_META_ATTR_PATTERN.lastIndex=0;
 let attr:RegExpExecArray|null;
 while((attr=QUOTE_META_ATTR_PATTERN.exec(rawAttrs))){
  const key=attr[1] as keyof QuoteAnchorMeta;
  const val=unescapeMetaValue(attr[2]);
  if(key==='kind'){
   if(isAnnotationKind(val))result.kind=val;
  }else if(val)result[key]=val;
 }
 QUOTE_META_ATTR_PATTERN.lastIndex=0;
 return result.pre||result.suf||result.end||result.kind?result:undefined;
}

function highlightMarkerIndices(text:string):Set<number> {
 const drop=new Set<number>();
 const lines=splitRawLines(text);
 let offset=0;
 let fence:ReturnType<typeof fenceOpen>=null;
 const segments:{start:number;raw:string}[]=[];
 for(const rawLine of lines){
  const line=rawLine.replace(/\r?\n$/,'');
  if(fence){
   if(fenceClose(line,fence))fence=null;
  }else{
   const opened=fenceOpen(line);
   if(opened)fence=opened;
   else segments.push({start:offset,raw:rawLine});
  }
  offset+=rawLine.length;
 }
 for(const seg of segments){
  const masked=maskHighlightText(seg.raw);
  for(const span of findHighlightSpans(masked)){
   const openAt=seg.start+span.open;
   const closeAt=seg.start+span.close;
   drop.add(openAt);drop.add(openAt+1);
   drop.add(closeAt);drop.add(closeAt+1);
  }
 }
 return drop;
}

export function stripHighlightMarks(text:string):string {
 if(!text.includes('=='))return text;
 const drop=highlightMarkerIndices(text);
 if(!drop.size)return text;
 let out='';
 for(let i=0;i<text.length;i++){
  if(!drop.has(i))out+=text[i];
 }
 return out;
}

function sliceSafeCodePoint(text:string,limit:number):string {
 if(text.length<=limit)return text;
 let end=limit;
 const code=text.charCodeAt(end-1);
 if(code>=0xd800&&code<=0xdbff)end--;
 return text.slice(0,end);
}

export function sanitizeQuoteForRecord(raw:string):{quote:string;truncated:boolean;endTail?:string} {
 const stripped=stripHighlightMarks(raw.replace(/\r\n|\r/g,'\n'));
 const lines=stripped.split('\n').map(line=>line.replace(/[ \t]+$/,''));
 while(lines.length&&!lines[0].trim())lines.shift();
 while(lines.length&&!lines.at(-1)!.trim())lines.pop();
 const joined=lines.join('\n').trim();
 if(!joined)return {quote:'',truncated:false};
 if(joined.length<=QUOTE_MAX_LENGTH)return {quote:joined,truncated:false};
 const cut=sliceSafeCodePoint(joined,QUOTE_MAX_LENGTH-1).trimEnd();
 const tailNorm=normalizeQueryText(joined);
 const endTail=tailNorm.length>QUOTE_END_TAIL_LEN?tailNorm.slice(-QUOTE_END_TAIL_LEN):tailNorm;
 return {quote:cut+'…',truncated:true,endTail};
}

export function sanitizeLinkHeading(heading:string):string {
 let out='';
 for(let i=0;i<heading.length;i++){
  out+=heading.charCodeAt(i)<=0x1f?' ':heading[i];
 }
 return out.replace(/[[\]|#]/g,' ').replace(/\s+/g,' ').trim();
}

export function formatNoteAnnotationBody(input:{link:string;heading?:string;quote:string;comment:string}):string {
 const heading=input.heading?sanitizeLinkHeading(input.heading):'';
 const target=heading?input.link+'#'+heading:input.link;
 const quoted=input.quote.split('\n').map(line=>line.trim()?'> '+line:'>').join('\n');
 const comment=input.comment.trim();
 return '[['+target+']]\n'+quoted+(comment?'\n\n'+comment:'');
}

export function offsetToLine(source:string,offset:number):number {
 const clamped=Math.max(0,Math.min(offset,source.length));
 let line=0;
 for(let i=0;i<clamped;i++){
  if(source.charCodeAt(i)===10)line++;
 }
 return line;
}

export function headingAtOffset(source:string,offset:number):string|undefined {
 const lines=markdownLines(source);
 let found:string|undefined;
 for(const line of lines){
  if(line.start>offset)break;
  if(line.heading)found=line.heading.text;
 }
 return found;
}

export function findHeadingScope(source:string,heading:string):{line:number;start:number;end:number}|undefined {
 const clean=sanitizeLinkHeading(heading);
 if(!clean)return undefined;
 const lines=markdownLines(source);
 let matched=lines.find(line=>line.heading&&sanitizeLinkHeading(line.heading.text)===clean);
 if(!matched){
  const lower=clean.toLocaleLowerCase();
  matched=lines.find(line=>line.heading&&sanitizeLinkHeading(line.heading.text).toLocaleLowerCase()===lower);
 }
 if(!matched||!matched.heading)return undefined;
 const next=lines.find(line=>line.start>matched.start&&line.heading&&line.heading.level<=matched.heading!.level);
 return {line:matched.line,start:matched.start,end:next?.start??source.length};
}

function isWordBoundaryChar(ch:string|undefined):boolean {
 return !ch||/[\s\p{P}\p{S}]/u.test(ch);
}

export function projectMarkdown(source:string):ProjectedMarkdown {
 const chars:string[]=[];
 const map:number[]=[];
 const endMap:number[]=[];
 const pushChar=(ch:string,rawStart:number,rawEnd:number)=>{
  if(/\s/.test(ch)){
   if(!chars.length)return;
   if(chars[chars.length-1]===' '){
    endMap[endMap.length-1]=rawEnd;
    return;
   }
   chars.push(' ');
   map.push(rawStart);
   endMap.push(rawEnd);
   return;
  }
  chars.push(ch);
  map.push(rawStart);
  endMap.push(rawEnd);
 };

 const dropHighlight=highlightMarkerIndices(source);
 const lines=markdownLines(source);
 let inFrontmatter=false;
 let fence:{mark:string;length:number}|null=null;

 for(let li=0;li<lines.length;li++){
  const lineInfo=lines[li];
  const rawLine=source.slice(lineInfo.start,lineInfo.end);
  const body=rawLine.replace(/\r?\n$/,'');
  if(li===0&&/^\uFEFF?---\s*$/.test(body)){inFrontmatter=true;continue;}
  if(inFrontmatter){if(/^(---|\.\.\.)\s*$/.test(body))inFrontmatter=false;continue;}
  if(fence){
   if(fenceClose(body,fence)){fence=null;continue;}
   for(let j=0;j<rawLine.length;j++)pushChar(rawLine[j],lineInfo.start+j,lineInfo.start+j+1);
   continue;
  }
  const opened=fenceOpen(body);
  if(opened){fence=opened;continue;}
  if(body.trimStart().startsWith('<!--')&&/^<!--\s*wb:/.test(body.trim()))continue;

  let cursor=0;
  const quoteLead=body.match(/^ {0,3}(?:>[ \t]?)+/);
  if(quoteLead)cursor=quoteLead[0].length;
  const restBody=body.slice(cursor);
  const headingLead=restBody.match(/^ {0,3}#{1,6}[ \t]+/);
  if(headingLead)cursor+=headingLead[0].length;
  else{
   const listLead=restBody.match(/^ {0,3}(?:[-*+][ \t]+(?:\[[^\]]\][ \t]+)?|\d+[.)][ \t]+)/);
   if(listLead)cursor+=listLead[0].length;
  }

  while(cursor<rawLine.length){
   const abs=lineInfo.start+cursor;
   if(dropHighlight.has(abs)){cursor++;continue;}
   if(rawLine[cursor]==='\\'&&cursor+1<rawLine.length&&/[\\`*_{}[\]()#+\-.!=~]/.test(rawLine[cursor+1])){
    pushChar(rawLine[cursor+1],abs+1,abs+2);
    cursor+=2;continue;
   }
   if(rawLine.startsWith('<!--',cursor)){
    const close=rawLine.indexOf('-->',cursor+4);
    cursor=close>=0?close+3:rawLine.length;
    continue;
   }
   if(rawLine.startsWith('%%',cursor)){
    const close=rawLine.indexOf('%%',cursor+2);
    if(close>=0){cursor=close+2;continue;}
   }
   if(rawLine[cursor]==='`'){
    let ticks=1;
    while(rawLine[cursor+ticks]==='`')ticks++;
    const fenceStr='`'.repeat(ticks);
    const close=rawLine.indexOf(fenceStr,cursor+ticks);
    if(close>=0){
     for(let k=cursor+ticks;k<close;k++){
      pushChar(rawLine[k],lineInfo.start+k,lineInfo.start+k+1);
     }
     cursor=close+ticks;
     continue;
    }
   }
   if(rawLine[cursor]==='!'&&rawLine[cursor+1]==='['&&rawLine[cursor+2]==='['){
    const close=rawLine.indexOf(']]',cursor+3);
    if(close>=0){cursor=close+2;continue;}
   }
   if(rawLine[cursor]==='['&&rawLine[cursor+1]==='['){
    const close=rawLine.indexOf(']]',cursor+2);
    if(close>=0){
     const inside=rawLine.slice(cursor+2,close);
     const pipe=inside.indexOf('|');
     const visStart=pipe>=0?cursor+2+pipe+1:cursor+2;
     for(let k=visStart;k<close;k++)pushChar(rawLine[k],lineInfo.start+k,lineInfo.start+k+1);
     cursor=close+2;
     continue;
    }
   }
   if(rawLine[cursor]==='['&&rawLine[cursor+1]!=='['){
    const mid=rawLine.indexOf('](',cursor+1);
    if(mid>=0){
     let end=-1;
     let depth=1;
     for(let p=mid+2;p<rawLine.length;p++){
      const ch=rawLine[p];
      if(ch==='\\'&&p+1<rawLine.length){p++;continue;}
      if(ch==='(')depth++;
      else if(ch===')'){depth--;if(depth===0){end=p;break;}}
     }
     if(end>=0&&!/[\r\n]/.test(rawLine.slice(cursor+1,end))){
      for(let k=cursor+1;k<mid;k++)pushChar(rawLine[k],lineInfo.start+k,lineInfo.start+k+1);
      cursor=end+1;
      continue;
     }
    }
   }
   if(rawLine.startsWith('**',cursor)||rawLine.startsWith('__',cursor)||rawLine.startsWith('~~',cursor)){
    cursor+=2;continue;
   }
   if(rawLine[cursor]==='*'){
    const prev=cursor>0?rawLine[cursor-1]:'';
    const next=cursor+1<rawLine.length?rawLine[cursor+1]:'';
    if(/\s/.test(prev)&&/\s/.test(next))pushChar('*',abs,abs+1);
    cursor++;continue;
   }
   if(rawLine[cursor]==='_'&&(isWordBoundaryChar(rawLine[cursor-1])||isWordBoundaryChar(rawLine[cursor+1]))){
    cursor++;continue;
   }
   pushChar(rawLine[cursor],abs,abs+1);
   cursor++;
  }
 }
 if(chars.length&&chars[chars.length-1]===' '){
  chars.pop();map.pop();endMap.pop();
 }
 return {text:chars.join(''),map,endMap};
}

export function normalizeQueryText(quote:string):string {
 return projectMarkdown(quote).text;
}

export function prepareNoteSource(source:string):PreparedNoteSource {
 return {source,projected:projectMarkdown(source)};
}

export function rawRangeToProjected(projected:ProjectedMarkdown,rawFrom:number,rawTo:number):{projFrom:number;projTo:number} {
 const {map,endMap}=projected;
 if(!map.length)return {projFrom:0,projTo:0};
 let lo=0,hi=map.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(endMap[mid]<=rawFrom)lo=mid+1;else hi=mid;
 }
 const projFrom=lo;
 lo=projFrom;hi=map.length;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(map[mid]<rawTo)lo=mid+1;else hi=mid;
 }
 return {projFrom,projTo:lo};
}

function commonSuffixLen(a:string,b:string):number {
 const max=Math.min(a.length,b.length);
 let count=0;
 while(count<max&&a[a.length-1-count]===b[b.length-1-count])count++;
 return count;
}

function commonPrefixLen(a:string,b:string):number {
 const max=Math.min(a.length,b.length);
 let count=0;
 while(count<max&&a[count]===b[count])count++;
 return count;
}

function countAllOccurrences(haystack:string,needle:string):number {
 if(!needle)return 0;
 let count=0,pos=0;
 while((pos=haystack.indexOf(needle,pos))>=0){count++;pos+=Math.max(1,needle.length);}
 return count;
}

function findAllOccurrences(haystack:string,needle:string,start:number,end:number):number[] {
 if(!needle)return [];
 const hits:number[]=[];
 let pos=start;
 const limit=end-needle.length;
 while(pos<=limit){
  const idx=haystack.indexOf(needle,pos);
  if(idx<0||idx>limit)break;
  hits.push(idx);
  pos=idx+1;
  if(hits.length>=200)break;
 }
 return hits;
}

function pickBestCandidate(projectedText:string,candidates:{from:number;to:number}[],meta?:QuoteAnchorMeta):{from:number;to:number}|undefined {
 if(!candidates.length)return undefined;
 if(candidates.length===1||(!meta?.pre&&!meta?.suf))return candidates[0];
 let best=candidates[0];
 let bestScore=-1;
 for(const cand of candidates){
  let score=0;
  if(meta?.pre){
   const before=projectedText.slice(Math.max(0,cand.from-QUOTE_CONTEXT_LEN*2),cand.from);
   score+=commonSuffixLen(before.trimEnd(),meta.pre);
  }
  if(meta?.suf){
   const after=projectedText.slice(cand.to,Math.min(projectedText.length,cand.to+QUOTE_CONTEXT_LEN*2));
   score+=commonPrefixLen(after.trimStart(),meta.suf);
  }
  if(score>bestScore){bestScore=score;best=cand;}
 }
 return best;
}

function buildQuoteMetaForSpan(projectedText:string,projFrom:number,projTo:number,truncated:boolean,endTail?:string):QuoteAnchorMeta|undefined {
 const slice=projectedText.slice(projFrom,projTo);
 if(!slice&&!endTail)return undefined;
 const occurrences=slice?countAllOccurrences(projectedText,slice):2;
 const needContext=occurrences>1||slice.length<16||truncated;
 if(!needContext)return undefined;
 const pre=projectedText.slice(Math.max(0,projFrom-QUOTE_CONTEXT_LEN),projFrom).trim();
 const suf=projectedText.slice(projTo,Math.min(projectedText.length,projTo+QUOTE_CONTEXT_LEN)).trim();
 const meta:QuoteAnchorMeta={};
 if(pre)meta.pre=pre;
 if(suf)meta.suf=suf;
 if(truncated&&endTail)meta.end=endTail;
 return meta.pre||meta.suf||meta.end?meta:undefined;
}

export function annotationRangeText({source,projected}:PreparedNoteSource){
 return projected.text.replace(/ /g,(_,index:number)=>source.slice(projected.map[index],projected.endMap[index]).includes('\n')?'\n':' ');
}

export interface AnnotationSelection {from:number;to:number}

export function annotationChoices(prepared:PreparedNoteSource,annotations:NoteAnnotation[],selection:AnnotationSelection){
 return annotations.map(annotation=>{
  const hit=locateAnnotationInPrepared(prepared,annotation);
  const from=hit.projFrom,to=hit.projTo;
  const found=from!==undefined&&to!==undefined;
  const overlap=found?Math.max(0,Math.min(to,selection.to)-Math.max(from,selection.from)):0;
  const distance=found?Math.max(0,from-selection.to,selection.from-to):Infinity;
  const unchanged=hit.confidence==='exact'&&from===selection.from&&to===selection.to;
  return {annotation,overlap,distance,unchanged};
 }).sort((a,b)=>b.overlap-a.overlap||a.distance-b.distance);
}

export function adjustedQuote(prepared:PreparedNoteSource,annotation:NoteAnnotation,from:number,to:number){
 const {source,projected}=prepared;
 if(from<0||to>projected.text.length||from>=to)return null;
 const text=annotationRangeText(prepared).slice(from,to);
 const {quote,truncated,endTail}=sanitizeQuoteForRecord(text);
 if(!quote)return null;
 const heading=headingAtOffset(source,projected.map[from]);
 const quoteMeta=withQuoteKind(buildQuoteMetaForSpan(projected.text,from,to,truncated,endTail),annotation.kind??annotation.quoteMeta?.kind);
 const hit=locateAnnotationInPrepared(prepared,{...annotation,heading,quote,quoteMeta});
 if(hit.confidence!=='exact'||hit.projFrom!==from||hit.projTo!==to)return null;
 return {quote,heading,quoteMeta};
}

export function extractSelectionContext(source:string,from:number,to:number):{quote:string;heading?:string;quoteMeta?:QuoteAnchorMeta}|null {
 const start=Math.max(0,Math.min(from,to,source.length));
 const end=Math.max(start,Math.min(Math.max(from,to),source.length));
 if(start===end)return null;
 const raw=source.slice(start,end);
 const sanitized=sanitizeQuoteForRecord(raw);
 if(!sanitized.quote)return null;
 const heading=headingAtOffset(source,start);
 const projected=projectMarkdown(source);
 const span=rawRangeToProjected(projected,start,end);
 const quoteMeta=buildQuoteMetaForSpan(projected.text,span.projFrom,span.projTo,sanitized.truncated,sanitized.endTail);
 return {quote:sanitized.quote,heading,quoteMeta};
}

export function extractReadingSelectionContext(source:string,selectedText:string,headingHint?:string):{quote:string;heading?:string;quoteMeta?:QuoteAnchorMeta;from?:number;to?:number}|null {
 const sanitized=sanitizeQuoteForRecord(selectedText);
 if(!sanitized.quote)return null;
 const projected=projectMarkdown(source);
 const normQuery=normalizeQueryText(selectedText);
 if(!normQuery)return {quote:sanitized.quote,heading:headingHint};
 let searchStart=0,searchEnd=projected.text.length;
 if(headingHint){
  const scope=findHeadingScope(source,headingHint);
  if(scope){
   const s=rawRangeToProjected(projected,scope.start,scope.end);
   if(s.projTo>s.projFrom){searchStart=s.projFrom;searchEnd=s.projTo;}
  }
 }
 let hit=findAllOccurrences(projected.text,normQuery,searchStart,searchEnd)[0];
 if(hit===undefined&&searchStart>0)hit=findAllOccurrences(projected.text,normQuery,0,projected.text.length)[0];
 if(hit===undefined){
  const stripped=stripPunctAndMap(projected.text);
  const compactQ=stripPunctOnly(normQuery);
  if(compactQ){
   const idx=stripped.text.indexOf(compactQ);
   if(idx>=0){
    const pFrom=stripped.map[idx];
    const pTo=stripped.endMap[idx+compactQ.length-1];
    const rawFrom=projected.map[pFrom];
    const rawTo=projected.endMap[pTo-1];
    const heading=headingAtOffset(source,rawFrom)??headingHint;
    const quoteMeta=buildQuoteMetaForSpan(projected.text,pFrom,pTo,sanitized.truncated,sanitized.endTail);
    return {quote:sanitized.quote,heading,quoteMeta,from:rawFrom,to:rawTo};
   }
  }
  return {quote:sanitized.quote,heading:headingHint};
 }
 const pTo=hit+normQuery.length;
 const rawFrom=projected.map[hit];
 const rawTo=projected.endMap[pTo-1];
 const heading=headingAtOffset(source,rawFrom)??headingHint;
 const quoteMeta=buildQuoteMetaForSpan(projected.text,hit,pTo,sanitized.truncated,sanitized.endTail);
 return {quote:sanitized.quote,heading,quoteMeta,from:rawFrom,to:rawTo};
}

function stripPunctOnly(text:string):string {
 return text.replace(/[\s\p{P}\p{S}]+/gu,'').toLocaleLowerCase();
}

function stripPunctAndMap(text:string):{text:string;map:number[];endMap:number[]} {
 const chars:string[]=[];
 const map:number[]=[];
 const endMap:number[]=[];
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(/[\s\p{P}\p{S}]/u.test(ch))continue;
  chars.push(ch.toLocaleLowerCase());
  map.push(i);
  endMap.push(i+1);
 }
 return {text:chars.join(''),map,endMap};
}

function bigrams(text:string):Map<string,number> {
 const map=new Map<string,number>();
 for(let i=0;i+1<text.length;i++){
  const bg=text.slice(i,i+2);
  map.set(bg,(map.get(bg)??0)+1);
 }
 return map;
}

function diceSimilarity(a:string,b:string):number {
 if(!a||!b)return 0;
 if(a===b)return 1;
 if(a.length<2||b.length<2)return a===b?1:0;
 const mapA=bigrams(a);
 const mapB=bigrams(b);
 let hits=0;
 for(const [bg,countA] of mapA){
  const countB=mapB.get(bg);
  if(countB)hits+=Math.min(countA,countB);
 }
 return (2*hits)/((a.length-1)+(b.length-1));
}

function fuzzyMatchInRange(projectedText:string,query:string,start:number,end:number,meta?:QuoteAnchorMeta):{from:number;to:number}|undefined {
 const slice=projectedText.slice(start,end);
 const compactSource=stripPunctAndMap(slice);
 const compactQuery=stripPunctOnly(query);
 if(!compactQuery||!compactSource.text)return undefined;

 const exactIdx=compactSource.text.indexOf(compactQuery);
 if(exactIdx>=0){
  const candidates:{from:number;to:number}[]=[];
  let pos=exactIdx;
  while(pos>=0&&candidates.length<50){
   const pFrom=start+compactSource.map[pos];
   const pTo=start+compactSource.endMap[pos+compactQuery.length-1];
   candidates.push({from:pFrom,to:pTo});
   pos=compactSource.text.indexOf(compactQuery,pos+1);
  }
  return pickBestCandidate(projectedText,candidates,meta);
 }

 if(compactQuery.length<12)return undefined;
 const gramLen=Math.min(4,Math.max(2,Math.floor(compactQuery.length/4)));
 const anchors=[0,0.25,0.5,0.75].map(frac=>Math.min(compactQuery.length-gramLen,Math.floor(compactQuery.length*frac)));
 const candStarts=new Set<number>();
 for(const anchorOffset of anchors){
  const gram=compactQuery.slice(anchorOffset,anchorOffset+gramLen);
  let pos=0;
  let count=0;
  while((pos=compactSource.text.indexOf(gram,pos))>=0&&count<40){
   const est=Math.max(0,pos-anchorOffset);
   candStarts.add(est);
   pos++;count++;
  }
 }
 let bestScore=0.72;
 let bestSpan:{from:number;to:number}|undefined;
 const targetLen=compactQuery.length;
 for(const est of candStarts){
  for(const len of [targetLen,Math.max(8,Math.round(targetLen*0.85)),Math.round(targetLen*1.15)]){
   const winEnd=Math.min(compactSource.text.length,est+len);
   if(winEnd<=est)continue;
   const candStr=compactSource.text.slice(est,winEnd);
   const score=diceSimilarity(compactQuery,candStr);
   if(score>=bestScore){
    bestScore=score;
    const pFrom=start+compactSource.map[est];
    const pTo=start+compactSource.endMap[winEnd-1];
    bestSpan={from:pFrom,to:pTo};
   }
  }
 }
 return bestSpan;
}

function exactMatchInRange(projectedText:string,quote:string,start:number,end:number,meta?:QuoteAnchorMeta):{from:number;to:number}|undefined {
 if(quote.endsWith('…')&&meta?.end){
  const headQuery=normalizeQueryText(quote.slice(0,-1));
  const tailQuery=normalizeQueryText(meta.end);
  if(headQuery&&tailQuery){
   const headHits=findAllOccurrences(projectedText,headQuery,start,end);
   const spans:{from:number;to:number}[]=[];
   for(const headAt of headHits){
    const tailWindowStart=headAt+Math.max(1,headQuery.length-tailQuery.length+1);
    const tailWindowEnd=Math.min(end,headAt+headQuery.length+8000);
    const tailHit=findAllOccurrences(projectedText,tailQuery,tailWindowStart,tailWindowEnd)[0];
    if(tailHit!==undefined)spans.push({from:headAt,to:tailHit+tailQuery.length});
   }
   if(spans.length)return pickBestCandidate(projectedText,spans,meta);
  }
 }
 const cleanQuery=normalizeQueryText(quote.endsWith('…')&&meta?.end?quote.slice(0,-1):quote);
 if(!cleanQuery)return undefined;
 const hits=findAllOccurrences(projectedText,cleanQuery,start,end).map(pos=>({from:pos,to:pos+cleanQuery.length}));
 return pickBestCandidate(projectedText,hits,meta);
}

export function locateAnnotationInPrepared(prepared:PreparedNoteSource,annotation:NoteAnnotation):LocatedAnnotation {
 const {source,projected}=prepared;
 const scope=annotation.heading?findHeadingScope(source,annotation.heading):undefined;
 const scopeRange=scope?rawRangeToProjected(projected,scope.start,scope.end):undefined;

 const searchRanges:Array<[number,number]>=scopeRange&&scopeRange.projTo>scopeRange.projFrom
  ?[[scopeRange.projFrom,scopeRange.projTo],[0,projected.text.length]]
  :[[0,projected.text.length]];

 for(const [start,end] of searchRanges){
  const hit=exactMatchInRange(projected.text,annotation.quote,start,end,annotation.quoteMeta);
  if(hit&&projected.map[hit.from]!==undefined&&projected.endMap[hit.to-1]!==undefined){
   const rawFrom=projected.map[hit.from];
   const rawTo=projected.endMap[hit.to-1];
   return {annotation,confidence:'exact',from:rawFrom,to:rawTo,line:offsetToLine(source,rawFrom),projFrom:hit.from,projTo:hit.to};
  }
 }

 const fuzzyQuery=annotation.quote.endsWith('…')&&annotation.quoteMeta?.end?annotation.quote.slice(0,-1):annotation.quote;
 for(const [start,end] of searchRanges){
  const hit=fuzzyMatchInRange(projected.text,fuzzyQuery,start,end,annotation.quoteMeta);
  if(hit&&projected.map[hit.from]!==undefined&&projected.endMap[hit.to-1]!==undefined){
   const rawFrom=projected.map[hit.from];
   const rawTo=projected.endMap[hit.to-1];
   return {annotation,confidence:'fuzzy',from:rawFrom,to:rawTo,line:offsetToLine(source,rawFrom),projFrom:hit.from,projTo:hit.to};
  }
 }

 if(scope)return {annotation,confidence:'section',line:scope.line};
 return {annotation,confidence:'orphaned'};
}

export function locateAnnotationInNote(source:string,annotation:NoteAnnotation):LocatedAnnotation {
 return locateAnnotationInPrepared(prepareNoteSource(source),annotation);
}

export function parseNoteAnnotation(
 row:RecordEntry,
 data:Pick<HomeDataService,'resolveLink'|'allowed'>,
 isDaily:(path:string)=>boolean
):NoteAnnotation|undefined {
 const lines=row.text.split('\n');
 if(lines.length<2)return undefined;
 const first=lines[0].trim();
 const match=first.match(/^\[\[([^[\]\r\n]+)\]\]$/);
 if(!match)return undefined;
 const rawInside=match[1];
 const pipe=rawInside.indexOf('|');
 const rawTarget=(pipe<0?rawInside:rawInside.slice(0,pipe)).trim();
 if(!rawTarget)return undefined;
 const target=data.resolveLink(rawTarget,row.path);
 if(!target||!/\.md$/i.test(target.path)||!data.allowed(target.path)||isDaily(target.path))return undefined;

 let idx=1;
 while(idx<lines.length&&!lines[idx].trim())idx++;
 if(idx>=lines.length||!/^>[ \t]?/.test(lines[idx]))return undefined;
 const quoteLines:string[]=[];
 while(idx<lines.length&&/^>[ \t]?/.test(lines[idx])){
  quoteLines.push(lines[idx].replace(/^>[ \t]?/,''));
  idx++;
 }
 const quote=quoteLines.join('\n').trim();
 if(!quote)return undefined;
 const comment=lines.slice(idx).join('\n').trim();
 return {
  row,
  notePath:target.path,
  ...(target.heading?{heading:target.heading}:{}),
  rawLink:rawTarget,
  quote,
  comment,
  ...(row.quoteMeta?.kind?{kind:row.quoteMeta.kind}:{}),
  ...(row.quoteMeta?{quoteMeta:row.quoteMeta}:{}),
 };
}

export function replaceAnnotationComment(annotation:NoteAnnotation,value:string){
 const body=annotation.row.text;
 const prefix=body.slice(0,body.length-annotation.comment.length).trimEnd();
 const comment=value.trim();
 return comment?prefix+'\n\n'+comment:prefix;
}

export function sortLocatedAnnotations(items:readonly LocatedAnnotation[],order:'document'|'recent'):LocatedAnnotation[] {
 const copy=[...items];
 if(order==='recent'){
  return copy.sort((a,b)=>{
   if(a.annotation.row.date!==b.annotation.row.date)return b.annotation.row.date.localeCompare(a.annotation.row.date);
   return b.annotation.row.time.localeCompare(a.annotation.row.time)||b.annotation.row.line-a.annotation.row.line;
  });
 }
 const rank=(confidence:AnchorConfidence)=>confidence==='exact'||confidence==='fuzzy'?0:confidence==='section'?1:2;
 return copy.sort((a,b)=>{
  const ra=rank(a.confidence);
  const rb=rank(b.confidence);
  if(ra!==rb)return ra-rb;
  if(ra===0){
   const diff=(a.from??0)-(b.from??0);
   if(diff!==0)return diff;
  }else if(ra===1){
   const diff=(a.line??0)-(b.line??0);
   if(diff!==0)return diff;
  }
  if(a.annotation.row.date!==b.annotation.row.date){
   return ra===2?b.annotation.row.date.localeCompare(a.annotation.row.date):a.annotation.row.date.localeCompare(b.annotation.row.date);
  }
  return ra===2
   ?b.annotation.row.time.localeCompare(a.annotation.row.time)||b.annotation.row.line-a.annotation.row.line
   :a.annotation.row.time.localeCompare(b.annotation.row.time)||a.annotation.row.line-b.annotation.row.line;
 });
}

export type AnnotationDigestOrder='document'|'time';

export interface NoteAnnotationDigestItem {
 annotation:NoteAnnotation;
 located?:LocatedAnnotation;
 section:string;
 sectionLevel?:1|2|3;
 quote:string;
 comment:string;
 kind?:AnnotationKind;
 date:string;
 time:string;
 citation?:string;
}

export interface NoteAnnotationDigestSection {
 title:string;
 level?:1|2|3;
 items:NoteAnnotationDigestItem[];
}

export interface NoteAnnotationDigest {
 notePath:string;
 noteTitle:string;
 sourceUrl?:string;
 order:AnnotationDigestOrder;
 kindFilter:AnnotationKind[];
 totalCount:number;
 filteredCount:number;
 kindCounts:Record<AnnotationKind,number>;
 uncategorizedCount:number;
 sections:NoteAnnotationDigestSection[];
 items:NoteAnnotationDigestItem[];
}

function resolveDigestSection(
 source:string,
 headings:readonly {start:number;level:1|2|3;text:string}[],
 ann:NoteAnnotation,
 located:LocatedAnnotation
):{title:string;level?:1|2|3}{
 if(located.from!==undefined){
  let hit:{level:1|2|3;text:string}|undefined;
  for(const heading of headings){
   if(heading.start>located.from)break;
   hit=heading;
  }
  if(hit)return {title:hit.text,level:hit.level};
 }
 if(ann.heading){
  const scope=findHeadingScope(source,ann.heading);
  if(scope){
   let hit:{level:1|2|3;text:string}|undefined;
   for(const heading of headings){
    if(heading.start>scope.start)break;
    hit=heading;
   }
   if(hit)return {title:hit.text,level:hit.level};
  }
  return {title:ann.heading};
 }
 return {title:''};
}

export function buildNoteAnnotationDigest(input:{
 notePath:string;
 noteTitle?:string;
 sourceText:string;
 sourceUrl?:string;
 annotations:readonly NoteAnnotation[];
 order?:AnnotationDigestOrder;
 kinds?:readonly AnnotationKind[];
 citations?:ReadonlyMap<string,string>;
}):NoteAnnotationDigest {
 const order=input.order??'document';
 const kindFilter=(input.kinds??[]).filter((kind,idx,arr)=>isAnnotationKind(kind)&&arr.indexOf(kind)===idx);
 const kindCounts:Record<AnnotationKind,number>={quote:0,question:0,disagree:0,action:0};
 let uncategorizedCount=0;
 for(const ann of input.annotations){
  const kind=ann.kind??ann.quoteMeta?.kind;
  if(isAnnotationKind(kind))kindCounts[kind]++;
  else uncategorizedCount++;
 }
 const prepared=prepareNoteSource(input.sourceText);
 const headings=markdownLines(input.sourceText)
  .filter(line=>line.active&&line.heading&&line.heading.level>=1&&line.heading.level<=3)
  .map(line=>({start:line.start,level:line.heading!.level as 1|2|3,text:line.heading!.text}));
 const filterSet=kindFilter.length?new Set(kindFilter):undefined;
 const locatedAll=input.annotations
  .filter(ann=>{
   if(!filterSet)return true;
   const kind=ann.kind??ann.quoteMeta?.kind;
   return isAnnotationKind(kind)&&filterSet.has(kind);
  })
  .map(ann=>locateAnnotationInPrepared(prepared,ann));
 const sorted=order==='document'
  ?sortLocatedAnnotations(locatedAll,'document')
  :[...locatedAll].sort((a,b)=>{
   if(a.annotation.row.date!==b.annotation.row.date)return a.annotation.row.date.localeCompare(b.annotation.row.date);
   return a.annotation.row.time.localeCompare(b.annotation.row.time)||a.annotation.row.line-b.annotation.row.line;
  });
 const items:NoteAnnotationDigestItem[]=sorted.map(located=>{
  const ann=located.annotation;
  const sec=resolveDigestSection(input.sourceText,headings,ann,located);
  const kind=ann.kind??ann.quoteMeta?.kind;
  const key=ann.row.path+'#'+ann.row.line;
  const citation=input.citations?.get(key);
  return {
   annotation:ann,
   located,
   section:sec.title,
   ...(sec.level?{sectionLevel:sec.level}:{}),
   quote:ann.quote,
   comment:ann.comment,
   ...(isAnnotationKind(kind)?{kind}:{}),
   date:ann.row.date,
   time:ann.row.time,
   ...(citation?{citation}:{}),
  };
 });
 const sections:NoteAnnotationDigestSection[]=[];
 if(order==='time'){
  if(items.length)sections.push({title:'',items});
 }else{
  const byTitle=new Map<string,NoteAnnotationDigestSection>();
  for(const item of items){
   let section=byTitle.get(item.section);
   if(!section){
    section={title:item.section,...(item.sectionLevel?{level:item.sectionLevel}:{}),items:[]};
    byTitle.set(item.section,section);
    sections.push(section);
   }
   section.items.push(item);
  }
 }
 const noteTitle=input.noteTitle||input.notePath.replace(/\.md$/i,'').split('/').pop()||input.notePath;
 return {
  notePath:input.notePath,
  noteTitle,
  ...(input.sourceUrl?{sourceUrl:input.sourceUrl}:{}),
  order,
  kindFilter,
  totalCount:input.annotations.length,
  filteredCount:items.length,
  kindCounts,
  uncategorizedCount,
  sections,
  items,
 };
}

export function formatAnnotationDigestMarkdown(
 digest:NoteAnnotationDigest,
 options?:{includeHeader?:boolean;includeSourceLink?:boolean;noteLink?:string;headingLevel?:2|3;locale?:'zh'|'en'}
):string {
 const locale=options?.locale??'zh';
 const includeHeader=options?.includeHeader!==false;
 const includeSourceLink=options?.includeSourceLink!==false;
 const headingPrefix='#'.repeat(options?.headingLevel??2);
 const noteLink=options?.noteLink||digest.notePath.replace(/\.md$/i,'');
 const parts:string[]=[];
 if(includeHeader){
  const label=locale==='zh'?'原文：':'Source: ';
  const ext=digest.sourceUrl?' · ['+(locale==='zh'?'外链原文':'Original link')+']('+digest.sourceUrl+')':'';
  parts.push('> '+label+'[['+noteLink+']]'+ext);
 }
 for(const section of digest.sections){
  if(digest.order==='document'&&section.title){
   parts.push(headingPrefix+' '+section.title);
  }
  for(const item of section.items){
   const blockLines:string[]=[];
   blockLines.push(item.quote.split('\n').map(line=>line.trim()?'> '+line:'>').join('\n'));
   const kindLabel=item.kind?ANNOTATION_KIND_META[item.kind][locale]:'';
   const comment=item.comment.trim();
   if(kindLabel&&comment){
    blockLines.push('');
    blockLines.push('**'+kindLabel+'**：'+comment);
   }else if(kindLabel){
    blockLines.push('');
    blockLines.push('**'+kindLabel+'**');
   }else if(comment){
    blockLines.push('');
    blockLines.push(comment);
   }
   if(includeSourceLink&&item.citation){
    blockLines.push('');
    blockLines.push('— '+item.citation);
   }
   parts.push(blockLines.join('\n'));
  }
 }
 return parts.join('\n\n').trim();
}
