const URL_PATTERN=/^https?:\/\/\S+$/i;
const TITLE_PATTERN=/<title[^>]*>([\s\S]*?)<\/title>/i;
const NAMED_ENTITIES:Record<string,string>= {'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' '};
const ENTITY_PATTERN=/&(?:amp|lt|gt|quot|apos|nbsp|#[xX]?[0-9a-fA-F]+);/g;
const TITLE_LIMIT=120;
const INTERNAL_HOST_SUFFIX=/\.(?:localhost|local|internal|lan|home\.arpa|intranet|corp|localdomain)$/i;
const SENSITIVE_QUERY_KEY=/(?:^|[_-])(?:token|secret|key|auth|passwd|password|pwd|sig|signature|session|jwt|bearer|credential|cookie)(?:$|[_-])|^(?:apikey|access_token|id_token|refresh_token|sessionid|x-amz-signature|x-amz-credential|x-amz-security-token)$/i;

export function isAutoFetchSafeUrl(raw:string):boolean{
 let url:URL;
 try{url=new URL(raw.trim());}catch{return false;}
 if(url.protocol!=='http:'&&url.protocol!=='https:')return false;
 if(url.username||url.password)return false;
 const host=url.hostname.toLowerCase().replace(/\.$/,'');
 if(!host)return false;
 if(host.startsWith('[')&&host.endsWith(']')){
  const addr=host.slice(1,-1);
  if(!/^[23][0-9a-f]{0,3}:/i.test(addr)||/^2001:0?db8:/i.test(addr))return false;
 }else{
  const ipv4=host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if(ipv4){
   const [a,b,c,d]=ipv4.slice(1).map(Number);
   if(a>255||b>255||c>255||d>255)return false;
   if(a===0||a===10||a===127||a>=224)return false;
   if(a===100&&b>=64&&b<=127)return false;
   if(a===169&&b===254)return false;
   if(a===172&&b>=16&&b<=31)return false;
   if(a===192&&((b===0&&c===0)||b===168))return false;
   if(a===198&&(b===18||b===19))return false;
  }else if(!host.includes('.')||host==='localhost'||INTERNAL_HOST_SUFFIX.test(host)){
   return false;
  }
 }
 for(const key of url.searchParams.keys())if(SENSITIVE_QUERY_KEY.test(key))return false;
 return true;
}

export function plainUrlText(text:string):string|null{
	const url=text.trim();
	return URL_PATTERN.test(url)?url:null;
}

export function decodeEntities(raw:string):string{
	return raw.replace(ENTITY_PATTERN,entity=>{
		const named=NAMED_ENTITIES[entity];
		if(named!==undefined)return named;
		const code=entity[2]==='x'||entity[2]==='X'?parseInt(entity.slice(3,-1),16):parseInt(entity.slice(2,-1),10);
		if(!Number.isFinite(code)||code<1||code>0x10ffff)return entity;
		try{return String.fromCodePoint(code);}catch{return entity;}
	});
}

export function normalizeTitle(raw:string):string|null{
	const title=raw.replace(/\s+/g,' ').trim();
	if(!title)return null;
	return title.length<=TITLE_LIMIT?title:title.slice(0,TITLE_LIMIT-1).trimEnd()+'…';
}

export function extractPageTitle(html:string):string|null{
	const match=TITLE_PATTERN.exec(html);
	if(!match)return null;
	return normalizeTitle(decodeEntities(match[1]));
}

export function markdownLink(title:string,url:string):string{
	const text=title.replace(/[[\]]/g,'\\$&');
	const target=url.replace(/ /g,'%20').replace(/\(/g,'%28').replace(/\)/g,'%29');
	return '['+text+']('+target+')';
}
