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
  const studio=document.querySelector('.wb-studio').getBoundingClientRect();
  return rect.height>=44&&rect.bottom<=studio.top+1&&rect.right<=innerWidth+1&&rect.left>=0;
 }),'导航位于内容区上方且没有横向溢出');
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
 check(!covered.length,'顶栏按钮中心无宿主遮挡'+(covered.length?'，被遮挡 '+covered.join(', '):''));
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
 check(await d.evaluate(()=>!document.querySelector('.wb-capture-bar').getClientRects().length&&!document.querySelector('.wb-record-search').getClientRects().length),'浏览时折叠输入工具和搜索框');
 await d.tap('[data-wb-focus="capture-input"]');
 await d.wait('compose',()=>document.activeElement?.matches('.wb-capture-input')&&document.querySelector('.wb-capture-bar')?.getClientRects().length);
 const note='今天沿着河岸跑了五公里，过了桥以后风小了。下次试试反方向跑。 #跑步';
 await d.evaluate(text=>{
  const input=document.querySelector('.wb-capture-input');
  input.textContent=text;
  input.dispatchEvent(new InputEvent('input',{bubbles:true}));
 },note);
 await d.wait('can save',()=>!document.querySelector('[data-wb-focus="capture-submit"]')?.disabled);
 await d.wait('keyboard settled',()=>!document.body.classList.contains('keyboard-animating'));
 const ime=await d.evaluate(()=>{
  const studio=document.querySelector('.wb-studio').getBoundingClientRect();
  const capture=document.querySelector('.wb-capture').getBoundingClientRect();
  const bar=document.querySelector('.wb-capture-bar').getBoundingClientRect();
  const submit=document.querySelector('[data-wb-focus="capture-submit"]').getBoundingClientRect();
  const pagePad=parseFloat(getComputedStyle(document.querySelector('.wb-page')).paddingBottom)||0;
  const kb=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--keyboard-height'))||0;
  const safe=parseFloat(getComputedStyle(document.body).getPropertyValue('--safe-area-inset-bottom'))||0;
  return {kb,safe,pagePad,studioBottom:studio.bottom,captureBottom:capture.bottom,barBottom:bar.bottom,submitBottom:submit.bottom};
 });
 check(ime.captureBottom<=ime.studioBottom+1&&ime.barBottom<=ime.studioBottom+1&&ime.submitBottom<=ime.studioBottom+1&&(ime.kb<=0||ime.pagePad<=1),'弹出输入法时记录输入框与提交栏完整可见且无底部冗余留白（kb='+ime.kb+', safe='+ime.safe+', pad='+ime.pagePad+'）');
 const edgeIme=await d.evaluate(()=>{
  const el=document.documentElement;
  const vars=['--safe-area-inset-bottom','--keyboard-height'];
  const prev=vars.map(k=>[k,el.style.getPropertyValue(k),el.style.getPropertyPriority(k)]);
  try{
   el.style.setProperty('--safe-area-inset-bottom','280px');
   el.style.setProperty('--keyboard-height','280px');
   const studio=document.querySelector('.wb-studio').getBoundingClientRect();
   const capture=document.querySelector('.wb-capture').getBoundingClientRect();
   const bar=document.querySelector('.wb-capture-bar').getBoundingClientRect();
   const submit=document.querySelector('[data-wb-focus="capture-submit"]').getBoundingClientRect();
   const pagePad=parseFloat(getComputedStyle(document.querySelector('.wb-page')).paddingBottom)||0;
   return {pagePad,studioBottom:studio.bottom,captureBottom:capture.bottom,barBottom:bar.bottom,submitBottom:submit.bottom};
  }finally{
   for(const [k,v,p] of prev){if(v)el.style.setProperty(k,v,p);else el.style.removeProperty(k);}
  }
 });
 check(edgeIme.pagePad<=1&&edgeIme.captureBottom<=edgeIme.studioBottom+1&&edgeIme.barBottom<=edgeIme.studioBottom+1&&edgeIme.submitBottom<=edgeIme.studioBottom+1,'Android 安全区包含键盘高度时不重复扣减工作台底部空间');
 await d.screenshot('compose');
 await d.tap('[data-wb-focus="narrow-tasks"]');
 await d.wait('away',()=>!document.querySelector('.wb-capture-input'));
 await d.tap('[data-wb-focus="narrow-records"]');
 await d.wait('draft restored',text=>document.querySelector('.wb-capture-input')?.textContent===text,note);
 check(await d.evaluate(()=>document.querySelector('.wb-capture-bar').getClientRects().length>0),'切换页签保留草稿和提交入口');
 await d.tap('[data-wb-focus="capture-submit"]');
 await d.wait('record saved',()=>document.querySelector('.wb-record .wb-record-text')?.textContent.includes('沿着河岸'));
 check(await d.evaluate(()=>!document.querySelector('.wb-capture-bar').getClientRects().length&&!document.activeElement?.matches('.wb-capture-input')),'保存后收起输入工具且不抢焦点');
 check(await d.evaluate(()=>document.querySelectorAll('.wb-record .wb-rec-act-btn').length===2&&!!document.querySelector('.wb-record-menu')),'单条记录只保留星标和更多操作');
 check(await d.evaluate(()=>{
  const time=document.querySelector('.wb-record-time').getBoundingClientRect();
  const star=document.querySelector('.wb-rec-act-btn').getBoundingClientRect();
  return time.right<star.left&&star.left>innerWidth/2&&star.height>=44;
 }),'星标与时间分开，按钮位于记录右侧');
 await d.screenshot('records');
 await d.tap('[data-wb-focus="records-search-toggle"]');
 await d.wait('search input',()=>document.activeElement?.matches('.wb-record-search'));
 check(await d.evaluate(()=>document.querySelector('.wb-record-search').getBoundingClientRect().width>innerWidth*.75),'搜索展开为整行');
 await d.screenshot('search');
 await d.tap('[data-wb-focus="records-topics"]');
 await d.wait('filters',()=>document.querySelector('.wb-topics-popup')?.getClientRects().length);
 check(await d.evaluate(()=>!document.querySelector('.wb-record-search').getClientRects().length&&!document.activeElement?.matches('.wb-topics-search')),'空搜索离开后收起且筛选不主动弹键盘');
 check(await d.evaluate(()=>document.querySelector('.wb-topics-popup button[aria-label="清空筛选词"]')?.getClientRects().length===0),'空查询时隐藏筛选浮层清空按钮');
 await d.screenshot('filters');
 check(await d.evaluate(()=>!!document.querySelector('.wb-topics-popup .wb-topic-chip')?.getClientRects().length),'键盘收起后筛选选项保持可用');
 await d.wait('keyboard closed after filters',()=>/^(0px|)$/.test(getComputedStyle(document.documentElement).getPropertyValue('--keyboard-height').trim())&&!document.body.classList.contains('keyboard-animating'));
 check(await d.evaluate(()=>{
  const a=document.querySelector('[data-wb-focus="records-topics"]');
  const r=a.getBoundingClientRect();
  const p=document.querySelector('.wb-topics-popup').getBoundingClientRect();
  const nav=document.querySelector('.mobile-navbar');
  const navRect=nav&&nav.getClientRects().length&&!document.body.classList.contains('is-hidden-nav')?nav.getBoundingClientRect():null;
  const aboveNav=!navRect||navRect.height<=0||p.bottom<=navRect.top+1;
  return a.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&(p.top>=r.bottom||p.bottom<=r.top)&&aboveNav;
 }),'键盘收起后筛选浮层跟随触发按钮且不遮挡按钮或悬浮导航栏');
 await d.tap('[data-wb-focus="records-topics"]');
 await d.wait('close filters',()=>!document.querySelector('.wb-topics-popup'));
 await d.tap('[data-wb-focus="records-topics"]');
 await d.wait('reopen filters for back',()=>document.querySelector('.wb-topics-popup')?.getClientRects().length);
 d.shell('input','keyevent','KEYCODE_BACK');
 await d.wait('back closes filters',()=>!document.querySelector('.wb-topics-popup'));
 check(await d.evaluate(()=>!document.querySelector('.wb-topics-popup')),'Android 返回键关闭筛选浮层');
 await d.tap('.wb-record-menu');
 await d.wait('record menu',()=>document.querySelector('.menu')?.getClientRects().length);
 await d.screenshot('record-menu');
 d.shell('input','keyevent','KEYCODE_BACK');
 await d.wait('close menu',()=>!document.querySelector('.menu'));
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
 await d.wait('article ready',()=>app.workspace.activeLeaf.view.editor?.getValue().includes('Only selected text'));
 check(await d.evaluate(()=>{
  const editor=app.workspace.activeLeaf.view.editor;
  editor.setSelection({line:4,ch:0},{line:4,ch:4});
  return editor.getSelection()==='Only'&&!document.querySelector('.wb-share-article');
 }),'编辑状态下有选区且不显示正文上方分享按钮');
 await d.screenshot('article');
 await d.tap('.workspace-leaf.mod-active .view-action[aria-label="更多选项"], .workspace-leaf.mod-active .view-action[aria-label="More options"]');
 await d.wait('file menu',()=>!!document.querySelector('.menu .menu-item'));
 const shareLabel=await d.evaluate(()=>app.plugins.getPlugin('daily-workbench').t('shareImage'));
 const point=await d.tap('.menu .menu-item-title',shareLabel);
 await d.wait('PNG preview',()=>document.querySelector('.wb-share-preview')?.naturalWidth===1600);
 check(await d.evaluate(()=>!!document.querySelector('.wb-share')?.getClientRects().length),'Android 系统点按文件菜单 ('+point.x+', '+point.y+') 打开整篇预览');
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

