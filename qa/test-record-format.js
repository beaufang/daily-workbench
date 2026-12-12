(async()=>{
 const p=app.plugins.plugins['daily-workbench'],results=[],fs=require('fs');
 const assert=(ok,name)=>{if(!ok)throw Error(name);results.push(name);};
 const wait=async(test,name)=>{for(let n=0;n<120;n++){if(await test())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
 const matrix=JSON.parse(fs.readFileSync(globalThis.qaScriptRoot+'/../tests/fixtures/record-format.json','utf8').replace(/^\uFEFF/,''));
 const ids=[...new Set(matrix.map(row=>row.id))],manager=app.hotkeyManager,saved=ids.map(id=>[id,manager.getHotkeys(id)]);
 const bindings=ids.map((id,index)=>({id,key:String(index+1),modifiers:['Ctrl','Alt']}));
 const caret=(el,anchor,head=anchor)=>{const text=el.firstChild||el;document.getSelection().setBaseAndExtent(text,anchor,text,head);};
 const selection=el=>{const s=document.getSelection(),offset=(node,pos)=>{const r=document.createRange();r.selectNodeContents(el);r.setEnd(node,pos);return r.toString().length;};return {anchor:offset(s.anchorNode,s.anchorOffset),head:offset(s.focusNode,s.focusOffset)};};
 const input=(el,text,anchor=text.length,head=anchor)=>{el.focus();el.textContent=text;caret(el,anchor,head);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const press=(el,key,extra={})=>{const e=new KeyboardEvent('keydown',{key,code:key.length===1?'Key'+key.toUpperCase():key,bubbles:true,cancelable:true,...extra});el.dispatchEvent(e);return e;};
 let home,native,file,daily,backup,failure;const original=structuredClone(p.settings);const modalUi=eval(fs.readFileSync(globalThis.qaScriptRoot+'/qa-modal.js','utf8'));
 try{
  const qaHome=async()=>{let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}await leaf.loadIfDeferred();app.workspace.setActiveLeaf(leaf,{focus:false});return leaf.view;};
  home=await qaHome();
  const recordsMode=()=>home.contentEl.querySelector('[data-wb-focus="mode-records"]');assert(!!recordsMode(),'顶栏提供记录模式');recordsMode().click();
  await wait(()=>recordsMode()?.getAttribute('aria-pressed')==='true'&&home.contentEl.querySelector('[data-wb-focus="capture-input"]'),'记录模式已生效');
  const el=home.contentEl.querySelector('[data-wb-focus="capture-input"]');
  for(const b of bindings)manager.setHotkeys(b.id,[{modifiers:b.modifiers,key:b.key}]);
  for(const row of matrix){const b=bindings.find(b=>b.id===row.id);input(el,row.text,row.anchor,row.head);const event=press(el,b.key,{ctrlKey:true,altKey:true});
   assert(event.defaultPrevented&&el.textContent===row.expected&&JSON.stringify(selection(el))===JSON.stringify(row.selection[0]),row.id+' '+row.scenario+' 文本与光标');
   press(el,'z',{ctrlKey:true});assert(el.textContent===row.text&&JSON.stringify(selection(el))===JSON.stringify({anchor:row.anchor,head:row.head}),row.id+' '+row.scenario+' 一步撤销');
  }
  manager.setHotkeys(ids[0],[{modifiers:['Ctrl','Shift'],key:'J'}]);input(el,'中文',0,2);press(el,'b',{ctrlKey:true});assert(el.textContent==='中文','自定义替换默认键');press(el,'j',{ctrlKey:true,shiftKey:true});assert(el.textContent==='**中文**','运行中改绑立即生效');
  manager.setHotkeys(ids[0],[]);input(el,'禁用默认',0,4);press(el,'b',{ctrlKey:true});assert(el.textContent==='禁用默认','显式清空键位不会回退默认');
  manager.setHotkeys(ids[0],[{modifiers:['Ctrl'],key:'Z'}]);input(el,'原文');document.execCommand('insertText',false,'新增');press(el,'z',{ctrlKey:true});assert(el.textContent==='原文','格式键与撤销冲突时撤销优先');
  manager.setHotkeys(ids[0],[{modifiers:['Ctrl'],key:'Enter'}]);input(el,'');press(el,'Enter',{ctrlKey:true});assert(el.textContent==='','提交键优先，不插入格式符');
  manager.setHotkeys(ids[0],[{modifiers:[],key:'ArrowRight'}]);input(el,'方向',0,2);press(el,'ArrowRight');assert(el.textContent==='方向','方向键保留补全导航用途');
  manager.setHotkeys(ids[0],[{modifiers:['Ctrl'],key:'B'}]);input(el,'中文',0,2);let leaked=0;const spy=e=>{if(e.key==='b')leaked++;};document.addEventListener('keydown',spy,true);press(el,'b',{ctrlKey:true});document.removeEventListener('keydown',spy,true);assert(leaked===0,'格式键在 window 捕获层截断，不外泄全局命令');
  input(el,'组合输入',0,4);el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));press(el,'b',{ctrlKey:true});assert(el.textContent==='组合输入','合成事件守卫：compositionstart 后不格式化');el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));press(el,'b',{ctrlKey:true,isComposing:true});assert(el.textContent==='组合输入','合成事件守卫：isComposing 不格式化');
  home.records.captureInput.setDisabled(true);press(el,'b',{ctrlKey:true});assert(el.textContent==='组合输入','disabled 不响应格式键');home.records.captureInput.setDisabled(false);
  const nativePath='Notes/Workbench/QA-format-parity-'+Date.now()+'.md';file=await app.vault.create(nativePath,'');native=app.workspace.getLeaf('tab');await native.openFile(file,{active:false});app.workspace.setActiveLeaf(native,{focus:false});await native.view.setState({...native.view.getState(),mode:'source',source:true},{history:false});const editor=native.view.editor;
  editor.setValue('hello 中文');editor.setSelection(editor.offsetToPos(2));editor.focus();press(native.view.contentEl.querySelector('.cm-content'),'b',{ctrlKey:true});const expected={text:editor.getValue(),selection:editor.listSelections().map(s=>({anchor:editor.posToOffset(s.anchor),head:editor.posToOffset(s.head)}))[0]};assert(expected.text==='**hello** 中文','原生 Markdown 编辑器 DOM 键盘事件触发加粗');
  app.workspace.setActiveLeaf(home.leaf,{focus:false});input(el,'hello 中文',2);press(el,'b',{ctrlKey:true});const actual={text:el.textContent,selection:selection(el)};assert(actual.text===expected.text&&JSON.stringify(actual.selection)===JSON.stringify(expected.selection),'原生编辑器与 RecordInput 同一输入序列结果一致');
  await native.view.save();native.detach();native=undefined;await app.vault.delete(file);file=undefined;
  app.commands.executeCommandById('daily-workbench:capture');await wait(()=>document.querySelector('.wb-modal .wb-record-input'),'闪记');const flash=document.querySelector('.wb-modal .wb-record-input');input(flash,'闪记中文',0,4);press(flash,'b',{ctrlKey:true});assert(flash.textContent==='**闪记中文**','闪记无宿主修改继承格式键');input(flash,'');await modalUi.closeModals();
  daily=await p.capture.preview('daily');backup=await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):null;
  const text='QA 格式编辑 '+Date.now();input(el,text);home.contentEl.querySelector('[data-wb-focus="capture-submit"]').click();await wait(()=>[...home.contentEl.querySelectorAll('.wb-record')].some(row=>row.textContent.includes(text)),'记录写回');
  const row=[...home.contentEl.querySelectorAll('.wb-record')].find(row=>row.textContent.includes(text));row.querySelector('.wb-record-menu').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));[...document.querySelectorAll('.menu-item')].find(el=>el.textContent.trim()==='弹窗长文编辑').click();await wait(()=>document.querySelector('.wb-modal .wb-record-input'),'记录编辑');const edit=document.querySelector('.wb-modal .wb-record-input');input(edit,'编辑中文',0,4);press(edit,'b',{ctrlKey:true});assert(edit.textContent==='**编辑中文**','记录编辑模态无宿主修改继承格式键');await modalUi.closeModals();
  const detached=home.records.captureInput;home.leaf.detach();input(detached.inputEl,'已销毁',0,3);press(detached.inputEl,'b',{ctrlKey:true});assert(detached.inputEl.textContent==='已销毁','inactive 组件释放监听后不响应');
  return {passed:results.length,results,manual:['真实 IME 合成中按格式键尚未手工实测；合成 DOM 事件仅验证守卫']};
 }catch(error){failure=error;throw error;}
 finally{
  const errors=[];
  const attempt=async action=>{try{await action();}catch(error){errors.push(error);}};
  for(const [id,keys] of saved)await attempt(()=>keys===undefined?manager.removeHotkeys(id):manager.setHotkeys(id,keys));
  await attempt(()=>modalUi.closeModals());
  if(native){await attempt(()=>native.view.save());await attempt(()=>native.detach());}
  if(file)await attempt(()=>app.vault.delete(file));
  if(daily&&backup!==undefined)await attempt(async()=>{const f=app.vault.getAbstractFileByPath(daily.path);if(backup===null){if(f)await app.vault.delete(f);}else if(f)await app.vault.modify(f,backup);});
  p.settings=original;await attempt(()=>p.save());await attempt(()=>p.savePrefs());
  await attempt(()=>p.data.invalidate());await attempt(()=>p.records.resetIndex());
  if(errors.length)throw Error([failure?.stack??failure,...errors.map(error=>error?.stack??error)].filter(Boolean).join('\n'));
 }
})().catch(error=>({error:error.message,stack:error.stack}))
