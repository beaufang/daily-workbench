import { calendarDay } from './calendar';
import type { HomeDataService } from './data-service';
import type { ReviewFrontmatterSettings } from './settings';
import { SourceError } from './source';

export type VaultDigestState='undigested'|'digested'|'deferred'|'untracked';
export type VaultReviewSort='random'|'oldest'|'newest';
export type VaultReviewStatusFilter='undigested'|'digested'|'deferred';

export interface VaultNoteFrontmatterInfo {
 state:VaultDigestState;
 statusText?:string;
 missingProp:boolean;
 deferredUntil?:string;
 created?:string;
 description?:string;
 sourceUrl?:string;
 tags:string[];
}

export function coerceFrontmatterWriteValue(raw:string):string|boolean {
 const trimmed=raw.trim();
 const lower=trimmed.toLocaleLowerCase();
 if(lower==='true')return true;
 if(lower==='false')return false;
 return trimmed||'done';
}

function readPropertyCaseInsensitive(fm:Record<string,unknown>,key:string):{actualKey:string;value:unknown}|undefined {
 if(!key)return undefined;
 if(Object.hasOwn(fm,key))return {actualKey:key,value:fm[key]};
 const target=key.toLocaleLowerCase();
 for(const candidate of Object.keys(fm)){
  if(candidate.toLocaleLowerCase()===target)return {actualKey:candidate,value:fm[candidate]};
 }
 return undefined;
}

function normalizeDateValue(raw:unknown):string|undefined {
 if(raw instanceof Date&&!Number.isNaN(raw.getTime()))return raw.toISOString().slice(0,10);
 if(typeof raw==='string'){
  const trimmed=raw.trim();
  const direct=calendarDay(trimmed.slice(0,10));
  if(direct)return direct;
 }
 return undefined;
}

