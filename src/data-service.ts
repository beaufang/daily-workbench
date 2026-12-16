import { type HomeSettings, type Target, isFileKind } from './settings';
import { markdownLines } from './markdown';
import { normalizePath, SourceError, type SafeStore, type StoreEntry } from './source';
export interface Preview { text:string; links:Target[]; heading?:string }
function within(path:string,root:string){return path===root||path.startsWith(root+'/');}
function sameItems(current:string[],next:string[]){if(current.length!==next.length)return false;for(let i=0;i<current.length;i++)if(current[i]!==next[i])return false;return true;}
function prohibited(path:string){return path.split('/').some(s=>s.startsWith('.')||/^(private|node_modules)$/i.test(s))||/\.(mdenc|pem|key|p12|pfx|keystore)$/i.test(path)||/(^|\/)(\.env(?:\..*)?|credentials?(?:\..*)?|secrets?(?:\..*)?|tokens?(?:\..*)?|id_(rsa|ed25519)(?:\..*)?)$/i.test(path);}
 const KNOWN_NON_MD_EXT=/\.(?:md|base|canvas|pdf|png|jpe?g|gif|webp|avif|bmp|svg|ico|mp3|wav|m4a|ogg|flac|mp4|webm|mov|mkv|zip|tar|gz|7z|rar|txt|csv|tsv|json|yaml|yml|xml|html?|css|pem|key|p12|pfx|keystore|mdenc)$/i;
