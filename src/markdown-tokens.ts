import { markdownLines } from './markdown';

export function markdownProse(text:string):string {
 const active=markdownLines(text).map(line=>line.active?line.text:'').join('\n');
 return active.replace(/<!--[\s\S]*?-->|%%[\s\S]*?%%|(?<!`)(`+)(?!`)[\s\S]+?(?<!`)\1(?!`)/g,' ');
}

export interface WikiLink {target:string; label:string; heading?:string}

export function wikiLinks(text:string):WikiLink[] {
 const links:WikiLink[]=[];
 for(const match of markdownProse(text).matchAll(/(?<![!\\])\[\[([^\[\]\r\n]+)\]\]/g)){
  const [raw,label='']=match[1].split('|',2);
  const target=raw.trim();
  if(!target)continue;
  const separator=target.indexOf('#');
  const heading=separator<0?undefined:target.slice(separator+1).trim();
  links.push({target,label:label.trim(),heading});
 }
 return links;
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
 const masked=text.replace(/!?\[\[[^\]\n]+\]\]|\]\([^\n)]*\)|<[^\n>]+>|(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.)[^\s<>()]+/gi,part=>' '.repeat(part.length));
 const result:{tag:string; text:string; start:number; end:number}[]=[];
 for(const match of masked.matchAll(/(?<![\p{L}\p{M}\p{N}_\/\\#-])#[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*(?![\p{L}\p{M}\p{N}_\/-])/gu)){
  const tag=normalizeTag(match[0]);
  if(tag)result.push({tag,text:text.slice(match.index,match.index+match[0].length),start:match.index,end:match.index+match[0].length});
 }
 return result;
}

export function markdownTags(text:string):string[]{
 return [...new Set(textTagSpans(markdownProse(text)).map(match=>match.tag))];
}

export function hasTag(tags:readonly string[],wanted:string):boolean {
 return tags.some(tag=>tag===wanted||tag.startsWith(wanted+'/'));
}