function safeSourceUrl(raw:unknown):string|undefined {
 if(typeof raw!=='string')return undefined;
 const trimmed=raw.trim();
 if(!/^https?:\/\//i.test(trimmed))return undefined;
 try{
  const parsed=new URL(trimmed);
  if(parsed.username||parsed.password)return undefined;
  return parsed.href;
 }catch{return undefined;}
}

function extractTags(raw:unknown):string[] {
 const list=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/[\s,，]+/):[];
 const result:string[]=[];
 for(const item of list){
  if(typeof item!=='string')continue;
  const clean=item.trim().replace(/^#/,'');
  if(clean&&!result.includes(clean))result.push(clean);
  if(result.length>=3)break;
 }
 return result;
}

function valueTokens(raw:unknown):string[] {
 if(raw===undefined||raw===null)return [];
 if(typeof raw==='boolean')return [raw?'true':'false'];
 if(typeof raw==='number'&&Number.isFinite(raw))return [String(raw)];
 if(typeof raw==='string'){
  const trimmed=raw.trim();
  return trimmed?[trimmed]:[];
 }
 if(Array.isArray(raw))return raw.flatMap(valueTokens);
 return [];
}

export function evaluateNoteFrontmatter(
 fm:Record<string,unknown>,
 rule:ReviewFrontmatterSettings,
 today:string
):VaultNoteFrontmatterInfo {
 const created=normalizeDateValue(readPropertyCaseInsensitive(fm,'created')?.value??readPropertyCaseInsensitive(fm,'date')?.value);
 const rawDesc=readPropertyCaseInsensitive(fm,'description')?.value??readPropertyCaseInsensitive(fm,'summary')?.value;
 const description=typeof rawDesc==='string'&&rawDesc.trim()?rawDesc.trim():undefined;
 const sourceUrl=safeSourceUrl(readPropertyCaseInsensitive(fm,'source')?.value??readPropertyCaseInsensitive(fm,'url')?.value);
 const tags=extractTags(readPropertyCaseInsensitive(fm,'tags')?.value);

 if(!rule.enabled){
  return {state:'undigested',missingProp:false,created,description,sourceUrl,tags};
 }

 const propMatch=readPropertyCaseInsensitive(fm,rule.property);
 const tokens=valueTokens(propMatch?.value);
 const missingProp=tokens.length===0;
 if(missingProp){
  return {state:'untracked',missingProp:true,created,description,sourceUrl,tags};
 }
 const deferMatch=rule.deferProperty?readPropertyCaseInsensitive(fm,rule.deferProperty):undefined;
 const deferDate=normalizeDateValue(deferMatch?.value);
 const deferredUntil=deferDate&&today&&deferDate>today?deferDate:undefined;

 const pendingSet=new Set(rule.pendingValues.map(item=>item.toLocaleLowerCase()));
 const isPending=tokens.some(token=>pendingSet.has(token.toLocaleLowerCase()));
 const statusText=tokens[0];

 let state:VaultDigestState='undigested';
 if(!isPending)state='digested';
 else if(deferredUntil)state='deferred';

 return {state,statusText,missingProp,deferredUntil,created,description,sourceUrl,tags};
}

function formatYamlScalar(value:string|boolean):string {
 if(typeof value==='boolean')return value?'true':'false';
 if(/^[a-zA-Z0-9._-]+$/.test(value)&&!/^(?:true|false|null|yes|no|on|off)$/i.test(value))return value;
 return JSON.stringify(value);
}

function patchFrontmatterText(text:string,updates:readonly {key:string;value:string|boolean|undefined}[]):string {
 const nl=text.includes('\r\n')?'\r\n':'\n';
 const bom=text.startsWith('\uFEFF')?'\uFEFF':'';
 const content=bom?text.slice(1):text;
 const fmMatch=content.match(/^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/);
 let lines:string[];
 let rest:string;
 if(fmMatch){
  lines=fmMatch[1].split(/\r?\n/);
  rest=content.slice(fmMatch[0].length);
 }else{
  lines=[];
  rest=content?nl+content:'';
 }
 for(const {key,value} of updates){
  const escaped=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const matcher=new RegExp('^'+escaped+'\\s*:.*$');
  const index=lines.findIndex(line=>matcher.test(line));
  if(value===undefined){
   if(index>=0)lines.splice(index,1);
  }else{
   const nextLine=key+': '+formatYamlScalar(value);
   if(index>=0)lines[index]=nextLine;
   else lines.push(nextLine);
  }
 }
 if(!lines.length&&!fmMatch)return text;
 return bom+'---'+nl+lines.join(nl)+nl+'---'+rest;
}

function cloneProp(value:unknown):unknown {
 if(value===undefined||value===null||typeof value!=='object')return value;
 return structuredClone(value);
}

function samePropValue(a:unknown,b:unknown):boolean {
 if(a===b)return true;
 if(a===undefined||b===undefined)return false;
 return JSON.stringify(a)===JSON.stringify(b);
}

export type VaultDigestAction={kind:'digest'}|{kind:'undigest'}|{kind:'defer';until:string}|{kind:'undefer'};

export async function updateVaultNoteDigest(
 data:HomeDataService,
 path:string,
 rule:ReviewFrontmatterSettings,
 action:VaultDigestAction
):Promise<{undo:()=>Promise<void>;writtenValue?:string|boolean}> {
 if(!data.allowed(path))throw new SourceError('forbidden');
 const propKey=rule.property;
 const deferKey=rule.deferProperty;
 const beforeFm=await data.metadata(path).catch(()=>({} as Record<string,unknown>));
 const propHit=readPropertyCaseInsensitive(beforeFm,propKey);
 const targetPropKey=propHit?.actualKey??propKey;
 const hadProp=propHit!==undefined;
 const prevProp=cloneProp(propHit?.value);
 const deferHit=deferKey?readPropertyCaseInsensitive(beforeFm,deferKey):undefined;
 const targetDeferKey=deferHit?.actualKey??deferKey;
 const hadDefer=deferHit!==undefined;
 const prevDefer=cloneProp(deferHit?.value);

 let writtenProp:string|boolean|undefined;
 let touchProp=false;
 let writtenDefer:string|undefined;
 let touchDefer=false;

 const boolMode=typeof prevProp==='boolean'||(rule.pendingValues.length>0&&rule.pendingValues.every(value=>value.toLocaleLowerCase()==='false'));

 if(action.kind==='digest'){
  touchProp=true;
  writtenProp=boolMode?true:'done';
  if(deferKey&&hadDefer){touchDefer=true;writtenDefer=undefined;}
 }else if(action.kind==='undigest'){
  touchProp=true;
  writtenProp=boolMode?false:coerceFrontmatterWriteValue(rule.pendingValues[0]||'todo');
  if(deferKey&&hadDefer){touchDefer=true;writtenDefer=undefined;}
 }else if(action.kind==='defer'){
  if(!deferKey)throw new SourceError('conflict');
  touchDefer=true;
  writtenDefer=action.until;
 }else{
  if(!deferKey)throw new SourceError('conflict');
  touchDefer=true;
  writtenDefer=undefined;
 }

 const applyWrite=async(mutate:(fm:Record<string,unknown>)=>void,fallbackUpdates:{key:string;value:string|boolean|undefined}[])=>{
  if(data.hasFrontmatterWriter()){
   await data.updateFrontmatter(path,mutate);
  }else{
   await data.process(path,text=>patchFrontmatterText(text,fallbackUpdates));
  }
 };

 const forwardUpdates:{key:string;value:string|boolean|undefined}[]=[];
 if(touchProp)forwardUpdates.push({key:targetPropKey,value:writtenProp});
 if(touchDefer&&targetDeferKey)forwardUpdates.push({key:targetDeferKey,value:writtenDefer});

 await applyWrite(fm=>{
  if(touchProp){
   if(writtenProp===undefined)delete fm[targetPropKey];
   else fm[targetPropKey]=writtenProp;
  }
  if(touchDefer&&targetDeferKey){
   if(writtenDefer===undefined)delete fm[targetDeferKey];
   else fm[targetDeferKey]=writtenDefer;
  }
 },forwardUpdates);

 let undone=false;
 const undo=async()=>{
  if(undone)throw Error('该操作已撤销');
  if(!data.allowed(path))throw new SourceError('forbidden');
  if(data.hasFrontmatterWriter()){
   await data.updateFrontmatter(path,fm=>{
    if(touchProp&&!samePropValue(fm[targetPropKey],writtenProp))throw new SourceError('stale');
    if(touchDefer&&targetDeferKey&&!samePropValue(fm[targetDeferKey],writtenDefer))throw new SourceError('stale');
    if(touchProp){
     if(!hadProp)delete fm[targetPropKey];
     else fm[targetPropKey]=cloneProp(prevProp);
    }
    if(touchDefer&&targetDeferKey){
     if(!hadDefer)delete fm[targetDeferKey];
     else fm[targetDeferKey]=cloneProp(prevDefer);
    }
   });
  }else{
   const revertUpdates:{key:string;value:string|boolean|undefined}[]=[];
   if(touchProp)revertUpdates.push({key:targetPropKey,value:hadProp?(typeof prevProp==='boolean'||typeof prevProp==='string'?prevProp:String(prevProp)):undefined});
   if(touchDefer&&targetDeferKey)revertUpdates.push({key:targetDeferKey,value:hadDefer?String(prevDefer):undefined});
   await data.process(path,text=>patchFrontmatterText(text,revertUpdates));
  }
  undone=true;
 };

 return {undo,writtenValue:touchProp?writtenProp:writtenDefer};
}
