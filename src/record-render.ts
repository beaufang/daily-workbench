import { fenceClose, fenceOpen } from './markdown';
import type { Target } from './settings';


export const IMAGE_EXT=/\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export const IMAGE_TOKEN_PATTERN=/\uE000(\d+)\uE001/g;
interface ExtractedImages {text:string;images:string[]}
const safeDecode=(href:string)=>{try{return decodeURIComponent(href.replace(/%20/g,' '));}catch{return href;}};
export function extractImageEmbeds(text:string):ExtractedImages {
 const lines=text.replace(/\r\n|\r/g,'\n').split('\n');let fence:{mark:string;length:number}|null=null;const images:string[]=[];
 const token=(link:string)=>{images.push(link);return '\uE000'+(images.length-1)+'\uE001';};
 const out=lines.map(line=>{
  if(fence){if(fenceClose(line,fence))fence=null;return line;}
  const opened=fenceOpen(line);if(opened){fence=opened;return line;}
  return line.replace(/!\[\[([^\]]+)\]\]/g,(raw,inside:string)=>{const link=inside.split('|')[0].trim();return IMAGE_EXT.test(link)?token(link):raw;})
   .replace(/!\[([^\]]*)\]\(([^)]+)\)/g,(raw,_alt:string,href:string)=>{const link=safeDecode(href.trim());return !/^https?:\/\//i.test(link)&&IMAGE_EXT.test(link)?token(link):raw;});
 }).join('\n');
 return {text:out,images};
}

export function demoteEmbeds(text:string):string {
 const lines=text.replace(/\r\n|\r/g,'\n').split('\n');let fence:{mark:string;length:number}|null=null;
 return lines.map(line=>{
  if(fence){if(fenceClose(line,fence))fence=null;return line;}
  const opened=fenceOpen(line);if(opened){fence=opened;return line;}
  return line.replace(/!\[\[([^\]]+)\]\]/g,'[[$1]]').replace(/!\[([^\]]*)\]\(([^)]+)\)/g,'[$1]($2)');
 }).join('\n');
}

export function recordLinkTarget(raw:string,internal:boolean,resolve:(raw:string)=>Target|null):Target|null {
 const href=raw.trim().replace(/%20/g,' ');if(!href)return null;
 if(/^https?:\/\//i.test(href)){try{const url=new URL(href);return !url.username&&!url.password?{kind:'url',path:url.href}:null;}catch{return null;}}
 return internal?resolve(href):null;
}
export function internalLinkLabel(raw:string,text:string,path:string,heading?:string):string {
 if(text!==raw)return text;
 const name=path.split('/').pop()!.replace(/\.md$/i,'');
 return heading?name+' > '+heading:name;
}
