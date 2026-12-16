import { localCalendarDate } from './calendar';
import type { HomeDataService } from './data-service';
import { hasTag, markdownTags, recordProseTokens, type WikiLink } from './markdown-tokens';
import type { RecordEntry } from './record-service';
import { evaluateNoteFrontmatter, type VaultDigestState, type VaultReviewSort, type VaultReviewStatusFilter } from './review-frontmatter';
import { defaultReviewFrontmatter, type ReviewFrontmatterSettings } from './settings';

const NON_ASCII=/[^\x20-\x7e]/;
const ZH_COLLATOR=new Intl.Collator('zh-CN');
function compareTextZh(a:string,b:string):number {
 if(a===b)return 0;
 if(!NON_ASCII.test(a)&&!NON_ASCII.test(b))return a<b?-1:1;
 return ZH_COLLATOR.compare(a,b);
}

const recordTokenCache=new WeakMap<RecordEntry,{text:string;tokens:{tags:string[];links:WikiLink[]}}>();
const mentionCache=new WeakMap<HomeDataService,WeakMap<RecordEntry,{text:string;path:string;treeVer:number;policyVer:number;hasCand:boolean;notes:string[]}>>();
const topicsCache=new WeakMap<HomeDataService,{ref:readonly RecordEntry[];records:readonly RecordEntry[];treeVer:number;policyVer:number;hasCand:boolean;tags:[string,number][];notes:[string,number][]}>();

function cachedRecordTokens(record:RecordEntry){
 const hit=recordTokenCache.get(record);
 if(hit&&hit.text===record.text)return hit.tokens;
 const tokens=recordProseTokens(record.text);
 recordTokenCache.set(record,{text:record.text,tokens});
 return tokens;
}

function recordMentionPathsCached(record:RecordEntry,data:HomeDataService):readonly string[]{
 const tokens=cachedRecordTokens(record);
 if(!tokens.links.length)return [];
 const treeVer=data.treeVersion;
 const policyVer=data.policyVersion;
 const hasCand=data.hasLinkCandidates();
 let byRecord=mentionCache.get(data);
 if(!byRecord){byRecord=new WeakMap();mentionCache.set(data,byRecord);}
 const cached=byRecord.get(record);
 if(cached&&cached.text===record.text&&cached.path===record.path&&cached.treeVer===treeVer&&cached.policyVer===policyVer&&cached.hasCand===hasCand){
  return cached.notes;
 }
 const found=new Set<string>();
 for(const link of tokens.links){
  const target=data.resolveLink(link.target,record.path);
  if(target&&/\.md$/i.test(target.path)&&data.allowed(target.path))found.add(target.path);
 }
 const notes=[...found];
 byRecord.set(record,{text:record.text,path:record.path,treeVer,policyVer,hasCand,notes});
 return notes;
}

export function recordMentionPaths(record:RecordEntry,data:HomeDataService):string[]{
 return [...recordMentionPathsCached(record,data)];
}

export function recordTopics(records:readonly RecordEntry[],data:HomeDataService){
 const treeVer=data.treeVersion;
 const policyVer=data.policyVersion;
 const hasCand=data.hasLinkCandidates();
 const prev=topicsCache.get(data);
 if(prev&&prev.treeVer===treeVer&&prev.policyVer===policyVer&&prev.hasCand===hasCand){
  let same=prev.ref===records;
  if(!same&&prev.records.length===records.length){
   same=true;
   for(let i=0;i<records.length;i++){
    if(prev.records[i]!==records[i]){same=false;break;}
   }
  }
  if(same)return {tags:prev.tags.map(([k,v])=>[k,v] as [string,number]),notes:prev.notes.map(([k,v])=>[k,v] as [string,number])};
 }
 const tags=new Map<string,number>();
 const notes=new Map<string,number>();
 const add=(counts:Map<string,number>,key:string)=>counts.set(key,(counts.get(key)??0)+1);
 for(const record of records){
  if(!data.allowed(record.path))continue;
  for(const tag of cachedRecordTokens(record).tags)add(tags,tag);
  for(const note of recordMentionPathsCached(record,data))add(notes,note);
 }
 const sorted=(counts:Map<string,number>)=>[...counts].sort(([left,a],[right,b])=>b-a||compareTextZh(left,right));
 const result={tags:sorted(tags),notes:sorted(notes)};
 topicsCache.set(data,{
  ref:records,
  records:[...records],
  treeVer,
  policyVer,
  hasCand,
  tags:result.tags.map(([k,v])=>[k,v] as [string,number]),
  notes:result.notes.map(([k,v])=>[k,v] as [string,number]),
 });
 return result;
}

export function historicalRecords(records:readonly RecordEntry[],today:string){
 const year=today.slice(0,4);
 const older=records.filter(record=>record.date.slice(0,4)<year);
 const exact=older.filter(record=>record.date.slice(5)===today.slice(5));
 return exact.length?{records:exact,fallback:false}:{records:older.filter(record=>record.date.slice(5,7)===today.slice(5,7)),fallback:true};
}

