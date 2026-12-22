import { requestUrl } from 'obsidian';
import { isAutoFetchSafeUrl } from '../link-title';

export const imageByteLimit=20_000_000;

export function externalImages(links:Iterable<string>){
 return [...new Set(links)].filter(link=>/^https?:\/\//i.test(link)&&isAutoFetchSafeUrl(link));
}

function bitmap(bytes:ArrayBuffer){
 if(bytes.byteLength>imageByteLimit)return false;
 const header=new Uint8Array(bytes,0,Math.min(12,bytes.byteLength));
 const magic=String.fromCharCode(...header);
 return magic.startsWith('\x89PNG\r\n\x1a\n')||magic.startsWith('\xff\xd8\xff')||
  /^(?:GIF8[79]a|BM|RIFF....WEBP|....ftypavi[fs])/s.test(magic);
}

export async function loadExternalImages(links:string[],accept:(url:string,bytes:ArrayBuffer)=>Promise<void>,cancelled:()=>boolean){
 const queue=links.values();
 const deadline=Date.now()+30_000;
 const worker=async()=>{
  while(!cancelled()&&Date.now()<deadline){
   const url=queue.next().value;
   if(!url)return;
   let timer:number|undefined;
   try{
    const timeout=new Promise<null>(resolve=>{timer=window.setTimeout(()=>resolve(null),Math.min(12_000,deadline-Date.now()));});
    const response=await Promise.race([requestUrl({url,method:'GET',throw:false}),timeout]);
    if(!response)continue;
    if(!cancelled()&&response.status===200&&bitmap(response.arrayBuffer))await accept(url,response.arrayBuffer);
   }catch{continue;}
   finally{window.clearTimeout(timer);}
  }
 };
 await Promise.all([worker(),worker()]);
}
