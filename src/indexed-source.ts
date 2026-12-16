import type { HomeDataService } from './data-service';
import { SourceError } from './source';

export type IndexedFile<T>={ok:true;items:T}|{ok:false};
export interface IndexedSnapshot<T> {files:IndexedFile<T>[];failures:number}
export interface IndexedReader<T> {collect(force?:boolean):Promise<IndexedSnapshot<T>>}
interface IndexedAdapter<T> {
 isDaily(relative:string,format:string):boolean;
 admit?(relative:string,format:string):boolean;
 parse(text:string,path:string,relative:string,format:string):T|null;
}

export class IndexedSource<T> {
 private tail:Promise<unknown>=Promise.resolve();
 private index=new Map<string,IndexedFile<T>>();
 private dirty=new Set<string>();
 private changed=new Map<string,number>();
 private dropped=new Set<string>();
 private revision=0;
 private epoch=0;
 private mutationVersion=0;
 private lastFailures=0;
 private scanning=false;
 private configKey?:string;
 private cold=true;
 constructor(private readonly data:Pick<HomeDataService,'allowed'|'read'|'stat'|'list'|'invalidate'>&Partial<Pick<HomeDataService,'listDirect'>>,private readonly config:()=>{root:string;format:string},private readonly adapter:IndexedAdapter<T>){}
 get version():number{return this.mutationVersion;}
 get isWarm():boolean{return !this.cold&&this.dirty.size===0&&this.lastFailures===0;}
 run<U>(action:(reader:IndexedReader<T>)=>Promise<U>):Promise<U>{
  const next=this.tail.then(async()=>{
   let active=true;let reads:Promise<unknown>=Promise.resolve();
   const reader:IndexedReader<T>={collect:(force=false)=>{
    if(!active)return Promise.reject(new Error('索引读取已离开写回事务'));
    const result=reads.then(()=>this.collectNow(force));reads=result.catch(()=>{});return result;
   }};
   try{return await action(reader);}finally{active=false;await reads;}
  });
  this.tail=next.catch(()=>{});return next;
 }
 private relativePath(path:string,config:{root:string;format:string}):string|null{
  if(config.root)return path.startsWith(config.root+'/')?path.slice(config.root.length+1):null;
  if(!config.format.includes('/')&&path.includes('/'))return null;
  return path;
 }
 isDaily(path:string){try{return this.inDaily(path);}catch{return false;}}
 inDaily(path:string){return this.inConfig(path,this.config());}
 markDirty(path:string){
  if(!this.data.allowed(path)||!this.isDaily(path)){this.dropPath(path);return;}
  this.changed.set(path,++this.revision);this.dropped.delete(path);this.dirty.add(path);this.mutationVersion++;
 }
 dropPath(path:string){
  const had=this.index.delete(path)||this.dirty.delete(path);
  if(had)this.mutationVersion++;
  if(!had&&!this.cold&&!this.scanning)return;
  this.changed.set(path,++this.revision);this.dropped.add(path);
 }
 invalidate(path:string){this.data.invalidate(path);this.markDirty(path);}
 resetIndex(){this.epoch++;this.mutationVersion++;this.lastFailures=0;this.index.clear();this.dirty.clear();this.changed.clear();this.dropped.clear();this.cold=true;}
 private async scanOne(path:string,relative:string,format:string):Promise<IndexedFile<T>|null>{
  if(this.adapter.admit&&!this.adapter.admit(relative,format))return null;
  try{const items=this.adapter.parse(await this.data.read(path),path,relative,format);return items===null?null:{ok:true,items};}
  catch{return {ok:false};}
 }
 collect(force=false):Promise<IndexedSnapshot<T>>{return this.run(reader=>reader.collect(force));}
 private inConfig(path:string,config:{root:string;format:string}){const rel=this.relativePath(path,config);return rel!==null&&this.adapter.isDaily(rel,config.format);}
 private async resolveEntry(path:string,config:{root:string;format:string},epoch:number,checkExists:boolean):Promise<{skip?:boolean;revision?:number;entry:IndexedFile<T>|null}>{
  const rel=this.relativePath(path,config);
  if(!this.data.allowed(path)||rel===null||!this.adapter.isDaily(rel,config.format)||this.dropped.has(path))return {entry:null};
  const revision=this.changed.get(path);let entry:IndexedFile<T>|null;
  try{
   if(checkExists){const stat=await this.data.stat(path);if(!stat||stat.folder){
    if(epoch===this.epoch&&revision===this.changed.get(path))return {revision,entry:null};
    return {skip:true,entry:null};
   }}
   entry=await this.scanOne(path,rel,config.format);
  }catch{entry={ok:false};}
  if(epoch!==this.epoch||revision!==this.changed.get(path)||this.dropped.has(path))return {skip:true,entry:null};
  if(!this.data.allowed(path))entry=null;
  return {revision,entry};
 }
 private async scanBatch(paths:readonly string[],config:{root:string;format:string},epoch:number,checkExists:boolean):Promise<Array<{path:string;entry:IndexedFile<T>|null;skip?:boolean}>>{
  const results=new Array<{path:string;entry:IndexedFile<T>|null;skip?:boolean}>(paths.length);
  const workers=Math.min(16,paths.length);
  let cursor=0;
  await Promise.all(Array.from({length:workers},async()=>{
   while(cursor<paths.length){
    if(epoch!==this.epoch)return;
    const i=cursor++;
    const path=paths[i];
    if(checkExists)this.dirty.delete(path);
    const resolved=await this.resolveEntry(path,config,epoch,checkExists);
    results[i]={path,entry:resolved.entry,skip:resolved.skip};
   }
  }));
  return results;
 }
 private async collectNow(force:boolean):Promise<IndexedSnapshot<T>>{
  this.scanning=true;
  try{
   let retryFailures=true;let passes=0;
   for(;;){
    if(++passes>4)throw new SourceError('stale');
    const config=this.config();const key=JSON.stringify([config.root,config.format]);
    if(this.configKey!==key){this.resetIndex();this.configKey=key;}
    const epoch=this.epoch;
    if(force||this.cold){
     force=false;this.cold=true;this.dirty.clear();this.changed.clear();this.dropped.clear();
     const next=new Map<string,IndexedFile<T>>();
     const files=!config.root&&!config.format.includes('/')&&this.data.listDirect?await this.data.listDirect(''):await this.data.list(config.root);
     if(epoch!==this.epoch)continue;
     const scanned=await this.scanBatch(files.map(file=>file.path),config,epoch,false);
     if(epoch!==this.epoch)continue;
     for(const item of scanned)if(item&&!item.skip&&item.entry)next.set(item.path,item.entry);
     for(const path of this.dropped)next.delete(path);
     this.index=next;this.cold=false;retryFailures=false;this.mutationVersion++;
    }else{
     const paths=new Set(this.dirty);
     if(retryFailures)for(const [path,entry] of this.index)if(!entry.ok)paths.add(path);
     retryFailures=false;
     if(paths.size){
      const scanned=await this.scanBatch([...paths],config,epoch,true);
      if(epoch!==this.epoch)continue;
      let updated=false;
      for(const item of scanned){
       if(!item||item.skip)continue;
       if(item.entry){this.index.set(item.path,item.entry);updated=true;}
       else if(this.index.delete(item.path))updated=true;
      }
      if(updated)this.mutationVersion++;
     }
    }
    const current=this.config();
    if(JSON.stringify([current.root,current.format])!==key)continue;
    if(this.dirty.size)continue;
    this.changed.clear();this.dropped.clear();
    const files=[...this.index.values()];
    const failures=files.filter(entry=>!entry.ok).length;
    this.lastFailures=failures;
    return {files,failures};
   }
  }finally{this.scanning=false;}
 }
}
