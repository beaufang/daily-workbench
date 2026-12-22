import {setTimeout as sleep} from 'node:timers/promises';

export async function until(label,probe,timeout=20_000){
 const end=Date.now()+timeout;
 do{
  const value=await probe();
  if(value)return value;
  await sleep(250);
 }while(Date.now()<end);
 throw Error('Timeout: '+label);
}

export function visiblePage(tab){
 if(tab.type!=='page'||tab.url!=='http://localhost/'||!tab.webSocketDebuggerUrl)return false;
 try{
  const view=JSON.parse(tab.description);
  return view.visible===true&&!view.empty&&view.width>0&&view.height>0;
 }catch{return false;}
}

export async function connect(port,errors){
 const base='127.0.0.1:'+port;
 const target=await until('Obsidian WebView',async()=>{
  try{
   const tabs=await (await fetch('http://'+base+'/json/list',{signal:AbortSignal.timeout(2000)})).json();
   return tabs.find(visiblePage);
  }catch{return null;}
 },60000);
 const url=new URL(target.webSocketDebuggerUrl);
 const ws=new WebSocket('ws://'+base+url.pathname);
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ws.close();reject(Error('WebView connection timeout'));},8000);
  ws.onopen=()=>{clearTimeout(timer);resolve();};
  ws.onerror=()=>{clearTimeout(timer);reject(Error('WebView connection failed'));};
 });
 const pending=new Map();
 let counter=0;
 ws.onmessage=event=>{
  const {id,method,params,result,error}=JSON.parse(event.data);
  if(method==='Runtime.exceptionThrown'){
   const d=params.exceptionDetails;
   errors.push(d.exception?.description??d.text);
  }
  if(pending.has(id))pending.get(id)(error?Error(error.message):null,result);
 };
 ws.onclose=()=>{for(const finish of pending.values())finish(Error('WebView disconnected'));};
 function send(method,params={}){
  return new Promise((resolve,reject)=>{
   const id=++counter;
   const timer=setTimeout(()=>finish(Error('Timeout: '+method)),20000);
   function finish(error,value){
    pending.delete(id);clearTimeout(timer);
    if(error)reject(error);else resolve(value);
   }
   pending.set(id,finish);
   ws.send(JSON.stringify({id,method,params}));
  });
 }
 async function evaluate(fn,...args){
  const expression='('+fn.toString()+')(...'+JSON.stringify(args)+')';
  const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
  return result.value;
 }
 try{await send('Runtime.enable');}catch(error){ws.close();throw error;}
 return {evaluate,send,close:()=>ws.close()};
}
