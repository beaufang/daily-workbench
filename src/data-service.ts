import { type HomeSettings, type Target, isFileKind } from './settings';
import { markdownLines } from './markdown';
import { normalizePath, SourceError, type SafeStore, type StoreEntry } from './source';
export interface Preview { text:string; links:Target[]; heading?:string }
function within(path:string,root:string){return path===root||path.startsWith(root+'/');}
function sameItems(current:string[],next:string[]){if(current.length!==next.length)return false;for(let i=0;i<current.length;i++)if(current[i]!==next[i])return false;return true;}
function prohibited(path:string){return path.split('/').some(s=>s.startsWith('.')||/^(private|node_modules)$/i.test(s))||/\.(mdenc|pem|key|p12|pfx|keystore)$/i.test(path)||/(^|\/)(\.env(?:\..*)?|credentials?(?:\..*)?|secrets?(?:\..*)?|tokens?(?:\..*)?|id_(rsa|ed25519)(?:\..*)?)$/i.test(path);}
const KNOWN_NON_MD_EXT=/\.(?:md|base|canvas|pdf|png|jpe?g|gif|webp|avif|bmp|svg|ico|mp3|wav|m4a|ogg|flac|mp4|webm|mov|mkv|zip|tar|gz|7z|rar|txt|csv|tsv|json|yaml|yml|xml|html?|css|pem|key|p12|pfx|keystore|mdenc)$/i;
const INVALID_NOTE_CHARS=/[*?"<>:|]/;
const MAYBE_SANITIZE=/[[<./\\]|id_(?:rsa|ed25519)/i;
export interface InteractiveLink { target:Target; unresolved:boolean }
export class HomeDataService {
 private cache=new Map<string,string>();
 private cacheBytes=0;
 private inflightReads=new Map<string,Promise<string>>();
 private allowedCache=new Map<string,boolean>();
 private linkCandidates?:Set<string>;
 private basenames?:Map<string,string[]>;
 private revision=0;
 private treeRev=0;
 private contentRev=0;
 private policyRev=0;
 private fileRevisions=new Map<string,number>();
 private revisionSeq=0;
 private globalRev=0;
 private pathLocks=new Map<string,Promise<unknown>>();
 private policyFingerprint='';
 private compiledPolicyFingerprint='';
 private compiled?:{policy:HomeSettings['policy'];excludeSource:string[];exclude:string[]};
 private listed=new Map<string,{treeRev:number;policyRev:number;promise:Promise<StoreEntry[]>}>();
 private static readonly MAX_CACHE_ENTRIES=512;
 private static readonly MAX_CACHE_BYTES=16*1024*1024;
 constructor(private readonly store:SafeStore,public settings:HomeSettings){this.normalizeSettings();const fp=JSON.stringify(settings.policy);this.policyFingerprint=fp;this.compiledPolicyFingerprint=fp;}
 private accessPolicy(){
  const policy=this.settings.policy;const cached=this.compiled;
  if(cached&&cached.policy===policy&&sameItems(cached.excludeSource,policy.excludePaths))return cached;
  const exclude:string[]=[];for(const value of policy.excludePaths){const root=normalizePath(value);if(root)exclude.push(root);}
  const nextFingerprint=JSON.stringify(policy);
  if(cached&&(cached.policy!==policy?nextFingerprint!==this.compiledPolicyFingerprint:!sameItems(cached.excludeSource,policy.excludePaths))){
   this.policyRev++;
   this.revision++;
   this.compiledPolicyFingerprint=nextFingerprint;
   this.allowedCache.clear();
   this.linkCandidates=undefined;
   this.basenames=undefined;
   this.listed.clear();
  }
  this.compiledPolicyFingerprint=nextFingerprint;
  return this.compiled={policy,excludeSource:[...policy.excludePaths],exclude};
 }
 get treeVersion():number{return this.treeRev;}
 get contentVersion():number{return this.contentRev;}
 get policyVersion():number{this.accessPolicy();return this.policyRev;}
 fileVersion(input:string):number{const path=normalizePath(input);return path?(this.fileRevisions.get(path)??this.globalRev):this.globalRev;}
 allowed(input:string):boolean {
  const policy=this.accessPolicy();
  const cached=this.allowedCache.get(input);
  if(cached!==undefined)return cached;
  const path=normalizePath(input);
  const ok=!!path&&!prohibited(path)&&!policy.exclude.some(root=>within(path,root));
  if(this.allowedCache.size>=8192)this.allowedCache.clear();
  this.allowedCache.set(input,ok);
  return ok;
 }
 private excluded(path:string){if(prohibited(path))return true;
  for(const root of this.accessPolicy().exclude)if(within(path,root))return true;return false;}
 async list(scope?:string):Promise<StoreEntry[]> {
  const key=scope?(normalizePath(scope)??scope):'';
  const treeRev=this.treeVersion;
  const policyRev=this.policyVersion;
  const cached=this.listed.get(key);
  if(cached&&cached.treeRev===treeRev&&cached.policyRev===policyRev)return [...await cached.promise];
  if(key){
   const rootCached=this.listed.get('');
   if(rootCached&&rootCached.treeRev===treeRev&&rootCached.policyRev===policyRev){
    const all=await rootCached.promise;
    const normScope=normalizePath(scope!);
    if(!normScope||!this.allowed(normScope))return [];
    return all.filter(entry=>within(entry.path,normScope)&&this.allowed(entry.path));
   }
  }
  const promise=this.walk(scope?[scope]:['']);
  this.listed.set(key,{treeRev,policyRev,promise});
  try{return [...await promise];}catch(error){const cur=this.listed.get(key);if(cur?.promise===promise)this.listed.delete(key);throw error;}
 }
 async listDirect(folder=''):Promise<StoreEntry[]> {
  const scope=folder?normalizePath(folder):'';
  if(scope===null||(scope&&!this.allowed(scope)))return [];
  try{
   const children=await this.store.children(scope);
   const entries:StoreEntry[]=[];
   for(const child of children){
    if(child.folder)continue;
    const p=normalizePath(child.path);
    if(!p||!/\.(md|base)$/i.test(p)||!this.allowed(p))continue;
    if(scope?!within(p,scope)||p===scope||p.indexOf('/',scope.length+1)>=0:p.includes('/'))continue;
    entries.push({...child,path:p});
   }
   return entries.sort((a,b)=>a.path.localeCompare(b.path));
  }catch{throw new SourceError();}
 }
 async folders():Promise<string[]>{return (await this.walk([''],true)).map(entry=>entry.path);}
 private async walk(roots:string[],foldersOnly=false):Promise<StoreEntry[]> {
  const found=new Map<string,StoreEntry>(); const visited=new Set<string>();
  let active=0;const waiters:Array<()=>void>=[];
  const acquire=()=>new Promise<void>(resolve=>{if(active<16){active++;resolve();}else waiters.push(()=>{active++;resolve();});});
  const release=()=>{active--;const next=waiters.shift();if(next)next();};
  const limit=<T>(fn:()=>Promise<T>)=>acquire().then(()=>fn().finally(release));
  const step=async(input:string,hint?:StoreEntry):Promise<void>=>{
   const path=normalizePath(input);if(!path||!this.allowed(path)||visited.has(path))return;visited.add(path);
   if(hint&&!hint.folder&&!foldersOnly&&hint.mtime!==undefined){if(/\.(md|base)$/i.test(path))found.set(path,{...hint,path});return;}
   const entry=await limit(()=>this.store.stat(path));
   if(!entry||!this.allowed(path))return;
   if(entry.folder){
    if(foldersOnly)found.set(path,{...entry,path});
    const children=await limit(()=>this.store.children(path));
    if(!this.allowed(path))return;
    const sub:Promise<void>[]=[];
    for(const child of children){
     if(foldersOnly&&!child.folder)continue;
     const p=normalizePath(child.path);
     if(p&&within(p,path)&&p!==path&&this.allowed(p))sub.push(step(p,!child.folder&&child.mtime!==undefined?child:undefined));
    }
    await Promise.all(sub);
   }else if(!foldersOnly&&/\.(md|base)$/i.test(path)){
    found.set(path,{...entry,path});
   }
  };
  try{
   const rootTasks:Promise<void>[]=[];
   for(const root of roots){
    if(!root){
     const children=await limit(()=>this.store.children(''));
     for(const child of children){
      if(foldersOnly&&!child.folder)continue;
      const p=normalizePath(child.path);
      if(p&&this.allowed(p))rootTasks.push(step(p,!child.folder&&child.mtime!==undefined?child:undefined));
     }
     continue;
    }
    rootTasks.push(step(root));
   }
   await Promise.all(rootTasks);
  }catch{throw new SourceError();}return [...found.values()].filter(x=>this.allowed(x.path)).sort((a,b)=>a.path.localeCompare(b.path));
 }
 async stat(path:string):Promise<StoreEntry|null>{this.check(path);try{const value=await this.store.stat(normalizePath(path)!);this.check(path);return value;}catch{throw new SourceError();}}
 async metadata(path:string):Promise<Record<string,unknown>>{this.check(path);try{const value=await this.store.metadata(normalizePath(path)!);this.check(path);return value;}catch{throw new SourceError();}}
 private bumpFileRev(path:string){this.fileRevisions.set(path,++this.revisionSeq);}
 private withPathLock<T>(path:string,fn:()=>Promise<T>):Promise<T>{
  const key=normalizePath(path)||path;
  const prev=this.pathLocks.get(key)??Promise.resolve();
  const next=prev.catch(()=>undefined).then(fn);
  const tail=next.catch(()=>undefined);
  this.pathLocks.set(key,tail);
  void tail.then(()=>{if(this.pathLocks.get(key)===tail)this.pathLocks.delete(key);});
  return next;
 }
 private cacheGet(path:string):string|undefined{
  if(!this.cache.has(path))return undefined;
  const value=this.cache.get(path)!;
  this.cache.delete(path);
  this.cache.set(path,value);
  return value;
 }
 private cacheDelete(path:string){
  const prev=this.cache.get(path);
  if(prev===undefined)return;
  this.cache.delete(path);
  this.cacheBytes-=prev.length*2;
 }
 private cacheClear(){
  this.cache.clear();
  this.cacheBytes=0;
 }
 private cacheSet(path:string,text:string){
  this.cacheDelete(path);
  const size=text.length*2;
  if(size>HomeDataService.MAX_CACHE_BYTES)return;
  while(this.cache.size>=HomeDataService.MAX_CACHE_ENTRIES||(this.cache.size>0&&this.cacheBytes+size>HomeDataService.MAX_CACHE_BYTES)){
   const oldest=this.cache.keys().next().value;
   if(oldest===undefined)break;
   this.cacheDelete(oldest);
  }
  this.cache.set(path,text);
  this.cacheBytes+=size;
 }
 async read(input:string):Promise<string>{
  const path=this.check(input);
  const cached=this.cacheGet(path);
  if(cached!==undefined)return cached;
  const active=this.inflightReads.get(path);
  if(active){
   const text=await active;
   if(!this.allowed(path))throw new SourceError('forbidden');
   return text;
  }
  const treeRev=this.treeVersion;
  const policyRev=this.policyVersion;
  const fileRev=this.fileVersion(path);
  let promise!:Promise<string>;
  promise=(async()=>{
   try{
    const text=await this.store.read(path);
    if(!this.allowed(path))throw new SourceError('forbidden');
    if(treeRev===this.treeVersion&&policyRev===this.policyVersion&&fileRev===this.fileVersion(path))this.cacheSet(path,text);
    return text;
   }catch(error){
    if(error instanceof SourceError)throw error;
    throw new SourceError();
   }finally{
    if(this.inflightReads.get(path)===promise)this.inflightReads.delete(path);
   }
  })();
  this.inflightReads.set(path,promise);
  return promise;
 }
 async process(input:string,transform:(text:string)=>string):Promise<string>{const path=this.check(input);return this.withPathLock(path,async()=>{this.check(path);try{const result=await this.store.process(path,text=>{this.check(path);return transform(text);});this.invalidateContent(path);if(this.allowed(path))this.cacheSet(path,result);return result;}catch(e){if(e instanceof SourceError)throw e;throw new SourceError();}});}
 hasFrontmatterWriter():boolean{return !!this.store.updateFrontmatter;}
 async updateFrontmatter(input:string,mutate:(fm:Record<string,unknown>)=>void):Promise<void>{const path=this.check(input);if(!this.store.updateFrontmatter)throw new SourceError();return this.withPathLock(path,async()=>{this.check(path);try{await this.store.updateFrontmatter!(path,fm=>{this.check(path);mutate(fm);});this.invalidateContent(path);}catch(e){if(e instanceof SourceError)throw e;throw new SourceError();}});}
 async create(input:string,text:string):Promise<void>{const path=this.check(input);return this.withPathLock(path,async()=>{this.check(path);try{await this.store.create(path,text);this.invalidate(path);}catch{throw new SourceError();}});}
 async createBinary(input:string,data:ArrayBuffer):Promise<void>{const path=this.check(input);if(!this.store.createBinary)throw new SourceError();return this.withPathLock(path,async()=>{this.check(path);try{await this.store.createBinary!(path,data);this.invalidate(path);}catch(error){if(error instanceof SourceError)throw error;throw new SourceError();}});}
 async trash(input:string):Promise<void>{const path=this.check(input);if(!this.store.trash)throw new SourceError();return this.withPathLock(path,async()=>{this.check(path);try{await this.store.trash!(path);this.invalidate(path);}catch(error){if(error instanceof SourceError)throw error;throw new SourceError();}});}
 async removeEmptyFolder(input:string):Promise<boolean>{const path=this.check(input);if(!this.store.rmdir)return false;return this.withPathLock(path,async()=>{this.check(path);try{const stat=await this.store.stat(path);if(!stat?.folder)return false;const kids=await this.store.children(path);if(kids.length>0)return false;await this.store.rmdir!(path);this.invalidate(path);return true;}catch{return false;}});}
 async mkdir(input:string):Promise<void>{const path=this.check(input);try{await this.store.mkdir(path);this.invalidate(path);}catch{throw new SourceError();}}
 private check(path:string){if(!this.allowed(path))throw new SourceError('forbidden');return normalizePath(path)!;}
 invalidateContent(path?:string){
  this.revision++;
  this.contentRev++;
  if(path){
   const normalized=normalizePath(path);
   if(normalized){
    this.bumpFileRev(normalized);
    this.cacheDelete(normalized);
    this.inflightReads.delete(normalized);
   }
  }else{
   this.globalRev=++this.revisionSeq;
   this.fileRevisions.clear();
   this.cacheClear();
   this.inflightReads.clear();
  }
 }
 invalidate(path?:string,structural=true){
  this.revision++;
  this.contentRev++;
  if(structural){
   this.treeRev++;
   this.linkCandidates=undefined;
   this.basenames=undefined;
   this.listed.clear();
  }
  if(path){
   const normalized=normalizePath(path);
   if(normalized){
    this.bumpFileRev(normalized);
    for(const key of [...this.fileRevisions.keys()])if(key!==normalized&&within(key,normalized))this.bumpFileRev(key);
    for(const key of [...this.cache.keys()])if(within(key,normalized)){this.bumpFileRev(key);this.cacheDelete(key);}
    for(const key of [...this.inflightReads.keys()])if(within(key,normalized))this.inflightReads.delete(key);
   }
  }else{
   this.globalRev=++this.revisionSeq;
   this.fileRevisions.clear();
   this.cacheClear();
   this.inflightReads.clear();
  }
 }
 updateSettings(settings:HomeSettings):boolean{this.settings=settings;this.normalizeSettings();const fingerprint=JSON.stringify(settings.policy);const changed=fingerprint!==this.policyFingerprint;if(changed){this.policyRev++;this.policyFingerprint=fingerprint;this.compiled=undefined;this.allowedCache.clear();this.invalidate();}this.prune();return changed;}
 private normalizeSettings(){this.settings.policy.excludePaths=this.settings.policy.excludePaths.map(path=>normalizePath(path)).filter((path):path is string=>!!path);for(const item of this.settings.history)item.path=normalizePath(item.path)||'';this.settings.featureSettings=this.featureTargets(this.settings.featureSettings) as Record<string,unknown>;}
 private featureTargets(value:unknown,rename?:(path:string)=>string):unknown {
  if(Array.isArray(value))return value.map(x=>this.featureTargets(x,rename)).filter(x=>x!==undefined);
  if(!value||typeof value!=='object')return value;
  const object=value as Record<string,unknown>;if(isFileKind(String(object.kind))&&typeof object.path==='string'){const normalized=normalizePath(object.path);if(!normalized)return undefined;const path=rename?rename(normalized):normalized;return this.allowed(path)?{...object,path}:undefined;}
  return Object.fromEntries(Object.entries(object).map(([key,v])=>[key,this.featureTargets(v,rename)]).filter(([,v])=>v!==undefined));
 }
 private prune(){this.settings.history=this.settings.history.filter(x=>this.allowed(x.path));this.settings.featureSettings=this.featureTargets(this.settings.featureSettings) as Record<string,unknown>;}
 recordOpen(path:string,openedAt=Date.now()){if(!this.allowed(path))return;const normalized=normalizePath(path)!;this.settings.history=[{path:normalized,openedAt},...this.settings.history.filter(x=>x.path!==normalized)].sort((a,b)=>b.openedAt-a.openedAt).slice(0,50);}
 private settingsFingerprint():string{
  return JSON.stringify({
   excludePaths:this.settings.policy.excludePaths,
   history:this.settings.history,
   linkedGoalPaths:this.settings.linkedGoalPaths,
   recordLinks:this.settings.recordLinks,
   featureSettings:this.settings.featureSettings
  });
 }
 onRename(oldPath:string,newPath:string):boolean{
  const old=normalizePath(oldPath),next=normalizePath(newPath);
  if(!old||!next)return false;
  this.invalidate(old);this.invalidate(next);
  const before=this.settingsFingerprint();
  this.normalizeSettings();
  const replace=(path:string)=>within(path,old)?next+path.slice(old.length):path;
  this.settings.policy.excludePaths=this.settings.policy.excludePaths.map(replace);
  this.settings.linkedGoalPaths=[...new Set(this.settings.linkedGoalPaths.map(replace).filter(path=>/\.md$/i.test(path)))];
  for(const h of this.settings.history)h.path=replace(h.path);
  for(const link of this.settings.recordLinks)link.path=replace(link.path);
  this.settings.featureSettings=this.featureTargets(this.settings.featureSettings,replace) as Record<string,unknown>;
  this.prune();
  const policyJson=JSON.stringify(this.settings.policy);
  if(policyJson!==this.compiledPolicyFingerprint){this.policyRev++;this.compiledPolicyFingerprint=policyJson;this.compiled=undefined;this.allowedCache.clear();this.invalidate();}
  return this.settingsFingerprint()!==before;
 }
 onDelete(path:string):boolean{
  const normalized=normalizePath(path);
  if(!normalized)return false;
  this.invalidate(normalized);
  const before=this.settingsFingerprint();
  this.normalizeSettings();
  this.settings.linkedGoalPaths=this.settings.linkedGoalPaths.filter(x=>!within(x,normalized));
  this.settings.history=this.settings.history.filter(x=>!within(x.path,normalized));
  return this.settingsFingerprint()!==before;
 }
 hasLinkCandidates():boolean{this.accessPolicy();return !!this.linkCandidates&&!!this.basenames;}
 hasAmbiguousBasename(name:string):boolean {
  this.accessPolicy();
  const base=name.split('/').pop()!;
  const asMd=/\.md$/i.test(base)?base:base+'.md';
  return (this.basenames?.get(asMd)?.length??0)>1;
 }
 resolveInteractiveLink(raw:string,source:string):InteractiveLink|null {
  if(!raw.trim())return null;
  const hash=raw.indexOf('#');
  const part=(hash<0?raw:raw.slice(0,hash)).trim();
  const resolved=this.resolveLink(raw,source);
  if(resolved){
   if(resolved.kind==='url'||resolved.kind==='command'||resolved.kind==='daily'||resolved.kind==='folder'||resolved.path===source){
    return {target:resolved,unresolved:false};
   }
   if(/\.md$/i.test(resolved.path)&&this.linkCandidates&&!this.linkCandidates.has(resolved.path)){
    if(/[\\/]$/.test(part)||INVALID_NOTE_CHARS.test(resolved.path))return null;
    return {target:resolved,unresolved:true};
   }
   return {target:resolved,unresolved:false};
  }
  if(!part||/[\\/]$/.test(part)||INVALID_NOTE_CHARS.test(part))return null;
  const secondHash=hash<0?-1:raw.indexOf('#',hash+1);
  const heading=hash<0?undefined:(secondHash<0?raw.slice(hash+1):raw.slice(hash+1,secondHash));
  let path=normalizePath(part);
  if(!path)return null;
  if(!/\.md$/i.test(path)){
   if(KNOWN_NON_MD_EXT.test(path))return null;
   path=path+'.md';
  }
  if(!this.allowed(path))return null;
  if(!path.includes('/')&&(this.basenames?.get(path)?.length??0)>0)return null;
  return {target:{kind:heading?'heading':'note',path,heading},unresolved:true};
 }
 resolveLink(raw:string,source:string):Target|null {
  const hash=raw.indexOf('#');
  const part=hash<0?raw:raw.slice(0,hash);
  const secondHash=hash<0?-1:raw.indexOf('#',hash+1);
  const heading=hash<0?undefined:(secondHash<0?raw.slice(hash+1):raw.slice(hash+1,secondHash));
  const stripped=part.trim();if(!stripped)return this.allowed(source)?{kind:'heading',path:source,heading}:null;
  this.accessPolicy();
  if(this.linkCandidates&&this.basenames&&!stripped.includes('/')&&!stripped.includes('\\')){
   const asMd=/\.md$/i.test(stripped)?stripped:stripped+'.md';
   const matches=this.basenames.get(asMd);
   if(matches){
    if(matches.length!==1)return null;
    const resolved=matches[0];
    return this.allowed(resolved)&&this.allowed(asMd)?{kind:heading?'heading':'note',path:resolved,heading}:null;
   }
  }
  let path=normalizePath(stripped);if(!path)return null;
  if(!/\.md$/i.test(path)){
   const asMd=path+'.md';
   if(this.linkCandidates&&(path.includes('/')?this.linkCandidates.has(asMd):this.basenames?.has(asMd)))path=asMd;
   else if(!this.linkCandidates?.has(path)&&!KNOWN_NON_MD_EXT.test(path))path=asMd;
  }
  if(!this.allowed(path))return null;
  const base=path.split('/').pop()!;
  const unique=(name:string)=>{const matches=this.basenames?.get(name);return matches&&matches.length===1?matches[0]:null;};
  if(!path.includes('/')){
   if(this.linkCandidates){const resolved=unique(base);return resolved?{kind:heading?'heading':'note',path:resolved,heading}:null;}
  }else if(this.linkCandidates&&!this.linkCandidates.has(path)){const resolved=unique(base);if(resolved)path=resolved;}
  if(!this.allowed(path)){const parent=source.includes('/')?source.slice(0,source.lastIndexOf('/'))+'/':'';const relative=normalizePath(parent+path);if(relative&&this.allowed(relative))return {kind:heading?'heading':'note',path:relative,heading};}
  return path&&this.allowed(path)?{kind:heading?'heading':'note',path,heading}:null;
 }
 async ensureLinkCandidates():Promise<void>{
  for(let attempt=0;attempt<4;attempt++){
   this.accessPolicy();
   if(this.linkCandidates&&this.basenames)return;
   const treeRev=this.treeVersion,policyRev=this.policyVersion;const entries=await this.list();
   if(treeRev!==this.treeVersion||policyRev!==this.policyVersion)continue;
   const names=new Map<string,string[]>();
   for(const entry of entries)if(/\.md$/i.test(entry.path)){const name=entry.path.split('/').pop()!;const list=names.get(name);if(list)list.push(entry.path);else names.set(name,[entry.path]);}
   this.linkCandidates=new Set(entries.map(entry=>entry.path));this.basenames=names;
   return;
  }
 }
 shortestLink(path:string):string{
  const full=path.replace(/\.md$/i,'');const name=full.split('/').pop()!+'.md';
  const matches=this.basenames?.get(name);
  return matches&&matches.length===1?full.split('/').pop()!:full;
 }
 async shortestLinkPath(path:string):Promise<string>{const normalized=normalizePath(path);if(!normalized)return '';await this.ensureLinkCandidates();return this.shortestLink(normalized);}
 async reopenPath(input:string):Promise<string|null>{
  const path=normalizePath(input);if(!path||this.excluded(path))return null;
  await this.ensureLinkCandidates();
  if(this.linkCandidates?.has(path))return null;
  const name=path.split('/').pop()!;const matches=this.basenames?.get(name);
  return matches&&matches.length===1?matches[0]:null;
 }
 sanitize(text:string,source:string):Preview {
  if(!text)return {text:'',links:[]};
  const excluded=this.accessPolicy().exclude;
  if(!MAYBE_SANITIZE.test(text)&&(!excluded.length||!excluded.some(p=>text.includes(p))))return {text,links:[]};
  const links:Target[]=[];
  let clean=text;
  if(clean.includes('[['))clean=clean.replace(/!?\[\[([^\]]+)\]\]/g,(_match,inside:string)=>{const [raw,label]=inside.split('|');const target=this.resolveLink(raw,source);if(!target)return '';links.push(target);return label||raw;});
  if(clean.includes(']('))clean=clean.replace(/!?\[([^\]]*)\]\(([^)]+)\)/g,(_match,label:string,raw:string)=>{if(/^https?:\/\//i.test(raw))return label;const target=this.resolveLink(raw.replace(/%20/g,' '),source);if(!target)return '';links.push(target);return label;});
  if(clean.includes('<'))clean=clean.replace(/<[^>]*>/g,'');
  clean=clean.replace(/(^|[^\w/\\.])(?:\.env(?:\.[\w.-]+)?|id_(?:rsa|ed25519)(?:\.[\w.-]+)?)(?![\w/\\.])/gi,'$1');
  clean=clean.replace(/https?:\/\/[^\s]+|(?:[\w\u3400-\u9fff.-]+[/\\])+[\w\u3400-\u9fff./\\-]+|[\w\u3400-\u9fff-]+\.[a-z0-9]+/gi,raw=>{if(/^https?:\/\//i.test(raw))return raw;const path=normalizePath(raw);if(!path||!this.allowed(path))return '';const parent=source.includes('/')?source.slice(0,source.lastIndexOf('/'))+'/':'';return this.allowed(path)||this.allowed(parent+path)?raw:'';});
  for(const path of excluded)if(clean.includes(path))clean=clean.split(path).join('');
  return {text:clean,links};
 }
 async preview(path:string,heading?:string):Promise<Preview>{let text=await this.read(path);if(heading){const lines=markdownLines(text);const matches=lines.filter(row=>row.heading?.text===heading.trim());if(!matches.length)throw new SourceError('missing');if(matches.length>1)throw new SourceError('conflict');const matched=matches[0];const next=lines.find(row=>row.start>matched.start&&row.heading&&row.heading.level<=matched.heading!.level);text=text.slice(matched.end,next?.start??text.length);}if(/!?\[\[[^\]]*\]\]/.test(text)||/!?\[[^\]]*\]\([^)]+\)/.test(text))await this.ensureLinkCandidates();this.check(path);return {...this.sanitize(text,path),heading};}
}