export interface ReviewSampleOptions {
 before:string;
 tag?:string;
 note?:string;
 starredOnly?:boolean;
 data?:HomeDataService;
}

export function reviewSample(records:readonly RecordEntry[],before:string,tag:string,previous:readonly RecordEntry[],random=Math.random,extra?:{note?:string;starredOnly?:boolean;data?:HomeDataService}):RecordEntry[]{
 const pool=records.filter(record=>{
  if(before&&record.date>before)return false;
  if(tag&&!hasTag(markdownTags(record.text),tag))return false;
  if(extra?.starredOnly&&!record.starred)return false;
  if(extra?.note&&extra.data&&!recordMentionPaths(record,extra.data).includes(extra.note))return false;
  return true;
 });
 const first=pool.filter(row=>!previous.includes(row));
 const recent=pool.filter(row=>previous.includes(row));
 const result:RecordEntry[]=[];
 for(const candidates of [first,recent]){
  while(result.length<4&&candidates.length){
   const i=Math.floor(random()*candidates.length);
   result.push(candidates.splice(i,1)[0]);
  }
 }
 return result;
}

export interface VaultReviewNote {
 path:string;
 name:string;
 folder:string;
 excerpt:string;
 mtime:number;
 digestState:VaultDigestState;
 statusText?:string;
 missingProp:boolean;
 deferredUntil?:string;
 created?:string;
 sourceUrl?:string;
 tags:string[];
}

export interface VaultReviewQueryResult {
 items:VaultReviewNote[];
 totalInFilter:number;
 counts:{undigested:number;digested:number;deferred:number;total:number};
 folders:string[];
}

export async function listReviewNotes(data:HomeDataService,folders:readonly string[]){
 const allowed=[...new Set(folders.filter(folder=>data.allowed(folder)))];
 const roots=allowed.filter(folder=>!allowed.some(parent=>folder.startsWith(parent+'/')));
 const batches=await Promise.allSettled(roots.map(folder=>data.list(folder)));
 const unique=new Map<string,{path:string;mtime:number}>();
 for(const batch of batches){
  if(batch.status!=='fulfilled')continue;
  for(const entry of batch.value){
   if(entry.folder||!/\.md$/i.test(entry.path)||!data.allowed(entry.path))continue;
   unique.set(entry.path,{path:entry.path,mtime:entry.mtime??0});
  }
 }
 return {entries:[...unique.values()],failed:batches.some(batch=>batch.status==='rejected')};
}

function noteSortKey(created:string|undefined,mtime:number):string {
 if(created)return created;
 if(mtime>0)return localCalendarDate(mtime);
 return '';
}

interface CachedReviewPool {
 availableFolders:string[];
 entries:{item:{path:string;mtime:number};info:ReturnType<typeof evaluateNoteFrontmatter>;sortKey:string}[];
}
const reviewPoolCache=new WeakMap<HomeDataService,Map<string,Promise<CachedReviewPool>>>();
const REVIEW_POOL_LRU_LIMIT=8;

async function getEvaluatedReviewPool(
 data:HomeDataService,
 folders:readonly string[],
 rule:ReviewFrontmatterSettings,
 today:string
):Promise<CachedReviewPool>{
 const folderOf=(path:string)=>{const slash=path.lastIndexOf('/');return slash>0?path.slice(0,slash):'';};
 const key=JSON.stringify([data.treeVersion,data.contentVersion,data.policyVersion,today,rule,rule.enabled?null:folders]);
 let lru=reviewPoolCache.get(data);
 if(!lru){lru=new Map();reviewPoolCache.set(data,lru);}
 const hit=lru.get(key);
 if(hit){
  lru.delete(key);
  lru.set(key,hit);
  return hit;
 }
 while(lru.size>=REVIEW_POOL_LRU_LIMIT){
  const oldest=lru.keys().next().value;
  if(oldest===undefined)break;
  lru.delete(oldest);
 }
 const pending=(async()=>{
  if(rule.enabled){
   const entries=(await data.list()).filter(entry=>!entry.folder&&/\.md$/i.test(entry.path)&&data.allowed(entry.path)).map(entry=>({path:entry.path,mtime:entry.mtime??0}));
   const allEvaluated=await Promise.all(entries.map(async item=>{
    const fm=await data.metadata(item.path).catch(()=>({} as Record<string,unknown>));
    const info=evaluateNoteFrontmatter(fm,rule,today);
    return {item,info,sortKey:noteSortKey(info.created,item.mtime)};
   }));
   const tracked=allEvaluated.filter(entry=>entry.info.state!=='untracked');
   const availableFolders=[...new Set(tracked.map(entry=>folderOf(entry.item.path)).filter(Boolean))].sort(compareTextZh);
   return {availableFolders,entries:tracked};
  }
  const {entries:all}=await listReviewNotes(data,folders);
  const availableFolders=[...new Set(folders.filter(folder=>data.allowed(folder)))];
  const entries=await Promise.all(all.map(async item=>{
   const fm=await data.metadata(item.path).catch(()=>({} as Record<string,unknown>));
   const info=evaluateNoteFrontmatter(fm,rule,today);
   return {item,info,sortKey:noteSortKey(info.created,item.mtime)};
  }));
  return {availableFolders,entries};
 })();
 lru.set(key,pending);
 try{
  return await pending;
 }catch(error){
  if(lru.get(key)===pending)lru.delete(key);
  throw error;
 }
}

