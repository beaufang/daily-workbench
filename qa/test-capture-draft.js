(async()=>{
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['daily-workbench'],original=structuredClone(p.settings),fs=require('fs'),win=require('@electron/remote').getCurrentWindow();
 const dark=document.body.classList.contains('theme-dark'),checks=[],shots=[],made=[];const output=globalThis.qaCaptureRoot+'/capture-draft';fs.mkdirSync(output,{recursive:true});
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));const wait=async(test,label)=>{for(let i=0;i<120;i++){if(await test())return;await pause(50);}throw Error('Timeout: '+label);};
 const check=(label,pass)=>checks.push({label,pass:!!pass});
 const modalUi=eval(fs.readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 const fields=()=>[...document.querySelectorAll('.wb-record-input[aria-label="记录内容"]')];const field=()=>fields().at(-1);const bar=()=>field()?.closest('.modal-content').querySelector('.wb-attachment-bar');
 const submit=()=>[...field().closest('.modal-content').querySelectorAll('button')].find(el=>el.textContent.trim()==='记录');
 const caret=(el,offset)=>{const locate=start=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;let last=el;let remaining=start;while((node=walker.nextNode())){last=node;if(remaining<=(node.textContent||'').length)return [node,remaining];remaining-=(node.textContent||'').length;}return [last,last===el?0:(last.textContent||'').length];};const a=locate(offset);document.getSelection().setBaseAndExtent(a[0],a[1],a[0],a[1]);};
 const offset=el=>{const sel=document.getSelection();if(!sel.anchorNode||!el.contains(sel.anchorNode))return -1;const range=sel.getRangeAt(0).cloneRange();range.selectNodeContents(el);range.setEnd(sel.anchorNode,sel.anchorOffset);return range.toString().length;};
 const input=text=>{field().focus();field().textContent=text;caret(field(),text.length);field().dispatchEvent(new Event('input',{bubbles:true}));};
 const open=async()=>{app.commands.executeCommandById('daily-workbench:capture');await wait(()=>field()&&!submit().disabled,'capture ready');};
 const shot=async name=>{await pause(400);const file=output+'/'+name+'.png';fs.writeFileSync(file,(await win.webContents.capturePage()).toPNG());shots.push(file);};
 const paste=async()=>{const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'草稿截图.png',{type:'image/png'}));field().focus();caret(field(),(field().textContent||'').length);field().dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));await wait(()=>bar()?.querySelector('.wb-attachment-chip'),'attachment preview');const path=/!\[\[(Attachments\/[^\]]+)\]\]/.exec(field().textContent)?.[1];if(!path)throw Error('Missing attachment embed');made.push(path);return path;};
 const rgb=value=>{const numbers=value.match(/[\d.]+/g)?.map(Number);if(!numbers||numbers.length<3)throw Error('Unknown color: '+value);return numbers;};
 const luminance=color=>color.slice(0,3).map(value=>{const v=value/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
 let daily,backup,root,rootStyle;
 try{
  await modalUi.closeModals();await p.save();
  daily=await p.capture.preview('daily');backup=await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):null;
  await open();const first=field();const text='QA 快速记录草稿 '+Date.now();input(text);caret(first,3);await open();
  check('重复执行快速记录只保留一个窗口',fields().length===1);check('再次打开复用原输入框',field()===first);check('再次打开保留草稿',field().textContent===text);check('再次打开保持输入焦点与光标',document.activeElement===first&&offset(first)===3);
  submit().click();await wait(async()=>(await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):'').includes(text)&&!field().textContent,'record saved');
  check('提交后所有快速记录输入框均清空',fields().every(el=>el.textContent===''));check('一次提交只写一条记录',(await app.vault.adapter.read(daily.path)).split(text).length===2);
  await modalUi.closeModals();await open();check('提交后重开没有旧草稿',field().textContent==='');
  const attachment=await paste();check('粘贴后显示一枚附件预览',bar().querySelectorAll('.wb-attachment-chip').length===1);
  await modalUi.closeModals();await open();
  check('重开保留正文附件引用',field().textContent.includes(attachment));check('重开恢复附件预览',bar().querySelectorAll('.wb-attachment-chip').length===1);check('重开恢复图片缩略图',!!bar().querySelector('img.wb-attachment-thumb[src]'));
  await shot('attachment-restored');
  bar().querySelector('.wb-attachment-remove')?.click();
  check('移除恢复的预览同时移除正文引用',!field().textContent.includes(attachment));check('移除引用保留附件文件',await app.vault.adapter.exists(attachment));
  input('');await modalUi.closeModals();await open();check('移除附件后重开没有幽灵预览',bar().querySelectorAll('.wb-attachment-chip').length===0);
  const saved=await paste();submit().click();await wait(async()=>(await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):'').includes(saved)&&!field().textContent,'attachment saved');
  check('提交附件后预览清空',bar().querySelectorAll('.wb-attachment-chip').length===0);await modalUi.closeModals();await open();check('附件提交后重开正文与预览均为空',field().textContent===''&&bar().querySelectorAll('.wb-attachment-chip').length===0);await modalUi.closeModals();
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}app.workspace.setActiveLeaf(leaf,{focus:false});root=leaf.view.contentEl;rootStyle=root.getAttribute('style');await leaf.view.render();
  for(const theme of ['light','dark','dark-main']){
   document.body.classList.toggle('theme-dark',theme!=='light');document.body.classList.toggle('theme-light',theme==='light');
   if(theme==='dark-main'){root.style.setProperty('--background-primary','#100F0F');root.style.setProperty('--text-normal','#CECDC3');root.style.setProperty('--text-muted','#878580');root.style.setProperty('--text-faint','#575653');}
   await pause(150);
   for(const selector of ['.wb-pane[data-wb-mod="tasks"] .wb-search','[data-wb-focus="records-search"]']){
    const el=root.querySelector(selector);if(!el)throw Error('Missing search '+selector);const style=getComputedStyle(el,'::placeholder');const bg=rgb(getComputedStyle(root).backgroundColor);const fg=rgb(style.color);const opacity=Number(style.opacity)*(fg[3]??1);const mixed=fg.slice(0,3).map((v,i)=>v*opacity+bg[i]*(1-opacity));const ratio=contrast(mixed,bg);
    check(theme+' '+selector+'：搜索提示文字对比度达到4.5:1（实测 '+ratio.toFixed(2)+'）',ratio>=4.5);check(theme+' '+selector+'：占位文字不额外降低透明度',Number(style.opacity)===1);
   }
   await shot('search-'+theme);
  }
  return {passed:checks.filter(c=>c.pass).length,results:checks.filter(c=>c.pass).map(c=>c.label),checks,failed:checks.filter(c=>!c.pass).map(c=>c.label),shots};
 }finally{
  if(field())input('');await modalUi.closeModals();if(root){if(rootStyle===null)root.removeAttribute('style');else if(rootStyle!==undefined)root.setAttribute('style',rootStyle);}
  document.body.classList.toggle('theme-dark',dark);document.body.classList.toggle('theme-light',!dark);
  if(daily&&backup!==undefined){const file=app.vault.getAbstractFileByPath(daily.path);if(backup===null){if(file)await app.vault.delete(file);}else if(file)await app.vault.modify(file,backup);else await app.vault.create(daily.path,backup);}
  for(const path of made){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}
  p.settings=original;await p.save();p.data.invalidate();p.records.resetIndex();
 }
})()
