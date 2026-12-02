export interface StoreEntry { path:string; folder:boolean; mtime?:number; size?:number; frontmatterEnd?:number }
export class SourceError extends Error {constructor(public code:'forbidden'|'missing'|'failed'|'conflict'|'stale'='failed'){super(code==='conflict'||code==='stale'?'正本已变化，请刷新后重试':'来源不可用');}}
export interface SafeStore {
 children(path:string):Promise<StoreEntry[]>;
 stat(path:string):Promise<StoreEntry|null>;
 metadata(path:string):Promise<Record<string,unknown>>;
 read(path:string):Promise<string>;
 process(path:string,transform:(text:string)=>string):Promise<string>;
 create(path:string,text:string):Promise<void>;
 createBinary?(path:string,data:ArrayBuffer):Promise<void>;
 trash?(path:string):Promise<void>;
 mkdir(path:string):Promise<void>;
}
export function normalizePath(input:string):string|null {
 const path=input.trim().replace(/\\/g,'/').replace(/\/{2,}/g,'/').replace(/\/$/,'');
 if(!path||path.startsWith('/')||/^[a-z]:/i.test(path)||path.split('/').some(s=>s==='..'||s==='.'||!s)||/[\x00-\x1f]/.test(path))return null;
 return path;
}
