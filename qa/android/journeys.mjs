import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {base} from './setup.mjs';

async function openWorkbench(d,check){
 check(await d.evaluate(()=>app.commands.executeCommandById('daily-workbench:open-home')),'工作台命令可用');
 await d.wait('mobile navigation',()=>app.workspace.activeLeaf?.view.getViewType()==='daily-workbench'&&!!document.querySelector('.wb-narrow-switch .wb-nav-trigger')?.getClientRects().length);
}

async function smoke({d,check}){
 await openWorkbench(d,check);
 check(await d.evaluate(()=>{
  const rect=document.querySelector('.wb-narrow-switch').getBoundingClientRect();
  return rect.height>0&&rect.bottom<=innerHeight+1&&rect.right<=innerWidth+1;
 }),'底栏位于手机视口内');
 check(await d.evaluate(()=>!!document.querySelector('.wb-capture .wb-record-input')),'记录输入框已挂载');
}

async function navigation({d,check}){
 if(!await d.evaluate(()=>app.workspace.activeLeaf?.view.getViewType()==='daily-workbench'))await openWorkbench(d,check);
 const covered=await d.evaluate(()=>{
  const buttons=[...document.querySelectorAll('.wb-narrow-switch button')];
  return buttons.filter(btn=>{
   const r=btn.getBoundingClientRect();
   return !btn.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }).map(btn=>btn.textContent);
 });
 check(!covered.length,'底栏按钮中心无宿主遮挡'+(covered.length?'，被遮挡 '+covered.join(', '):''));
 await d.tap('[data-wb-focus="narrow-tasks"]');
 await d.wait('tasks',()=>document.querySelector('[data-wb-focus="narrow-tasks"]')?.getAttribute('aria-pressed')==='true');
 await d.screenshot('tasks');
 await d.tap('[data-wb-focus="narrow-records"]');
 await d.wait('records',()=>document.querySelector('[data-wb-focus="narrow-records"]')?.getAttribute('aria-pressed')==='true');
 check(await d.evaluate(()=>!!document.querySelector('.wb-capture .wb-record-input')),'触摸切换任务和记录');
 await d.tap('.wb-narrow-switch .wb-nav-trigger');
 await d.wait('tools menu',()=>!!document.querySelector('.wb-nav-menu .wb-nav-close'));
 check(await d.evaluate(()=>document.querySelector('.wb-nav-grid button')?.getBoundingClientRect().height>=44),'触摸菜单可展开且按钮高度至少 44px');
 await d.screenshot('tools');
 await d.tap('.wb-nav-close');
 await d.wait('close tools',()=>!document.querySelector('.wb-nav-menu'));
 check(await d.evaluate(()=>!document.querySelector('.wb-page').inert),'关闭菜单后恢复工作台交互');
 await d.screenshot('navigation');
}

async function share({d,check,output}){
 const source='# Android QA\n\n![[swatch.png]]\n\nOnly selected text';
 await d.evaluate(async source=>{
  const canvas=document.createElement('canvas');
  canvas.width=360;canvas.height=80;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#09f012';ctx.fillRect(0,0,360,80);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve));
  await app.vault.createBinary('swatch.png',await blob.arrayBuffer());
  const file=await app.vault.create('Share.md',source);
  await app.workspace.getLeaf('tab').openFile(file,{state:{mode:'source'}});
 },source);
 await d.wait('share button',()=>app.workspace.activeLeaf.view.editor?.getValue().includes('Only selected text')&&!!document.querySelector('.wb-share-article'));
 check(await d.evaluate(()=>{
  const editor=app.workspace.activeLeaf.view.editor;
  editor.setSelection({line:4,ch:0},{line:4,ch:4});
  const buttons=document.querySelectorAll('.wb-share-article');
  return editor.getSelection()==='Only'&&buttons.length===1&&buttons[0].getBoundingClientRect().height>=40;
 }),'编辑状态下有选区且分享整篇按钮唯一可见');
 await d.screenshot('article');
 const position=await d.evaluate(()=>{
  const el=document.querySelector('.wb-share-article');
  const header=el.closest('.workspace-leaf-content').querySelector('.view-header');
  const safeTop=parseFloat(getComputedStyle(document.body).getPropertyValue('--safe-area-inset-top'));
  return {top:el.getBoundingClientRect().top,header:header?.getBoundingClientRect().bottom??0,safeTop};
 });
 check(position.top>=Math.max(position.header,position.safeTop)-1,'分享整篇按钮位于状态栏及文章标题栏下方');
 const point=await d.tap('.wb-share-article');
 await d.wait('PNG preview',()=>document.querySelector('.wb-share-preview')?.naturalWidth===1600);
 check(await d.evaluate(()=>!!document.querySelector('.wb-share')?.getClientRects().length),'Android 系统点按 ('+point.x+', '+point.y+') 打开整篇预览');
 const info=await d.evaluate(()=>{
  const root=document.querySelector('.wb-share'),img=root.querySelector('.wb-share-preview');
  const canvas=document.createElement('canvas');
  canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(img,0,0);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let green=0;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i+1]>210&&pixels[i]<40&&pixels[i+2]<50)green++;
  return {title:root.querySelector('textarea').value,green,overflow:root.scrollWidth-root.clientWidth};
 });
 check(info.title==='Android QA','有选区时仍分享整篇文章');
 check(info.overflow<=1,'分享面板无横向溢出');
 check(info.green>30000,'PNG 包含合成图片的特征色');
 await d.screenshot('share');
 await d.tap('.wb-share-actions button.mod-cta');
 const path=await d.wait('save PNG',()=>document.querySelector('.wb-share-status')?.textContent.includes('已保存')&&app.vault.getRoot().children.find(f=>/^Note-\d+-001\.png$/.test(f.name))?.path);
 check(/^Note-\d+-001\.png$/.test(path),'生成单页附件');
 d.adb('pull',base+'/'+path,join(output,'saved.png'));
 const saved=readFileSync(join(output,'saved.png'));
 check(saved.readUInt32BE(16)===1600&&saved.readUInt32BE(20)===2000,'从 Android 文件系统读回 1600 × 2000 图片');
 check(await d.evaluate(async path=>{
  const a=new Uint8Array(await app.vault.adapter.readBinary(path));
  const b=new Uint8Array(await (await fetch(document.querySelector('.wb-share-preview').src)).arrayBuffer());
  return a.length===b.length&&a.every((v,i)=>v===b[i]);
 },path),'保存内容与预览逐字节一致');
 check(await d.evaluate(async text=>(await app.vault.adapter.read('Share.md'))===text,source),'原笔记未改变');
}

export const journeys={smoke,navigation,share};
