import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {until} from './cdp.mjs';

const vault='WBAndroidQA';
export const base='/storage/emulated/0/Documents/'+vault;
const pluginDir=base+'/.obsidian/plugins/daily-workbench';
const picker='com.google.android.documentsui';

export async function createVault(d){
 await d.attach(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Create a vault'));
 const click=async label=>{
  await until(label,()=>d.evaluate(text=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent===text),label),90000);
  await d.evaluate(text=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent===text).click(),label);
 };
 await click('Create a vault');
 await click('Continue without sync');
 await d.wait('vault name',()=>!!document.querySelector('input[placeholder="My vault"]'));
 await d.evaluate(name=>{
  const field=document.querySelector('input[placeholder="My vault"]');
  field.value=name;
  field.dispatchEvent(new Event('input',{bubbles:true}));
 },vault);
 await click('Create a vault');
 await d.nativeTap(picker,'Documents','USE THIS FOLDER');
 await d.nativeTap(picker,'Allow Obsidian to access files in Documents?','ALLOW');
 await checkVault(d);
 await d.wait('initial empty workspace',()=>!!document.querySelector('.workspace-leaf-content')&&!document.body.classList.contains('in-progress'));
 d.shell('input','keyevent','KEYCODE_HOME');
 d.disconnect();
 d.shell('am','force-stop','md.obsidian');
}

async function checkVault(d){
 const state=await until('Android vault ready',()=>d.evaluate(()=>window.app?.workspace?.layoutReady&&({
  name:app.vault.getName(),path:app.vault.adapter.basePath,mobile:app.isMobile,
  android:document.body.classList.contains('is-android'),version:navigator.userAgent,
  width:innerWidth,height:innerHeight,dpr:devicePixelRatio
 })),90000);
 if(!state.mobile||!state.android||state.name!==vault||state.path!==base)throw Error('Unexpected Android vault or platform');
 return state;
}

export function verifyBuild(d,build){
 d.verify();
 for(const [file,hash] of Object.entries(build.artifacts)){
  const actual=d.shell('sha256sum',pluginDir+'/'+file).split(' ')[0];
  if(actual.toUpperCase()!==hash.toUpperCase())throw Error('Device build mismatch: '+file);
 }
}

export async function deploy(d,output){
 const build=JSON.parse(readFileSync('build-info.json','utf8'));
 const {version}=JSON.parse(readFileSync('manifest.json','utf8'));
 d.verify();
 d.shell('mkdir','-p',pluginDir);
 d.adb('push','main.js','manifest.json','styles.css',pluginDir+'/');
 const config=join(output,'community-plugins.json');
 writeFileSync(config,'["daily-workbench"]');
 d.adb('push',config,base+'/.obsidian/');
 verifyBuild(d,build);
 d.shell('am','start','-n','md.obsidian/.MainActivity');
 await d.attach(()=>!!window.app?.vault?.adapter?.basePath||Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Open vault'));
 const prompt=await until('open test vault',()=>d.evaluate(path=>{
  if(window.app?.vault?.adapter?.basePath===path)return 'opening';
  if(document.body?.innerText.includes(path)&&Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Open vault'))return 'confirm';
 },base),90000);
 if(prompt==='confirm')await d.evaluate(()=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Open vault').click());
 const state=await checkVault(d);
 await d.wait('plugin manifest',()=>!!app.plugins.manifests['daily-workbench']);
 if(!await d.evaluate(()=>Object.keys(app.plugins.manifests).join(',')==='daily-workbench'))throw Error('Unexpected plugin');
 await d.wait('trust prompt',()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Trust author and enable plugins'));
 await d.evaluate(()=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Trust author and enable plugins').click());
 await d.wait('plugin startup',()=>!!app.plugins.plugins['daily-workbench']?.workbench&&!!app.commands.commands['daily-workbench:open-home']);
 if(!await d.evaluate(v=>app.plugins.plugins['daily-workbench'].manifest.version===v,version))throw Error('Plugin version mismatch');
 await d.wait('plugin settings',()=>!!app.setting.activeTab&&!document.body.innerText.includes('Trust author and enable plugins'));
 await d.evaluate(()=>app.setting.close());
 return {...state,plugin:version};
}
