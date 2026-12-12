(async()=>{
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==globalThis.qaExpectedVault)throw Error('Refusing non-QA vault');
 const fs=require('fs'),p=app.plugins.plugins['daily-workbench'],original=structuredClone(p.settings),checks=[],made=[],pending=[];
 const pause=ms=>new Promise(r=>setTimeout(r,ms));const wait=async(test,label)=>{for(let i=0;i<160;i++){if(await test())return;await pause(50);}throw Error('Timeout: '+label);};
 const check=(label,pass)=>checks.push({label,pass:!!pass});const ui=eval(fs.readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 const field=()=>[...document.querySelectorAll('.wb-record-input[aria-label="记录内容"]')].at(-1);const modal=()=>field().closest('.modal-content');const button=label=>[...modal().querySelectorAll('button')].find(el=>el.textContent.trim()===label);
 const caret=(el,offset)=>{const locate=start=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;let last=el;let remaining=start;while((node=walker.nextNode())){last=node;if(remaining<=(node.textContent||'').length)return [node,remaining];remaining-=(node.textContent||'').length;}return [last,last===el?0:(last.textContent||'').length];};const a=locate(offset);document.getSelection().setBaseAndExtent(a[0],a[1],a[0],a[1]);};
 const input=text=>{field().focus();field().textContent=text;caret(field(),text.length);field().dispatchEvent(new Event('input',{bubbles:true}));};const open=async()=>{app.commands.executeCommandById('daily-workbench:capture');await wait(()=>field(),'capture open');await pause(60);};
 const locked=()=>field().getAttribute('aria-disabled')==='true';
 const chips=()=>modal().querySelectorAll('.wb-attachment-chip');
 const paste=()=>{const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'异步回归截图.png',{type:'image/png'}));field().focus();caret(field(),(field().textContent||'').length);field().dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));};
 const originalSubmit=p.capture.submit,originalSave=p.capture.saveAttachment;let daily,backup;const releases=[];
 const gate=()=>{let release;const promise=new Promise(resolve=>{release=resolve;});releases.push(release);return {promise,release};};
 try{
  await ui.closeModals();await p.save();daily=await p.capture.preview('daily');backup=await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):null;
  const saving=gate();let started=false;
  p.capture.submit=function(...args){started=true;const job=(async()=>{await saving.promise;return originalSubmit.apply(this,args);})();pending.push(job);return job;};
  await open();await wait(()=>button('记录')&&modal().textContent.includes('写入：'),'record ready');const title='QA 异步提交 '+Date.now();input(title);await wait(()=>!button('记录').disabled,'submit enabled');button('记录').click();await wait(()=>started,'submit started');await ui.closeModals();await open();
  check('提交中重开保留正在保存的正文',field().textContent===title);check('提交中重开输入保持禁用',locked());check('提交中重开不允许重复提交',button('记录').disabled);
  saving.release();await wait(async()=>(await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):'').includes(title),'record written');await pause(120);
  check('成功提交会清空重开窗口中的正文',field().textContent==='');check('成功提交会恢复重开窗口的控件',!locked()&&button('记录').disabled);check('重开窗口显示成功反馈',modal().querySelector('[role="status"]')?.textContent.includes('已记录'));
  check('关闭重开不重复写回正文',(await app.vault.adapter.read(daily.path)).split(title).length===2);input('');await ui.closeModals();p.capture.submit=originalSubmit;
  const failing=gate();started=false;const failedText='QA 保存失败保留草稿';
  p.capture.submit=function(){started=true;const job=(async()=>{await failing.promise;throw Error('QA 保存失败');})();pending.push(job);return job;};
  await open();await wait(()=>button('记录')&&modal().textContent.includes('写入：'),'failure case ready');input(failedText);await wait(()=>!button('记录').disabled,'failure submit enabled');button('记录').click();await wait(()=>started,'failure started');await ui.closeModals();await open();failing.release();await Promise.allSettled(pending);await pause(120);
  check('提交失败会保留重开窗口的正文',field().textContent===failedText);check('提交失败会恢复重开窗口的控件',!locked()&&!button('记录').disabled);check('重开窗口显示失败与保留提示',modal().querySelector('[role="status"]')?.textContent.includes('输入已保留'));
  check('失败提交不写回日记',!(await app.vault.adapter.read(daily.path)).includes(failedText));input('');await ui.closeModals();p.capture.submit=originalSubmit;
  const uploading=gate();let fileStarted=false,submitCalls=0;
  p.capture.submit=function(...args){submitCalls++;return originalSubmit.apply(this,args);};
  p.capture.saveAttachment=function(...args){fileStarted=true;const job=(async()=>{await uploading.promise;const path=await originalSave.apply(this,args);made.push(path);return path;})();pending.push(job);return job;};
  await open();input('附件保存前旧草稿');paste();await wait(()=>fileStarted,'file started');await ui.closeModals();await open();
  check('附件保存中重开后允许继续输入',!locked());check('附件保存中重开后暂缓提交',button('记录').disabled);check('附件保存进度在重开窗口可见',modal().querySelector('[role="status"]')?.textContent.includes('正在保存附件'));
  const newer='附件保存中输入的新草稿';input(newer);button('记录').click();await pause(100);check('附件保存结束前点击提交不写回',submitCalls===0);
  uploading.release();await wait(()=>made.length>0,'file saved');await pause(120);const firstPath=made[0];
  check('附件保存完成不覆盖新输入',field().textContent.includes(newer));check('附件引用加入当前草稿',field().textContent.includes(firstPath));check('附件保存完成恢复当前窗口提交',!button('记录').disabled);check('附件保存完成更新当前预览',chips().length===1);
  await ui.closeModals();await open();check('再次重开仍保留新草稿和附件',field().textContent.includes(newer)&&field().textContent.includes(firstPath));check('再次重开不复活旧草稿',!field().textContent.includes('附件保存前旧草稿'));
  modal().querySelector('.wb-attachment-remove')?.click();check('异步恢复后的附件可以移除',!field().textContent.includes(firstPath)&&chips().length===0);check('移除异步附件引用保留文件',await app.vault.adapter.exists(firstPath));
  const fileFailure=gate();fileStarted=false;p.capture.saveAttachment=function(){fileStarted=true;const job=(async()=>{await fileFailure.promise;throw Error('QA 附件失败');})();pending.push(job);return job;};
  input('附件失败保留正文');paste();await wait(()=>fileStarted,'file failure started');check('附件失败前仍阻止提前提交',button('记录').disabled);fileFailure.release();await Promise.allSettled(pending);await pause(120);
  check('附件保存失败保留正文',field().textContent==='附件失败保留正文');check('附件保存失败后恢复提交',!button('记录').disabled);check('附件保存失败不显示幽灵预览',chips().length===0);
  p.capture.saveAttachment=async function(...args){const path=await originalSave.apply(this,args);made.push(path);return path;};paste();await wait(()=>chips().length===1&&!button('记录').disabled,'file retry succeeded');const lastPath=made.at(-1);check('附件保存失败后可以重试',field().textContent.includes(lastPath));
  button('记录').click();await wait(async()=>(await app.vault.adapter.read(daily.path)).includes(lastPath)&&field().textContent==='','final record saved');check('最终提交完整保存正文与附件',(await app.vault.adapter.read(daily.path)).includes('附件失败保留正文')&&chips().length===0);
  return {passed:checks.filter(c=>c.pass).length,results:checks.filter(c=>c.pass).map(c=>c.label),checks,failed:checks.filter(c=>!c.pass).map(c=>c.label)};
 }finally{
  for(const release of releases)release();await Promise.allSettled(pending);await pause(100);p.capture.submit=originalSubmit;p.capture.saveAttachment=originalSave;
  if(field())input('');await ui.closeModals();if(daily&&backup!==undefined){const file=app.vault.getAbstractFileByPath(daily.path);if(backup===null){if(file)await app.vault.delete(file);}else if(file)await app.vault.modify(file,backup);else await app.vault.create(daily.path,backup);}
  for(const path of made){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file);}p.settings=original;await p.save();p.data.invalidate();p.records.resetIndex();
 }
})()
