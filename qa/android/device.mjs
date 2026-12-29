import {parseDocument} from 'htmlparser2';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {connect,until} from './cdp.mjs';

const sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);

export function device(serial,name,output,errors){
 if(!/^emulator-\d+$/.test(serial)||!/^wbqa_[a-f0-9]{12}$/.test(name))throw Error('Expected an isolated QA emulator');
 const run=(...args)=>execFileSync('adb',['-s',serial,...args],{windowsHide:true,timeout:120000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
 const adb=(...args)=>run(...args).toString().trim();
 const shell=(...args)=>adb('shell',...args);
 const verify=()=>{
  if(shell('getprop','ro.boot.qemu.avd_name')!==name||shell('getprop','ro.kernel.qemu')!=='1')throw Error('Unexpected emulator');
 };
 verify();
 let port,client;
 function disconnect(){
  client?.close();client=undefined;
  if(port){adb('forward','--remove','tcp:'+port);port=undefined;}
 }
 async function attach(ready){
  verify();
  const socket=await until('WebView debug socket',()=>{
   let pid;
   try{pid=shell('pidof','md.obsidian').split(' ')[0];}catch{return;}
   const socket='webview_devtools_remote_'+pid;
   if(pid&&shell('cat','/proc/net/unix').includes('@'+socket))return socket;
  },60000);
  port=adb('forward','tcp:0','localabstract:'+socket);
  client=await connect(port,errors,ready);
 }
 const evaluate=(...args)=>client.evaluate(...args);
 const wait=(label,fn,...args)=>until(label,()=>evaluate(fn,...args));
 function dismissAnr(){
  const xml='/data/local/tmp/wb.xml';
  try{
   if(!shell('uiautomator','dump',xml).includes('dumped to: '+xml))return false;
   const wait=nativeNodes(shell('cat',xml)).find(n=>/^(Wait|WAIT|等待)$/.test(n.text)&&n.enabled==='true');
   if(!wait)return false;
   shell('input','tap',...center(wait.bounds));
   return true;
  }catch{return false;}
 }
 function foreground(){
  let current=shell('dumpsys','window').match(/mCurrentFocus=.*/)?.[0];
  if(current?.includes('Application Not Responding')&&current.includes('md.obsidian')&&dismissAnr()){
   for(let i=0;i<20;i++){sleep(500);current=shell('dumpsys','window').match(/mCurrentFocus=.*/)?.[0];if(current?.includes('md.obsidian/md.obsidian.MainActivity'))break;}
  }
  if(!current?.includes('md.obsidian/md.obsidian.MainActivity'))throw Error('Android overlay or inactive Obsidian: '+current);
 }
 async function screenshot(file){
  if(file!=='failure')await evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>window.setTimeout(()=>resolve(true),300)))));
  verify();
  const png=run('exec-out','screencap','-p');
  if(!png.subarray(1,4).equals(Buffer.from('PNG')))throw Error('Invalid screenshot');
  writeFileSync(join(output,file+'.png'),png);
 }
 async function tap(selector,text){
  const {x,y}=await wait('tap '+(text??selector),(selector,text)=>{
   const el=Array.from(document.querySelectorAll(selector)).find(el=>(!text||el.textContent.trim()===text)&&el.getClientRects().length&&!el.disabled);
   if(!el)return;
   el.scrollIntoView({block:'center',behavior:'instant'});
   const {left,top,width,height}=el.getBoundingClientRect();
   const x=left+width/2,y=top+height/2;
   if(el.contains(document.elementFromPoint(x,y)))return {x:Math.round(x*devicePixelRatio),y:Math.round(y*devicePixelRatio)};
  },selector,text);
  foreground();
  shell('input','tap',String(x),String(y));
  return {selector,x,y};
 }
 async function nativeTap(packageName,title,button){
  const point=await until('Android: '+button,()=>{
   const xml='/data/local/tmp/wb.xml';
   if(!shell('uiautomator','dump',xml).includes('dumped to: '+xml))return;
   const nodes=nativeNodes(shell('cat',xml));
   const matches=nodes.filter(n=>n.package===packageName);
   if(!matches.some(n=>n.text===title))return;
   const target=matches.find(n=>n.text.toUpperCase()===button&&n.enabled==='true'&&n.clickable==='true');
   return target&&center(target.bounds);
  },45000);
  shell('input','tap',...point);
 }
 return {adb,shell,verify,foreground,attach,disconnect,evaluate,wait,screenshot,tap,nativeTap};
}

export function nativeNodes(xml){
 const nodes=[];
 function visit(node){
  if(node.name==='node')nodes.push(node.attribs);
  for(const child of node.children??[])visit(child);
 }
 visit(parseDocument(xml,{xmlMode:true}));
 return nodes;
}

export function center(bounds){
 const match=/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(bounds);
 if(!match)throw Error('Invalid bounds');
 const [left,top,right,bottom]=match.slice(1).map(Number);
 if(right<=left||bottom<=top)throw Error('Empty bounds');
 return [String(Math.floor((left+right)/2)),String(Math.floor((top+bottom)/2))];
}
