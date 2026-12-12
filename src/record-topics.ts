import type { HomeDataService } from './data-service';
import { hasTag, markdownTags, wikiLinks } from './markdown-tokens';
import type { RecordEntry } from './record-service';

export function recordMentionPaths(record:RecordEntry,data:HomeDataService):string[]{
 const found=new Set<string>();
 for(const link of wikiLinks(record.text)){
  const target=data.resolveLink(link.target,record.path);
  if(target&&/\.md$/i.test(target.path)&&data.allowed(target.path))found.add(target.path);
 }
 return [...found];
}

export function recordTopics(records:readonly RecordEntry[],data:HomeDataService){
 const tags=new Map<string,number>();
 const notes=new Map<string,number>();
 const add=(counts:Map<string,number>,key:string)=>counts.set(key,(counts.get(key)??0)+1);
 for(const record of records){
  if(!data.allowed(record.path))continue;
  for(const tag of markdownTags(record.text))add(tags,tag);
  for(const note of recordMentionPaths(record,data))add(notes,note);
 }
 const sorted=(counts:Map<string,number>)=>[...counts].sort(([left,a],[right,b])=>b-a||left.localeCompare(right,'zh-CN'));
 return {tags:sorted(tags),notes:sorted(notes)};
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

export async function sampleVaultNotes(
 data:HomeDataService,
 folders:readonly string[],
 previous:readonly string[],
 count=3,
 random=Math.random
):Promise<VaultReviewNote[]> {
 const {entries:all}=await listReviewNotes(data,folders);
 const first=all.filter(item=>!previous.includes(item.path));
 const recent=all.filter(item=>previous.includes(item.path));
 const picked:{path:string;mtime:number}[]=[];
 for(const pool of [first,recent]){
  const copy=[...pool];
  while(picked.length<count&&copy.length){
   const idx=Math.floor(random()*copy.length);
   picked.push(copy.splice(idx,1)[0]);
  }
 }
 const notes:VaultReviewNote[]=[];
 for(const item of picked){
  try{
   const raw=await data.read(item.path);
   const withoutFm=raw.replace(/^\uFEFF?---[\s\S]*?\r?\n---\r?\n?/,'').trim();
   const clean=data.sanitize(withoutFm,item.path).text.replace(/\s+/g,' ').trim();
   const excerpt=clean.length>180?clean.slice(0,180)+'…':clean;
   const slash=item.path.lastIndexOf('/');
   notes.push({
    path:item.path,
    name:item.path.slice(slash+1).replace(/\.md$/i,''),
    folder:slash>0?item.path.slice(0,slash):'',
    excerpt,
    mtime:item.mtime,
   });
  }catch{void 0;}
 }
 return notes;
}
