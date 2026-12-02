const URL_PATTERN=/^https?:\/\/\S+$/i;
const TITLE_PATTERN=/<title[^>]*>([\s\S]*?)<\/title>/i;
const NAMED_ENTITIES:Record<string,string>= {'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' '};
const ENTITY_PATTERN=/&(?:amp|lt|gt|quot|apos|nbsp|#[xX]?[0-9a-fA-F]+);/g;
const TITLE_LIMIT=120;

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
	const text=title.replace(/[\[\]]/g,'\\$&');
	const target=url.replace(/ /g,'%20').replace(/\(/g,'%28').replace(/\)/g,'%29');
	return '['+text+']('+target+')';
}
