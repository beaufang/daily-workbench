import { markdownLines, stripProseNoise } from './markdown';

function hasProseNoise(text:string):boolean {
 if(text.includes('`')||text.includes('\r')||text.includes('\t')||text.includes('<!--')||text.includes('%%')||text.includes('~~~')||text.includes('    ')||text.includes('\u3000')||text.includes('\u00a0'))return true;
 const c0=text.charCodeAt(0);
 return (c0===45&&text.startsWith('---'))||(c0===0xfeff&&text.startsWith('\uFEFF---'));
}

export function markdownProse(text:string):string {
 if(!hasProseNoise(text))return text.endsWith('\n')?text.slice(0,-1):text;
 const active=markdownLines(text).map(line=>line.active?line.text:'').join('\n');
 return stripProseNoise(active);
}

export interface WikiLink {target:string; label:string; heading?:string}

function wikiLinksInProse(prose:string):WikiLink[] {
 const links:WikiLink[]=[];
 let pos=prose.indexOf('[[');
 while(pos>=0){
  const prev=pos>0?prose.charCodeAt(pos-1):0;
  const start=pos+2;
  const close=prose.indexOf(']]',start);
  if(close<0)break;
  let bad=-1;
  for(let i=start;i<close;i++){
   const ch=prose.charCodeAt(i);
   if(ch===91||ch===93||ch===10||ch===13){bad=i;break;}
  }
  if(bad>=0){
   pos=prose.indexOf('[[',bad===start?pos+1:bad);
   continue;
  }
  if(close>start&&prev!==33&&prev!==92){
   const pipe=prose.indexOf('|',start);
   const rawEnd=pipe>=0&&pipe<close?pipe:close;
   const target=prose.slice(start,rawEnd).trim();
   if(target){
    let label='';
    if(pipe>=0&&pipe<close){
     const nextPipe=prose.indexOf('|',pipe+1);
     const labelEnd=nextPipe>=0&&nextPipe<close?nextPipe:close;
     label=prose.slice(pipe+1,labelEnd).trim();
    }
    const separator=target.indexOf('#');
    const heading=separator<0?undefined:target.slice(separator+1).trim();
    links.push({target,label,heading});
   }
  }
  pos=prose.indexOf('[[',close+2);
 }
 return links;
}

export function wikiLinks(text:string):WikiLink[] {
 if(!text.includes('[['))return [];
 return wikiLinksInProse(markdownProse(text));
}

const tagBody=/^[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*$/u;
const hexColor=/^(?:[a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i;

export function normalizeTag(value:unknown):string {
 if(typeof value!=='string')return '';
 const name=value.trim().replace(/^#/,'');
 if(!name||name.length>120||!tagBody.test(name)||/^[\p{N}]+$/u.test(name)||hexColor.test(name))return '';
 return '#'+name.toLocaleLowerCase();
}

export function normalizeTags(value:unknown):string[]{
 return Array.isArray(value)?[...new Set(value.map(normalizeTag).filter(Boolean))]:[];
}

export function textTagSpans(text:string){
 if(!text.includes('#'))return [];
 const masked=text.replace(/!?\[\[[^\]\n]+\]\]|\]\([^\n)]*\)|<[^\n>]+>|(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.)[^\s<>()]+/gi,part=>' '.repeat(part.length));
 const result:{tag:string; text:string; start:number; end:number}[]=[];
 for(const match of masked.matchAll(/(?:^|[^\p{L}\p{M}\p{N}_/\\#-])(#[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*)(?![\p{L}\p{M}\p{N}_/-])/gu)){
  const token=match[1];
  const start=match.index+match[0].length-token.length;
  const tag=normalizeTag(token);
  if(tag)result.push({tag,text:text.slice(start,start+token.length),start,end:start+token.length});
 }
 return result;
}

export function markdownTags(text:string):string[]{
 if(!text.includes('#'))return [];
 return [...new Set(textTagSpans(markdownProse(text)).map(match=>match.tag))];
}

export function recordProseTokens(text:string):{tags:string[];links:WikiLink[]}{
 const hasHash=text.includes('#');
 const hasWiki=text.includes('[[');
 if(!hasHash&&!hasWiki)return {tags:[],links:[]};
 const prose=markdownProse(text);
 return {
  tags:hasHash&&prose.includes('#')?[...new Set(textTagSpans(prose).map(match=>match.tag))]:[],
  links:hasWiki&&prose.includes('[[')?wikiLinksInProse(prose):[],
 };
}

export function hasTag(tags:readonly string[],wanted:string):boolean {
 return tags.some(tag=>tag===wanted||tag.startsWith(wanted+'/'));
}

export type RecordLinkFilter='web'|'wiki'|'any';
export interface RecordLinkPresence {web:boolean;wiki:boolean;any:boolean}

const annotationLead=/^\[\[[^[\]\r\n#|]+#\d{1,2}:[0-5]\d(?::[0-5]\d)?(?:\|[^[\]\r\n]*)?\]\]$/;
const markdownImagePattern=/!\[[^\]\n]*\]\([^\n)]*\)/g;
const markdownWebLinkPattern=/\[[^\]\n]*\]\(\s*<?https?:\/\/[^\s<>)]+>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/i;
const markdownLocalLinkPattern=/\[[^\]\n]*\]\(\s*(?!https?:\/\/|mailto:|#)[^\s)]+\s*\)/i;
const angleWebLinkPattern=/<https?:\/\/[^\s<>]+>/i;
const bareWebLinkPattern=/(?:^|[\s(（【\[,:;，：；])(?:https?:\/\/[^\s<>()\[\]]+|www\.[a-z\d-]+(?:\.[a-z\d-]+)+(?:\/[^\s<>()\[\]]*)?)/i;

export function recordLinkPresence(text:string):RecordLinkPresence {
 const lines=text.replace(/\r\n|\r/g,'\n').split('\n');
 const body=annotationLead.test(lines[0]?.trim()??'')?lines.slice(1).join('\n'):text;
 const prose=markdownProse(body);
 const withoutImages=prose.replace(markdownImagePattern,' ');
 const web=markdownWebLinkPattern.test(withoutImages)||angleWebLinkPattern.test(withoutImages)||bareWebLinkPattern.test(withoutImages);
 const wiki=wikiLinks(body).length>0||markdownLocalLinkPattern.test(withoutImages);
 return {web,wiki,any:web||wiki};
}

export function matchesRecordLinkFilter(text:string,filter:RecordLinkFilter|undefined):boolean {
 if(!filter)return true;
 const presence=recordLinkPresence(text);
 return filter==='web'?presence.web:filter==='wiki'?presence.wiki:presence.any;
}