export async function queryVaultReviewNotes(
 data:HomeDataService,
 folders:readonly string[],
 rule:ReviewFrontmatterSettings=defaultReviewFrontmatter(),
 options:{
  today:string;
  filter?:VaultReviewStatusFilter;
  sort?:VaultReviewSort;
  folder?:string;
  previous?:readonly string[];
  page?:number;
  count?:number;
  random?:()=>number;
 }
):Promise<VaultReviewQueryResult> {
 const {availableFolders,entries}=await getEvaluatedReviewPool(data,folders,rule,options.today);
 const selectedFolder=options.folder&&availableFolders.includes(options.folder)?options.folder:undefined;
 const evaluated=selectedFolder?entries.filter(entry=>entry.item.path.startsWith(selectedFolder+'/')):entries;
 const counts={undigested:0,digested:0,deferred:0,total:evaluated.length};
 for(const entry of evaluated){
  if(entry.info.state==='digested')counts.digested++;
  else if(entry.info.state==='deferred')counts.deferred++;
  else if(entry.info.state==='undigested')counts.undigested++;
 }
 const wanted=rule.enabled?(options.filter??'undigested'):'undigested';
 const pool=evaluated.filter(entry=>entry.info.state===wanted);
 const count=options.count??3;
 const sort=options.sort??'random';
 const random=options.random??Math.random;
 let picked:typeof evaluated=[];
 if(sort==='random'){
  const prev=options.previous??[];
  const first=pool.filter(entry=>!prev.includes(entry.item.path));
  const recent=pool.filter(entry=>prev.includes(entry.item.path));
  for(const bucket of [first,recent]){
   const copy=[...bucket];
   while(picked.length<count&&copy.length){
    const idx=Math.floor(random()*copy.length);
    picked.push(copy.splice(idx,1)[0]);
   }
  }
 }else{
  const ordered=[...pool].sort((a,b)=>{
   if(a.sortKey!==b.sortKey)return sort==='oldest'?(a.sortKey<b.sortKey?-1:1):(b.sortKey<a.sortKey?-1:1);
   return compareTextZh(a.item.path,b.item.path);
  });
  const pages=Math.max(1,Math.ceil(ordered.length/count));
  const page=((options.page??0)%pages+pages)%pages;
  picked=ordered.slice(page*count,(page+1)*count);
 }
 const items:VaultReviewNote[]=[];
 for(const {item,info} of picked){
  try{
   let excerpt='';
   if(info.description){
    const cleanDesc=data.sanitize(info.description,item.path).text.replace(/\s+/g,' ').trim();
    excerpt=cleanDesc.length>200?cleanDesc.slice(0,200)+'…':cleanDesc;
   }
   if(!excerpt){
    const raw=await data.read(item.path);
    const withoutFm=raw.replace(/^\uFEFF?---[\s\S]*?\r?\n---\r?\n?/,'').trim();
    const clean=data.sanitize(withoutFm,item.path).text.replace(/\s+/g,' ').trim();
    excerpt=clean.length>180?clean.slice(0,180)+'…':clean;
   }
   const slash=item.path.lastIndexOf('/');
   items.push({
    path:item.path,
    name:item.path.slice(slash+1).replace(/\.md$/i,''),
    folder:slash>0?item.path.slice(0,slash):'',
    excerpt,
    mtime:item.mtime,
    digestState:info.state,
    ...(info.statusText?{statusText:info.statusText}:{}),
    missingProp:info.missingProp,
    ...(info.deferredUntil?{deferredUntil:info.deferredUntil}:{}),
    ...(info.created?{created:info.created}:{}),
    ...(info.sourceUrl?{sourceUrl:info.sourceUrl}:{}),
    tags:info.tags,
   });
  }catch{void 0;}
 }
 return {items,totalInFilter:pool.length,counts,folders:availableFolders};
}

export async function sampleVaultNotes(
 data:HomeDataService,
 folders:readonly string[],
 previous:readonly string[],
 count=3,
 random=Math.random
):Promise<VaultReviewNote[]> {
 const result=await queryVaultReviewNotes(data,folders,{...defaultReviewFrontmatter(),enabled:false},{today:'',previous,count,random});
 return result.items;
}
