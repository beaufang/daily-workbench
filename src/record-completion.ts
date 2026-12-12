export interface RecordCompletion {kind:'link'|'tag'|'quick';start:number;end:number;query:string}
export interface RecordSuggestion {kind:'link'|'tag'|'quick';label:string;value:string;path:string;alias?:string}

export function recordCompletion(text:string,anchor:number,head=anchor):RecordCompletion|null {
 if(anchor!==head||anchor<0||anchor>text.length)return null;
 const before=text.slice(0,anchor);const lines=before.split('\n');let fence='';
 for(const line of lines.slice(0,-1)){const match=line.match(/^\s*(`{3,}|~{3,})/);if(match){if(!fence)fence=match[1];else if(match[1][0]===fence[0]&&match[1].length>=fence.length)fence='';}}
 const line=lines.at(-1)!;if(fence||/^\s*(`{3,}|~{3,})/.test(line))return null;
 const ticks=[...line.matchAll(/(`+)/g)].filter(match=>match.index===0||line[match.index-1]!=='\\');let code='';for(const tick of ticks){if(!code)code=tick[1];else if(tick[1]===code)code='';}if(code)return null;
 const link=line.match(/(?:^|[^\\[])(\[\[([^[\]#^|\r\n]*))$/);
 if(link){const suffix=text.slice(anchor).match(/^[^[\]\r\n]*\]\]/)?.[0]||'';return {kind:'link',start:anchor-link[1].length,end:anchor+suffix.length,query:link[2]};}
 const tag=line.match(/(?:^|[\s(（])#([\p{L}\p{N}_/-]*)$/u);
 if(tag){const suffix=text.slice(anchor).match(/^[\p{L}\p{N}_/-]*/u)![0];return {kind:'tag',start:anchor-tag[1].length-1,end:anchor+suffix.length,query:tag[1]};}
 if(line.lastIndexOf('[[')>line.lastIndexOf(']]'))return null;
 const quick=line.match(/(?:^|[\s(（])@([^@[\]\r\n]*)$/);
 if(quick){const suffix=text.slice(anchor).match(/^[\p{L}\p{N}_/-]*/u)![0];return {kind:'quick',start:anchor-quick[1].length-1,end:anchor+suffix.length,query:quick[1]};}
 return null;
}