export class HomeDataService {
 private cache=new Map<string,string>();
 private linkCandidates?:Set<string>;
 private basenames?:Map<string,string[]>;
 private revision=0;
 private fileRevisions=new Map<string,number>();
 private pathLocks=new Map<string,Promise<unknown>>();
 private policyFingerprint='';
 private compiled?:{policy:HomeSettings['policy'];excludeSource:string[];exclude:string[]};
 private listed?:{key:string;revision:number;promise:Promise<StoreEntry[]>};
 constructor(private readonly store:SafeStore,public settings:HomeSettings){this.normalizeSettings();this.policyFingerprint=JSON.stringify(settings.policy);}
 private accessPolicy(){
  const policy=this.settings.policy;const cached=this.compiled;
  if(cached&&cached.policy===policy&&sameItems(cached.excludeSource,policy.excludePaths))return cached;
  const exclude:string[]=[];for(const value of policy.excludePaths){const root=normalizePath(value);if(root)exclude.push(root);}
  return this.compiled={policy,excludeSource:[...policy.excludePaths],exclude};
 }
 allowed(input:string):boolean {const path=normalizePath(input);return !!path&&!this.excluded(path);}
 private excluded(path:string){if(prohibited(path))return true;
  for(const root of this.accessPolicy().exclude)if(within(path,root))return true;return false;}
 async list(scope?:string):Promise<StoreEntry[]> {
  const key=scope??'';const revision=this.revision;const cached=this.listed;
  if(cached&&cached.key===key&&cached.revision===revision)return [...await cached.promise];
  const promise=this.walk(scope?[scope]:['']);
  this.listed={key,revision,promise};
  try{return [...await promise];}catch(error){if(this.listed?.promise===promise)this.listed=undefined;throw error;}
 }
 async folders():Promise<string[]>{return (await this.walk([''],true)).map(entry=>entry.path);}
 private async walk(roots:string[],foldersOnly=false):Promise<StoreEntry[]> {
  const found=new Map<string,StoreEntry>(); const visited=new Set<string>();
  const step=async(input:string)=>{const path=normalizePath(input);if(!path||!this.allowed(path)||visited.has(path))return;visited.add(path);
   const entry=await this.store.stat(path);if(!entry||!this.allowed(path))return;
   if(entry.folder){if(foldersOnly)found.set(path,{...entry,path});const children=await this.store.children(path);if(!this.allowed(path))return;for(const child of children){if(foldersOnly&&!child.folder)continue;const p=normalizePath(child.path);if(p&&within(p,path)&&p!==path&&this.allowed(p))await step(p);}}
   else if(!foldersOnly&&/\.(md|base)$/i.test(path))found.set(path,{...entry,path});
  };
  try{
   for(const root of roots){
    if(!root){const children=await this.store.children('');for(const child of children){if(foldersOnly&&!child.folder)continue;const p=normalizePath(child.path);if(p&&this.allowed(p))await step(p);}continue;}
    await step(root);
   }
  }catch{throw new SourceError();}return [...found.values()].filter(x=>this.allowed(x.path)).sort((a,b)=>a.path.localeCompare(b.path));
 }
 async stat(path:string):Promise<StoreEntry|null>{this.check(path);try{const value=await this.store.stat(normalizePath(path)!);this.check(path);return value;}catch{throw new SourceError();}}
 async metadata(path:string):Promise<Record<string,unknown>>{this.check(path);try{const value=await this.store.metadata(normalizePath(path)!);this.check(path);return value;}catch{throw new SourceError();}}
 private bumpFileRev(path:string){this.fileRevisions.set(path,(this.fileRevisions.get(path)??0)+1);}
 private withPathLock<T>(path:string,fn:()=>Promise<T>):Promise<T>{
  const key=normalizePath(path)||path;
  const prev=this.pathLocks.get(key)??Promise.resolve();
  const next=prev.catch(()=>undefined).then(fn);
  const tail=next.catch(()=>undefined);
  this.pathLocks.set(key,tail);
  void tail.then(()=>{if(this.pathLocks.get(key)===tail)this.pathLocks.delete(key);});
  return next;
 }
 async read(input:string):Promise<string>{const path=this.check(input);const revision=this.revision;const fileRev=this.fileRevisions.get(path)??0;if(this.cache.has(path))return this.cache.get(path)!;try{const text=await this.store.read(path);if(!this.allowed(path))throw new SourceError('forbidden');if(revision===this.revision&&fileRev===(this.fileRevisions.get(path)??0))this.cache.set(path,text);return text;}catch{throw new SourceError();}}
 async process(input:string,transform:(text:string)=>string):Promise<string>{const path=this.check(input);return this.withPathLock(path,async()=>{this.check(path);try{const result=await this.store.process(path,text=>{this.check(path);return transform(text);});this.bumpFileRev(path);this.cache.delete(path);return result;}catch(e){if(e instanceof SourceError)throw e;throw new SourceError();}});}
 hasFrontmatterWriter():boolean{return !!this.store.updateFrontmatter;}
 async updateFrontmatter(input:string,mutate:(fm:Record<string,unknown>)=>void):Promise<void>{const path=this.check(input);if(!this.store.updateFrontmatter)throw new SourceError();return this.withPathLock(path,async()=>{this.check(path);try{await this.store.updateFrontmatter!(path,fm=>{this.check(path);mutate(fm);});this.invalidate(path);}catch(e){if(e instanceof SourceError)throw e;throw new SourceError();}});}
 async create(input:string,text:string):Promise<void>{const path=this.check(input);return this.withPathLock(path,async()=>{this.check(path);try{await this.store.create(path,text);this.invalidate(path);}catch{throw new SourceError();}});}
 async createBinary(input:string,data:ArrayBuffer):Promise<void>{const path=this.check(input);if(!this.store.createBinary)throw new SourceError();return this.withPathLock(path,async()=>{this.check(path);try{await this.store.createBinary!(path,data);this.invalidate(path);}catch(error){if(error instanceof SourceError)throw error;throw new SourceError();}});}
 async trash(input:string):Promise<void>{const path=this.check(input);if(!this.store.trash)throw new SourceError();return this.withPathLock(path,async()=>{this.check(path);try{await this.store.trash!(path);this.invalidate(path);}catch(error){if(error instanceof SourceError)throw error;throw new SourceError();}});}
 async mkdir(input:string):Promise<void>{const path=this.check(input);try{await this.store.mkdir(path);this.invalidate(path);}catch{throw new SourceError();}}
 private check(path:string){if(!this.allowed(path))throw new SourceError('forbidden');return normalizePath(path)!;}
 invalidate(path?:string){this.revision++;this.linkCandidates=undefined;this.basenames=undefined;if(path){const normalized=normalizePath(path);if(normalized){this.bumpFileRev(normalized);for(const key of this.cache.keys())if(within(key,normalized)){this.bumpFileRev(key);this.cache.delete(key);}}}else{this.fileRevisions.clear();this.cache.clear();}}
 updateSettings(settings:HomeSettings):boolean{this.settings=settings;this.normalizeSettings();const fingerprint=JSON.stringify(settings.policy);const changed=fingerprint!==this.policyFingerprint;if(changed){this.invalidate();this.policyFingerprint=fingerprint;}this.prune();return changed;}
 private normalizeSettings(){this.settings.policy.excludePaths=this.settings.policy.excludePaths.map(path=>normalizePath(path)).filter((path):path is string=>!!path);for(const card of this.settings.cards)card.path=normalizePath(card.path)||'';for(const item of this.settings.history)item.path=normalizePath(item.path)||'';this.settings.featureSettings=this.featureTargets(this.settings.featureSettings) as Record<string,unknown>;}
 private featureTargets(value:unknown,rename?:(path:string)=>string):unknown {
  if(Array.isArray(value))return value.map(x=>this.featureTargets(x,rename)).filter(x=>x!==undefined);
  if(!value||typeof value!=='object')return value;
  const object=value as Record<string,unknown>;if(isFileKind(String(object.kind))&&typeof object.path==='string'){const normalized=normalizePath(object.path);if(!normalized)return undefined;const path=rename?rename(normalized):normalized;return this.allowed(path)?{...object,path}:undefined;}
  return Object.fromEntries(Object.entries(object).map(([key,v])=>[key,this.featureTargets(v,rename)]).filter(([,v])=>v!==undefined));
 }
 private prune(){this.settings.history=this.settings.history.filter(x=>this.allowed(x.path));this.settings.cards=this.settings.cards.map(c=>c.path&&!this.allowed(c.path)?{...c,path:'',heading:''}:c);this.settings.featureSettings=this.featureTargets(this.settings.featureSettings) as Record<string,unknown>;}
 recordOpen(path:string,openedAt=Date.now()){if(!this.allowed(path))return;const normalized=normalizePath(path)!;this.settings.history=[{path:normalized,openedAt},...this.settings.history.filter(x=>x.path!==normalized)].sort((a,b)=>b.openedAt-a.openedAt).slice(0,50);}
 onRename(oldPath:string,newPath:string){const old=normalizePath(oldPath),next=normalizePath(newPath);if(!old||!next)return;this.normalizeSettings();const replace=(path:string)=>within(path,old)?next+path.slice(old.length):path;this.invalidate();this.settings.policy.excludePaths=this.settings.policy.excludePaths.map(replace);for(const card of this.settings.cards)card.path=replace(card.path);for(const h of this.settings.history)h.path=replace(h.path);for(const link of this.settings.recordLinks)link.path=replace(link.path);this.settings.featureSettings=this.featureTargets(this.settings.featureSettings,replace) as Record<string,unknown>;this.prune();}
 onDelete(path:string){const normalized=normalizePath(path);if(!normalized)return;this.normalizeSettings();this.invalidate(normalized);this.settings.history=this.settings.history.filter(x=>!within(x.path,normalized));}
 hasLinkCandidates():boolean{return !!this.linkCandidates&&!!this.basenames;}
 resolveLink(raw:string,source:string):Target|null {
  const [part,heading]=raw.split('#');const stripped=part.trim();if(!stripped)return this.allowed(source)?{kind:'heading',path:source,heading}:null;
  let path=normalizePath(stripped);if(!path)return null;
  if(!/\.md$/i.test(path)){
   const asMd=path+'.md';
   if(this.linkCandidates&&(path.includes('/')?this.linkCandidates.has(asMd):this.basenames?.has(asMd)))path=asMd;
   else if(!this.linkCandidates?.has(path)&&!KNOWN_NON_MD_EXT.test(path))path=asMd;
  }
  if(this.excluded(path))return null;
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
   if(this.linkCandidates&&this.basenames)return;
   const revision=this.revision;const entries=await this.list();
   if(revision!==this.revision)continue;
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
  const links:Target[]=[];
  let clean=text.replace(/!?\[\[([^\]]+)\]\]/g,(_match,inside:string)=>{const [raw,label]=inside.split('|');const target=this.resolveLink(raw,source);if(!target)return '';links.push(target);return label||raw;}).replace(/!?\[([^\]]*)\]\(([^)]+)\)/g,(_match,label:string,raw:string)=>{if(/^https?:\/\//i.test(raw))return label;const target=this.resolveLink(raw.replace(/%20/g,' '),source);if(!target)return '';links.push(target);return label;}).replace(/<[^>]*>/g,'');
  clean=clean.replace(/(^|[^\w/\\.])(?:\.env(?:\.[\w.-]+)?|id_(?:rsa|ed25519)(?:\.[\w.-]+)?)(?![\w/\\.])/gi,'$1');
  clean=clean.replace(/https?:\/\/[^\s]+|(?:[\w\u3400-\u9fff.-]+[/\\])+[\w\u3400-\u9fff./\\-]+|[\w\u3400-\u9fff-]+\.[a-z0-9]+/gi,raw=>{if(/^https?:\/\//i.test(raw))return raw;const path=normalizePath(raw);if(!path||this.excluded(path))return '';const parent=source.includes('/')?source.slice(0,source.lastIndexOf('/'))+'/':'';return this.allowed(path)||this.allowed(parent+path)?raw:'';});
  for(const excluded of this.settings.policy.excludePaths){const path=normalizePath(excluded);if(path)clean=clean.split(path).join('');}
  return {text:clean,links};
 }
 async preview(path:string,heading?:string):Promise<Preview>{let text=await this.read(path);if(heading){const lines=markdownLines(text);const matches=lines.filter(row=>row.heading?.text===heading.trim());if(!matches.length)throw new SourceError('missing');if(matches.length>1)throw new SourceError('conflict');const matched=matches[0];const next=lines.find(row=>row.start>matched.start&&row.heading&&row.heading.level<=matched.heading!.level);text=text.slice(matched.end,next?.start??text.length);}if(/!?\[\[[^\]]*\]\]/.test(text)||/!?\[[^\]]*\]\([^)]+\)/.test(text))await this.ensureLinkCandidates();this.check(path);return {...this.sanitize(text,path),heading};}
}
