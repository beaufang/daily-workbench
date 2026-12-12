import type { WorkbenchRecord } from './parse';

export async function applyTaskBatch(
 rows:readonly WorkbenchRecord[],
 write:(row:WorkbenchRecord,remember:(undo:()=>Promise<void>)=>void)=>Promise<void>,
 progress:(done:number,total:number)=>void
){
 const changed:WorkbenchRecord[]=[];
 const failed:{row:WorkbenchRecord; error:unknown}[]=[];
 const writes:{path:string; undo:()=>Promise<void>}[]=[];
 let done=0;
 progress(done,rows.length);
 for(const row of [...rows].sort((a,b)=>a.depth-b.depth)){
  try{
   await write(row,undo=>writes.push({path:row.path,undo}));
   changed.push(row);
  }catch(error){failed.push({row,error});}
  progress(++done,rows.length);
 }
 const undo=writes.length?async()=>{
  const failedPaths=new Set<string>();
  let cause:unknown;
  for(const write of [...writes].reverse()){
   if(failedPaths.has(write.path))continue;
   try{await write.undo();}
   catch(error){failedPaths.add(write.path);cause??=error;}
  }
  if(cause)throw cause instanceof Error?cause:new Error(typeof cause==='string'?cause:'批量撤销失败');
 }:undefined;
 return {changed,failed,undo};
}
