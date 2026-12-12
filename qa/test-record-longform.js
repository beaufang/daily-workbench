(async()=>{
 const p=app.plugins.plugins['daily-workbench'],results=[],settings=structuredClone(p.settings),layout=structuredClone(app.workspace.getLayout());
 const assert=(ok,name)=>{if(!ok)throw Error(name);results.push(name);};
 const wait=async(test,name)=>{for(let n=0;n<120;n++){if(await test())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timeout: '+name);};
 const press=(el,key,extra={})=>{const event=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});el.dispatchEvent(event);return event;};
 const caret=(el,anchor,head=anchor)=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];let item;while(item=walker.nextNode())nodes.push(item);const locate=offset=>{for(const node of nodes){if(offset<=node.length)return [node,offset];offset-=node.length;}return [el,0];};document.getSelection().setBaseAndExtent(...locate(anchor),...locate(head));};
 const input=(el,text,anchor=text.length,head=anchor)=>{el.focus();el.textContent=text;caret(el,anchor,head);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const root=()=>document.querySelector('.wb-longform'),field=()=>root()?.querySelector('.wb-record-input'),toggle=()=>home.view.contentEl.querySelector('[data-wb-focus="capture-expand"]');
 const close=()=>{const button=root()?.querySelector('[data-wb-focus="capture-expand"]');button?.focus();button?.click();};
 let home,daily,backup,clone,failure;const files=new Set(),submit=p.capture.submit,saveAttachment=p.capture.saveAttachment;
 p.capture.saveAttachment=async function(...args){const path=await saveAttachment.apply(this,args);files.add(path);return path;};
 try{
  await p.save();daily=await p.capture.preview('daily');backup=await app.vault.adapter.exists(daily.path)?await app.vault.adapter.read(daily.path):null;
  if(backup===null)await app.vault.create(daily.path,'## 记录\n');
  home=app.workspace.getLeavesOfType('daily-workbench')[0];await home.loadIfDeferred();app.workspace.setActiveLeaf(home,{focus:false});
  const recordsMode=()=>home.view.contentEl.querySelector('[data-wb-focus="mode-records"]');assert(!!recordsMode(),'顶栏提供记录模式');recordsMode().click();
  await wait(()=>recordsMode()?.getAttribute('aria-pressed')==='true'&&home.view.contentEl.querySelector('[data-wb-focus="capture-input"]'),'记录模式已生效');
  const compact=home.view.contentEl.querySelector('[data-wb-focus="capture-input"]');input(compact,'第一段\n第二段',3);assert(!!toggle(),'记录框提供展开入口');const pointer=new MouseEvent('mousedown',{bubbles:true,cancelable:true});toggle().dispatchEvent(pointer);assert(pointer.defaultPrevented,'鼠标点击展开按钮不夺取正文焦点');toggle().focus();toggle().click();await wait(()=>field()&&document.activeElement===field(),'展开并聚焦');
  assert(field()===compact,'展开复用原输入节点');assert(field().textContent==='第一段\n第二段','展开保留全部正文');assert(document.getSelection().anchorOffset===3,'展开保留光标位置');assert(field().clientHeight>250,'展开提供足够长文空间');
  input(field(),'- 事项');press(field(),'Enter');assert(field().textContent==='- 事项\n- ','Enter 自动续写列表');press(field(),'Enter');assert(field().textContent==='- 事项\n','空列表 Enter 退出列表');
  input(field(),'9. 编号');press(field(),'Enter');assert(field().textContent==='9. 编号\n10. ','编号列表正确递增');
  input(field(),'- [x] 已办');press(field(),'Enter');assert(field().textContent==='- [x] 已办\n- [ ] ','待办续行恢复未完成状态');
  input(field(),'- 事项');press(field(),'Tab');assert(field().textContent==='  - 事项','Tab 缩进列表');press(field(),'Tab',{shiftKey:true});assert(field().textContent==='- 事项','Shift Tab 还原缩进');
  press(field(),'Enter',{shiftKey:true});assert(field().textContent==='- 事项\n','Shift Enter 仅换行');
  input(field(),'```\n- 代码');press(field(),'Enter');assert(field().textContent==='```\n- 代码\n','围栏代码里的列表不自动续写');
  input(field(),'中文',0,2);const fmt=[...document.querySelectorAll('.wb-longform-modal .wb-longform-tools button')];fmt[0].dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));fmt[0].click();assert(field().textContent==='**中文**','格式工具栏操作选区');press(field(),'z',{ctrlKey:true});assert(field().textContent==='中文','格式工具栏支持一步撤销');assert(fmt.length===11&&fmt.every(item=>item.querySelector('.wb-icon svg')),'格式工具栏十一个图标按钮齐全渲染');assert(fmt.map(item=>item.getAttribute('aria-label')).join(',')==='加粗,斜体,高亮,行内代码,链接,小节标题（四级）,引用,代码块,无序列表,编号列表,任务项','格式工具栏动作名称进 aria-label');
  input(field(),'组合草稿');field().dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));press(field(),'Enter',{isComposing:true});assert(field().textContent==='组合草稿','中文组合期间 Enter 不改正文');field().dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
  input(field(),'刷新草稿',2);await home.view.render();await wait(()=>document.activeElement===field(),'刷新后聚焦');assert(field()===compact&&field().textContent==='刷新草稿','刷新保持节点和草稿');assert(document.getSelection().anchorOffset===2,'刷新保留光标位置');
  close();await wait(()=>!root()&&document.activeElement===compact,'收起');assert(document.getSelection().anchorOffset===2,'聚焦收起按钮后仍保留正文光标');assert(home.view.contentEl.querySelector('[data-wb-focus="capture-input"]')===compact,'收起返回原输入节点');assert(compact.textContent==='刷新草稿','收起保留草稿');assert(toggle().getAttribute('aria-label')==='展开编辑'&&toggle().getAttribute('aria-expanded')==='false','收起后入口状态正确');
  toggle().click();await wait(field,'重新展开');input(field(),'Esc 保留草稿');press(field(),'Escape');await wait(()=>!root(),'Esc 收起');assert(compact.textContent==='Esc 保留草稿','Esc 收起不丢草稿');
  toggle().click();await wait(field,'附件展开');input(field(),'附件草稿');
  const imageBytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
  const transfer=new DataTransfer();
  transfer.items.add(new File([imageBytes],'长文.png',{type:'image/png'}));
  field().dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  await wait(()=>root().querySelector('.wb-attachment-chip'),'附件');
  const state=structuredClone(home.view.getState());
  const [attachmentPath]=state.capture.attachments;
  assert(state.capture.attachments.length===1&&files.has(attachmentPath)&&state.capture.text.includes('![['+attachmentPath+']]'),'展开草稿包含附件引用与预览状态');
  const attachment=app.vault.getFileByPath(attachmentPath);
  assert(attachment?.path===attachmentPath&&attachment.extension==='png'&&attachment.stat.size===imageBytes.byteLength,'附件元数据对应已保存的图片文件');
  close();await wait(()=>!root(),'附件收起');assert(home.view.contentEl.querySelector('.wb-attachment-chip'),'收起保留附件条');
  app.workspace.requestSaveLayout();await app.workspace.requestSaveLayout.run();const disk=JSON.parse(await app.vault.adapter.read(app.vault.configDir+'/workspace.json'));assert(JSON.stringify(disk).includes('附件草稿'),'草稿实际写入原生工作区状态');
  clone=app.workspace.createLeafBySplit(home,'vertical');await clone.setViewState({type:'daily-workbench',state,active:false});await clone.loadIfDeferred();await clone.view.render();const restored=clone.view.contentEl.querySelector('[data-wb-focus="capture-input"]');assert(restored.textContent===state.capture.text,'新工作台从工作区状态恢复全文');assert(clone.view.contentEl.querySelector('.wb-attachment-chip'),'恢复后附件条完整');input(restored,'另一实例草稿');assert(compact.textContent===state.capture.text,'两个工作台草稿独立');clone.detach();clone=undefined;
  toggle().click();await wait(field,'失败展开');input(field(),'QA长文失败草稿');p.capture.submit=async()=>{throw Error('QA failed write');};press(field(),'Enter',{ctrlKey:true});await wait(()=>root().querySelector('.wb-capture-status.is-error'),'失败提示');assert(field().textContent==='QA长文失败草稿','提交失败保留全文');assert(!field().getAttribute('aria-disabled')||field().getAttribute('aria-disabled')==='false','提交失败恢复编辑');p.capture.submit=submit;
  input(field(),'QA长文成功记录\n\n第二段\n- 条目一\n- 条目二');press(field(),'Enter',{ctrlKey:true});await wait(()=>field()?.textContent==='','成功提交');
  const text=await app.vault.adapter.read(daily.path);assert(text.includes('QA长文成功记录')&&text.includes('\n第二段\n')&&text.includes('- 条目二'),'多段正文与列表写回当日日记（标题化格式正文不再缩进续行）');assert((text.match(/QA长文成功记录/g)||[]).length===1,'长文提交只生成一条记录');assert(!text.includes('QA长文失败草稿'),'失败尝试不写入日记');assert(root()&&home.view.getState().capture.text==='','成功后留在大编辑区并清空草稿状态');assert(!root().querySelector('.wb-attachment-chip'),'成功后清空附件条');close();await wait(()=>!root(),'结束收起');
  const savedState={capture:{text:'QA关闭恢复草稿',attachments:[]}};await home.view.setState(savedState,{history:false});const recovery=structuredClone(home.view.getState());const reopened=app.workspace.getLeaf('tab');home.detach();home=reopened;await home.setViewState({type:'daily-workbench',state:recovery,active:false});await home.loadIfDeferred();await home.view.render();assert(home.view.contentEl.querySelector('[data-wb-focus="capture-input"]').textContent===savedState.capture.text,'关闭并重建工作台可恢复草稿');
  return {passed:results.length,results,manual:['未重启整个 Obsidian；已验证 workspace.json 落盘与关闭后重建视图','真实中文 IME 手感未手工验证；组合事件守卫已验证']};
 }catch(error){failure=error;throw error;}
 finally{
  const errors=[];
  const attempt=async action=>{try{await action();}catch(error){errors.push(error);}};
  p.capture.submit=submit;p.capture.saveAttachment=saveAttachment;
  await attempt(()=>root()?.querySelector('[data-wb-focus="capture-expand"]')?.click());
  await attempt(()=>clone?.detach());
  p.settings=settings;await attempt(()=>p.save());await attempt(()=>p.savePrefs());
  if(daily&&backup!==undefined)await attempt(async()=>{const file=app.vault.getAbstractFileByPath(daily.path);if(backup===null){if(file)await app.vault.delete(file);}else if(file)await app.vault.modify(file,backup);p.data.invalidate(daily.path);p.records.markDirty(daily.path);});
  for(const path of files)await attempt(async()=>{
   const file=app.vault.getFileByPath(path);
   if(file)await app.vault.delete(file);
   else if(await app.vault.adapter.exists(path))await app.vault.adapter.remove(path);
   if(await app.vault.adapter.exists(path))throw Error('长文旅程的合成附件未清理：'+path);
  });
  await attempt(()=>app.workspace.changeLayout(layout));
  if(errors.length)throw Error([failure?.stack??failure,...errors.map(error=>error?.stack??error)].filter(Boolean).join('\n'));
 }
})().catch(error=>({error:error.message,stack:error.stack}))
