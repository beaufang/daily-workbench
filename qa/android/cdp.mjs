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

export async function connect(port,errors,ready){
 const base='127.0.0.1:'+port;
 let client,current;
 try{
  return await until('interactive Obsidian WebView',async()=>{
   let target;
   try{
    const tabs=await (await fetch('http://'+base+'/json/list',{signal:AbortSignal.timeout(2000)})).json();
    target=tabs.find(visiblePage);
   }catch{return;}
   if(!target)return;
   try{
    if(!client||current!==target.id||!client.connected()){
     client?.close();
     current=target.id;
     client=await openClient(base,target,errors);
    }
    if(await client.evaluate(ready)){
     await client.enable();
     return client;
    }
   }catch(error){
    if(!/WebView (disconnected|connection)|execution context|Cannot find context/i.test(error.message))throw error;
    client?.close();client=undefined;
   }
  },90000);
 }catch(error){client?.close();throw error;}
}

async function openClient(base,target,errors){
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
   if(ws.readyState!==WebSocket.OPEN)throw Error('WebView disconnected');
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
 return {evaluate,enable:()=>send('Runtime.enable'),connected:()=>ws.readyState===WebSocket.OPEN,close:()=>ws.close()};
}
