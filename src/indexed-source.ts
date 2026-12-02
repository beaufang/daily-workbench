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
 private configKey?:string;
 private cold=true;
 constructor(private readonly data:Pick<HomeDataService,'allowed'|'read'|'stat'|'list'|'invalidate'>,private readonly config:()=>{root:string;format:string},private readonly adapter:IndexedAdapter<T>){}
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
 isDaily(path:string){try{return this.inDaily(path);}catch{return false;}}
 inDaily(path:string){const config=this.config();return path.startsWith(config.root+'/')&&this.adapter.isDaily(path.slice(config.root.length+1),config.format);}
 markDirty(path:string){
  if(!this.data.allowed(path)||!this.isDaily(path)){this.dropPath(path);return;}
  this.changed.set(path,++this.revision);this.dropped.delete(path);this.dirty.add(path);
 }
 dropPath(path:string){this.changed.set(path,++this.revision);this.dropped.add(path);this.index.delete(path);this.dirty.delete(path);}
 invalidate(path:string){this.data.invalidate(path);this.markDirty(path);}
 resetIndex(){this.epoch++;this.index.clear();this.dirty.clear();this.changed.clear();this.dropped.clear();this.cold=true;}
 private async scanOne(path:string,relative:string,format:string):Promise<IndexedFile<T>|null>{
  if(this.adapter.admit&&!this.adapter.admit(relative,format))return null;
  try{const items=this.adapter.parse(await this.data.read(path),path,relative,format);return items===null?null:{ok:true,items};}
  catch{return {ok:false};}
 }
 collect(force=false):Promise<IndexedSnapshot<T>>{return this.run(reader=>reader.collect(force));}
 private inConfig(path:string,config:{root:string;format:string}){return path.startsWith(config.root+'/')&&this.adapter.isDaily(path.slice(config.root.length+1),config.format);}
 private async scan(path:string,config:{root:string;format:string},epoch:number,target:Map<string,IndexedFile<T>>,checkExists:boolean){
  if(!this.data.allowed(path)||!this.inConfig(path,config)||this.dropped.has(path)){target.delete(path);return;}
  const revision=this.changed.get(path);let entry:IndexedFile<T>|null;
  try{
   if(checkExists){const stat=await this.data.stat(path);if(!stat||stat.folder){
    if(epoch===this.epoch&&revision===this.changed.get(path))target.delete(path);return;
   }}
   entry=await this.scanOne(path,path.slice(config.root.length+1),config.format);
  }catch{entry={ok:false};}
  if(epoch!==this.epoch||revision!==this.changed.get(path)||this.dropped.has(path))return;
  if(!this.data.allowed(path))entry=null;
  if(entry)target.set(path,entry);else target.delete(path);
 }
 private async collectNow(force:boolean):Promise<IndexedSnapshot<T>>{
  let retryFailures=true;let passes=0;
  for(;;){
   if(++passes>4)throw new SourceError('stale');
   const config=this.config();const key=JSON.stringify([config.root,config.format]);
   if(this.configKey!==key){this.resetIndex();this.configKey=key;}
   const epoch=this.epoch;
   if(force||this.cold){
    force=false;this.cold=true;this.dirty.clear();this.changed.clear();this.dropped.clear();
    const next=new Map<string,IndexedFile<T>>();
    const files=await this.data.list(config.root);
    if(epoch!==this.epoch)continue;
    for(const file of files){await this.scan(file.path,config,epoch,next,false);if(epoch!==this.epoch)break;}
    if(epoch!==this.epoch)continue;
    for(const path of this.dropped)next.delete(path);
    this.index=next;this.cold=false;retryFailures=false;
   }else{
    const paths=new Set(this.dirty);
    if(retryFailures)for(const [path,entry] of this.index)if(!entry.ok)paths.add(path);
    retryFailures=false;
    for(const path of paths){this.dirty.delete(path);await this.scan(path,config,epoch,this.index,true);if(epoch!==this.epoch)break;}
    if(epoch!==this.epoch)continue;
   }
   const current=this.config();
   if(JSON.stringify([current.root,current.format])!==key)continue;
   if(this.dirty.size)continue;
   this.changed.clear();this.dropped.clear();
   const files=[...this.index.values()];return {files,failures:files.filter(entry=>!entry.ok).length};
  }
 }
}
