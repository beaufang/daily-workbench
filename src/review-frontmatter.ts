import { calendarDay, localCalendarDate } from './calendar';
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
 if(raw instanceof Date&&!Number.isNaN(raw.getTime()))return localCalendarDate(raw);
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

function formatYamlScalar(value:unknown):string {
 if(value===null)return 'null';
 if(typeof value==='boolean')return value?'true':'false';
 if(typeof value==='number'&&Number.isFinite(value))return String(value);
 const stringifiable=value as {toString():string};
 const text=String(stringifiable);
 if(/^[a-zA-Z0-9._-]+$/.test(text)&&!/^(?:true|false|null|yes|no|on|off)$/i.test(text))return text;
 return JSON.stringify(text);
}

function formatYamlEntry(key:string,value:unknown):string[] {
 if(Array.isArray(value)){
  if(!value.length)return [key+': []'];
  return [key+':',...value.map(item=>'  - '+formatYamlScalar(item))];
 }
 return [key+': '+formatYamlScalar(value)];
}

function propertySpanEnd(lines:readonly string[],start:number):number {
 let end=start+1;
 while(end<lines.length){
  const line=lines[end];
  if(/^[ \t]+(?:\S|$)/.test(line)||/^-[ \t]/.test(line)||line==='-'){end++;continue;}
  if(!line.trim()){
   let look=end+1;
   while(look<lines.length&&!lines[look].trim())look++;
   if(look<lines.length&&(/^[ \t]+\S/.test(lines[look])||/^-[ \t]/.test(lines[look])||lines[look]==='-')){end++;continue;}
  }
  break;
 }
 return end;
}

function patchFrontmatterText(text:string,updates:readonly {key:string;value:unknown}[]):string {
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
  const matcher=new RegExp('^'+escaped+'\\s*:(?:\\s.*)?$');
  const index=lines.findIndex(line=>matcher.test(line));
  const spanEnd=index>=0?propertySpanEnd(lines,index):index;
  if(value===undefined){
   if(index>=0)lines.splice(index,spanEnd-index);
  }else{
   const nextLines=formatYamlEntry(key,value);
   if(index>=0)lines.splice(index,spanEnd-index,...nextLines);
   else lines.push(...nextLines);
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

function planVaultDigest(
 fm:Record<string,unknown>,
 propKey:string,
 deferKey:string|undefined,
 rule:ReviewFrontmatterSettings,
 action:VaultDigestAction
) {
 const propHit=readPropertyCaseInsensitive(fm,propKey);
 const targetPropKey=propHit?.actualKey??propKey;
 const hadProp=propHit!==undefined;
 const prevProp=cloneProp(propHit?.value);
 const deferHit=deferKey?readPropertyCaseInsensitive(fm,deferKey):undefined;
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
 return {targetPropKey,hadProp,prevProp,targetDeferKey,hadDefer,prevDefer,writtenProp,touchProp,writtenDefer,touchDefer};
}

export async function updateVaultNoteDigest(
 data:HomeDataService,
 path:string,
 rule:ReviewFrontmatterSettings,
 action:VaultDigestAction
):Promise<{undo:()=>Promise<void>;writtenValue?:string|boolean}> {
 if(!data.allowed(path))throw new SourceError('forbidden');
 const propKey=rule.property;
 const deferKey=rule.deferProperty;
 if((action.kind==='defer'||action.kind==='undefer')&&!deferKey)throw new SourceError('conflict');

 let plan!:ReturnType<typeof planVaultDigest>;

 if(data.hasFrontmatterWriter()){
  await data.updateFrontmatter(path,fm=>{
   plan=planVaultDigest(fm,propKey,deferKey,rule,action);
   if(plan.touchProp){
    if(plan.writtenProp===undefined)delete fm[plan.targetPropKey];
    else fm[plan.targetPropKey]=plan.writtenProp;
   }
   if(plan.touchDefer&&plan.targetDeferKey){
    if(plan.writtenDefer===undefined)delete fm[plan.targetDeferKey];
    else fm[plan.targetDeferKey]=plan.writtenDefer;
   }
  });
 }else{
  const beforeFm=await data.metadata(path).catch(()=>({}));
  plan=planVaultDigest(beforeFm,propKey,deferKey,rule,action);
  const forwardUpdates:{key:string;value:unknown}[]=[];
  if(plan.touchProp)forwardUpdates.push({key:plan.targetPropKey,value:plan.writtenProp});
  if(plan.touchDefer&&plan.targetDeferKey)forwardUpdates.push({key:plan.targetDeferKey,value:plan.writtenDefer});
  await data.process(path,text=>patchFrontmatterText(text,forwardUpdates));
 }

 let undone=false;
 const undo=async()=>{
  if(undone)throw Error('该操作已撤销');
  if(!data.allowed(path))throw new SourceError('forbidden');
  if(data.hasFrontmatterWriter()){
   await data.updateFrontmatter(path,fm=>{
    if(plan.touchProp&&!samePropValue(fm[plan.targetPropKey],plan.writtenProp))throw new SourceError('stale');
    if(plan.touchDefer&&plan.targetDeferKey&&!samePropValue(fm[plan.targetDeferKey],plan.writtenDefer))throw new SourceError('stale');
    if(plan.touchProp){
     if(!plan.hadProp)delete fm[plan.targetPropKey];
     else fm[plan.targetPropKey]=cloneProp(plan.prevProp);
    }
    if(plan.touchDefer&&plan.targetDeferKey){
     if(!plan.hadDefer)delete fm[plan.targetDeferKey];
     else fm[plan.targetDeferKey]=cloneProp(plan.prevDefer);
    }
   });
  }else{
   const revertUpdates:{key:string;value:unknown}[]=[];
   if(plan.touchProp)revertUpdates.push({key:plan.targetPropKey,value:plan.hadProp?cloneProp(plan.prevProp):undefined});
   if(plan.touchDefer&&plan.targetDeferKey)revertUpdates.push({key:plan.targetDeferKey,value:plan.hadDefer?cloneProp(plan.prevDefer):undefined});
   await data.process(path,text=>patchFrontmatterText(text,revertUpdates));
  }
  undone=true;
 };

 return {undo,writtenValue:plan.touchProp?plan.writtenProp:plan.writtenDefer};
}
