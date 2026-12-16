import { requestUrl } from 'obsidian';
import { extractPageTitle, isAutoFetchSafeUrl } from './link-title';

const TITLE_TIMEOUT_MS=8000;

export async function fetchLinkTitle(url:string):Promise<string|null>{
	if(!isAutoFetchSafeUrl(url))return null;
	let timer:number|undefined;
	try{
		const timeout=new Promise<null>(resolve=>{timer=window.setTimeout(()=>resolve(null),TITLE_TIMEOUT_MS);});
		const response=await Promise.race([requestUrl({url,method:'GET',throw:false}),timeout]);
		if(!response||response.status>=400)return null;
		return extractPageTitle(response.text??'');
	}catch{return null;}
	finally{if(timer!==undefined)window.clearTimeout(timer);}
}
