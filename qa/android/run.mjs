import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {device} from './device.mjs';
import {createVault,deploy,verifyBuild} from './setup.mjs';
import {journeys} from './journeys.mjs';

const [serial,name,output,profile,apk]=process.argv.slice(2);
const report={profile,serial,name,errors:[],results:[],assertions:0};
const d=device(serial,name,output,report.errors);
const phase=label=>{report.phase=label;console.log('[android]',label);};
async function reset(d){
 await d.evaluate(async()=>{
  for(let i=0;i<4;i++){
   const gate=[...document.querySelectorAll('.modal-container .wb-modal-gate button')].find(b=>b.textContent.trim()==='放弃修改');
   if(gate){gate.click();await new Promise(r=>setTimeout(r,250));continue;}
   const close=document.querySelector('.modal-container .modal-close-button,.modal-container .modal-header-button');
   if(close){close.click();await new Promise(r=>setTimeout(r,250));continue;}
   break;
  }
  document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
 });
 if(await d.evaluate(()=>parseFloat(getComputedStyle(document.body).getPropertyValue('--keyboard-height'))>0))d.shell('input','keyevent','KEYCODE_BACK');
}
try{
 phase('install');
 d.shell('input','keyevent','KEYCODE_WAKEUP');
 d.shell('wm','dismiss-keyguard');
 d.adb('install',apk);
 d.shell('appops','set','md.obsidian','MANAGE_EXTERNAL_STORAGE','allow');
 d.shell('am','start','-n','md.obsidian/.MainActivity');
 phase('vault');
 await createVault(d);
 report.onboardingErrors=report.errors.splice(0);
 phase('deploy');
 report.platform=await deploy(d,output);
 const build=JSON.parse(readFileSync('build-info.json','utf8'));
 for(const [id,run] of Object.entries(journeys)){
  if(profile!=='full'&&profile!==id.toLowerCase())continue;
  phase(id);
  const step={id,checks:[]};
  report.results.push(step);
  const check=(condition,label)=>{
   if(!condition)throw Error(id+': '+label);
   step.checks.push(label);
   report.assertions++;
  };
  let failure;
  for(let attempt=0;attempt<2;attempt++){
   const before=report.assertions;
   try{
    await reset(d);
    d.foreground();
    await run({d,check,output});
    d.foreground();
    failure=undefined;
    break;
   }catch(error){
    failure=error;
    step.checks=[];
    report.assertions=before;
    if(!/Not Responding|inactive Obsidian/.test(String(error.message)))break;
    step.retried=true;
    console.error('[android] retry '+id+' after overlay: '+error.message);
   }
  }
  if(failure)throw failure;
  if(!step.checks.length)throw Error('No checks: '+id);
  step.passed=true;
 }
 if(!report.results.length)throw Error('Empty profile: '+profile);
 phase('verify');
 verifyBuild(d,build);
 if(report.errors.length)throw Error('Uncaught WebView errors');
 report.passed=true;
}catch(error){
 report.failure=error.stack;
 try{await d.screenshot('failure');}catch{}
 try{report.screen=await d.evaluate(()=>({url:location.href,body:document.body?.className,buttons:[...document.querySelectorAll('button')].filter(el=>el.getClientRects().length).slice(0,12).map(el=>el.textContent.slice(0,60))}));}catch{}
 try{writeFileSync(join(output,'logcat.txt'),d.adb('logcat','-d','-t','200','AndroidRuntime:E','chromium:E','Capacitor/Console:E','*:S'));}catch{}
 throw error;
}finally{
 try{d.disconnect();}finally{writeFileSync(join(output,'journeys.json'),JSON.stringify(report,null,2));}
}