async function batchAdd({d,check}){
 const input='[data-wb-focus="batch-add-input"]';
 const submit='[data-wb-focus="batch-add-submit"]';
 const opened=()=>!!document.querySelector('.modal-content.wb-batch-add '+input);
 await d.evaluate(async()=>{
  const leaf=app.workspace.getLeavesOfType('daily-workbench')[0];
  if(!leaf)return;
  await leaf.loadIfDeferred();
  app.workspace.setActiveLeaf(leaf,{focus:true});
  if(typeof leaf.view.render==='function')await leaf.view.render();
 });
 if(!await d.evaluate(()=>app.workspace.activeLeaf?.view.getViewType()==='daily-workbench'&&!!document.querySelector('.wb-narrow-switch .wb-nav-trigger')?.getClientRects().length))await openWorkbench(d,check);
 await d.tap('[data-wb-focus="narrow-tasks"]');
 await d.wait('tasks',()=>document.querySelector('[data-wb-focus="narrow-tasks"]')?.getAttribute('aria-pressed')==='true');
 await d.tap('[data-wb-focus="quick-batch-add"]');
 await d.wait('batch modal',()=>!!document.querySelector('.modal-content.wb-batch-add [data-wb-focus="batch-add-input"]')&&document.querySelector('.modal-content.wb-batch-add')?.textContent.includes('写入：'));
 check(await d.evaluate(input=>document.activeElement!==document.querySelector(input),input),'手机端打开后不抢占大纲焦点');
 check(await d.evaluate(()=>{
  const box=document.querySelector('.modal.wb-batch-add-modal').getBoundingClientRect();
  return box.left>=0&&box.right<=innerWidth+1&&box.top>=0&&box.height>0;
 }),'批量添加弹窗完整位于视口宽度内');
 await d.screenshot('batch-add-empty');
 await d.tap(input);
 await d.wait('keyboard shown',()=>parseFloat(getComputedStyle(document.body).getPropertyValue('--keyboard-height'))>0);
 const reach=await d.evaluate(()=>{
  const kb=parseFloat(getComputedStyle(document.body).getPropertyValue('--keyboard-height'));
  const visible=innerHeight-kb;
  const box=document.querySelector('.modal.wb-batch-add-modal').getBoundingClientRect();
  const area=document.querySelector('.wb-batch-add .wb-batch-textarea').getBoundingClientRect();
  const close=document.querySelector('.modal.wb-batch-add-modal .modal-close-button,.modal.wb-batch-add-modal .modal-header-button');
  const closeBox=close?.getBoundingClientRect();
  const parts={
   insideWidth:box.left>=0&&box.right<=innerWidth+1,
   inputTopVisible:area.top>=box.top&&area.top<visible,
   closeVisible:!!closeBox&&closeBox.bottom<=visible,
   closeTappable:!!closeBox&&close.contains(document.elementFromPoint(closeBox.left+closeBox.width/2,closeBox.top+closeBox.height/2)),
  };
  return {parts,kb,visible,boxBottom:box.bottom,areaTop:area.top,closeBottom:closeBox?.bottom??null};
 });
 const failed=Object.entries(reach.parts).filter(([,ok])=>!ok).map(([name])=>name);
 check(!failed.length,'键盘弹出时大纲输入框顶部与关闭按钮在键盘之上可见且可点'+(failed.length?'（未达标：'+failed.join('、')+' kb='+reach.kb+' visible='+reach.visible+' boxBottom='+reach.boxBottom+' areaTop='+reach.areaTop+' closeBottom='+reach.closeBottom+'）':''));
 await d.screenshot('batch-add-keyboard');
 d.shell('input','keyevent','KEYCODE_BACK');
 await d.wait('keyboard hidden',()=>!parseFloat(getComputedStyle(document.body).getPropertyValue('--keyboard-height'))&&!document.body.classList.contains('keyboard-animating'));
 check(await d.evaluate(input=>!!document.querySelector(input),input),'收起键盘后弹窗仍打开');
 const outline='安卓批添甲 !高\n  安卓批添子\n安卓批添乙';
 await d.evaluate((selector,text)=>{const field=document.querySelector(selector);field.value=text;field.dispatchEvent(new Event('input',{bubbles:true}));},input,outline);
 await d.wait('preview ready',()=>!document.querySelector('[data-wb-focus="batch-add-submit"]')?.disabled&&document.querySelector('[data-wb-focus="batch-add-submit"]')?.textContent.includes('3'));
 check(await d.evaluate(()=>document.querySelector('.wb-batch-preview').textContent.includes('2 条根任务')&&document.querySelector('.wb-batch-preview').textContent.includes('1 条子任务')),'触摸端预览统计三层数量');
 await d.screenshot('batch-add-ready');
 await d.tap(submit);
 await d.wait('modal closed',()=>!document.querySelector('.modal-content.wb-batch-add'));
 const written=await d.evaluate(async()=>{const p=app.plugins.plugins['daily-workbench'];const target=await p.workbench.preview();return await app.vault.adapter.read(target.path);});
 check(written.includes('安卓批添甲')&&written.includes('安卓批添子')&&written.includes('安卓批添乙'),'触摸提交后三条任务写入日记');
 const undone=await d.evaluate(async()=>{
  const undo=document.querySelector('.wb-toast-undo');
  if(!undo)return null;
  undo.click();
  for(let i=0;i<40;i++){
   await new Promise(r=>setTimeout(r,50));
   const p=app.plugins.plugins['daily-workbench'];
   const target=await p.workbench.preview();
   if(!(await app.vault.adapter.read(target.path)).includes('安卓批添甲'))return true;
  }
  return false;
 });
 check(undone!==null,'批量添加后出现撤销入口');
 check(undone===true,'触摸撤销后日记移除整批任务');
 await d.screenshot('batch-add-undo');
}

export const journeys={smoke,navigation,share,batchAdd};
