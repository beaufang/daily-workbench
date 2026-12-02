import { requestUrl } from 'obsidian';
import { extractPageTitle } from './link-title';

const TITLE_TIMEOUT_MS=8000;

export async function fetchLinkTitle(url:string):Promise<string|null>{
	try{
		const timeout=new Promise<null>(resolve=>{const timer=setTimeout(()=>resolve(null),TITLE_TIMEOUT_MS);if(typeof timer==='object')timer.unref();});
		const response=await Promise.race([requestUrl({url,method:'GET',throw:false}),timeout]);
		if(!response||response.status>=400)return null;
		return extractPageTitle(response.text??'');
	}catch{return null;}
}
