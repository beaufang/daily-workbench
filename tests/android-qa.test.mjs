import {describe,expect,it,vi} from 'vitest';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {center,device,nativeNodes} from '../qa/android/device.mjs';
import {until,visiblePage,connect} from '../qa/android/cdp.mjs';
import {verifyBuild} from '../qa/android/setup.mjs';

describe('Android QA',()=>{
 it('拒绝物理设备和未隔离的 AVD，且不执行 adb 操作',()=>{
  expect(()=>device('phone','wbqa_123456789abc','.',[])).toThrow('isolated');
  expect(()=>device('emulator-5680','personal','.',[])).toThrow('isolated');
 });
 it('只连接当前可见的 Obsidian 页面，忽略同网址的空白 WebView',()=>{
  const page={type:'page',url:'http://localhost/',webSocketDebuggerUrl:'ws://localhost/devtools/page/1'};
  expect(visiblePage({...page,description:'{"visible":false,"empty":true}'})).toBe(false);
  expect(visiblePage({...page,description:'{"visible":true,"empty":false,"width":720,"height":1600}'})).toBe(true);
  expect(visiblePage({...page,url:'about:blank'})).toBe(false);
 });
 it('首次引导切换 WebView 时重新选择目标，正式会话断开则直接报错',async()=>{
  const pages=['splash','main'];
  const opened=[];
  class Socket{
   static OPEN=1;
   readyState=1;
   constructor(url){
    this.id=url.split('/').pop();
    opened.push(this.id);
    queueMicrotask(()=>this.onopen());
   }
   send(data){
    const {id,method}=JSON.parse(data);
    if(this.id==='splash')return this.close();
    const result=method==='Runtime.evaluate'?{result:{value:true}}:{};
    queueMicrotask(()=>this.onmessage({data:JSON.stringify({id,result})}));
   }
   close(){this.readyState=3;this.onclose?.();}
  }
  vi.stubGlobal('WebSocket',Socket);
  vi.stubGlobal('fetch',async()=>({json:async()=>{
   const id=pages.shift();
   return [{type:'page',id,url:'http://localhost/',webSocketDebuggerUrl:'ws://localhost/'+id,description:'{"visible":true,"empty":false,"width":720,"height":1600}'}];
  }}));
  try{
   const session=await connect(1234,[],()=>true);
   expect(opened).toEqual(['splash','main']);
   session.close();
   await expect(session.evaluate(()=>true)).rejects.toThrow('disconnected');
  }finally{vi.unstubAllGlobals();}
 });
 it('通过 Android 的界面树定位系统按钮，拒绝无效触摸范围',()=>{
  const [button]=nativeNodes('<hierarchy><node text="ALLOW" bounds="[40,120][240,181]" clickable="true" /></hierarchy>');
  expect(button.text).toBe('ALLOW');
  expect(center(button.bounds)).toEqual(['140','150']);
  expect(()=>center('[0,0][0,0]')).toThrow('Empty');
  expect(()=>center('unknown')).toThrow('Invalid');
 });
 it('部署和收尾都能拦截设备上的构建漂移',()=>{
  const fake={verify(){},shell:()=> '1234  /path/main.js'};
  expect(()=>verifyBuild(fake,{artifacts:{'main.js':'4321'}})).toThrow('Device build mismatch');
 });
 it('界面条件不满足时带步骤名超时，操作异常直接失败',async()=>{
  await expect(until('preview',()=>false,1)).rejects.toThrow('Timeout: preview');
  await expect(until('preview',()=>{throw Error('disconnected');})).rejects.toThrow('disconnected');
 });
 it.runIf(process.platform==='win32')('创建前拦截非法端口，不会复用已有模拟器',()=>{
  const script=resolve('qa/android/emulator.ps1').replaceAll("'","''");
  const output=execFileSync('pwsh',['-NoProfile','-Command',`
   . '${script}'
   function adb { "emulator-5680 device" }
   foreach($port in 5681,5680){
    try{Start-AndroidQaEmulator @{name='wbqa_123456789abc';port=$port}}catch{$_.Exception.Message}
   }`],{encoding:'utf8',windowsHide:true});
  expect(output).toContain('Invalid QA emulator');
  expect(output).toContain('Already running');
 });
});
