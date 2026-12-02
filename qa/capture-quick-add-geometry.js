(async()=>{
 const expected=globalThis.qaExpectedVault||'D:/notes/codex-home-qa';
 if(app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const p=app.plugins.plugins['obsidian-home'];if(!p?.workbench)throw Error('Workbench build not loaded');
 const nativeImage=(()=>{try{return require('electron').nativeImage;}catch{}return require('@electron/remote').require('electron').nativeImage;})();
 const fs=require('fs');fs.mkdirSync(globalThis.qaCaptureRoot,{recursive:true});
 const win=require('@electron/remote').getCurrentWindow();
 const size=win.getSize();const maximized=win.isMaximized();const throttled=win.webContents.getBackgroundThrottling();
 win.webContents.setBackgroundThrottling(false);
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(predicate,name)=>{for(let i=0;i<120;i++){if(await predicate())return;await sleep(50);}throw Error('Timeout: '+name);};
 const darkBefore=document.body.classList.contains('theme-dark');
 const themeBefore=app.customCss.theme||'';
 const rounded=r=>({x:+r.x.toFixed(2),y:+r.y.toFixed(2),w:+r.width.toFixed(2),h:+r.height.toFixed(2)});
 const rect=el=>rounded(el.getBoundingClientRect());
 const textRect=node=>{const range=document.createRange();range.selectNodeContents(node);return rounded(range.getBoundingClientRect());};
 const ctx=document.createElement('canvas').getContext('2d');
 const metricsOf=(text,cs)=>{try{ctx.font=(cs.fontWeight==='400'?'':cs.fontWeight+' ')+cs.fontSize+' '+cs.fontFamily;const m=ctx.measureText(text||'测');return {fontAscent:+m.fontBoundingBoxAscent.toFixed(2),fontDescent:+m.fontBoundingBoxDescent.toFixed(2),inkAscent:+m.actualBoundingBoxAscent.toFixed(2),inkDescent:+m.actualBoundingBoxDescent.toFixed(2)};}catch{return null;}};
 const labelOf=el=>{const lab=el.closest('label');if(!lab)return null;const text=[...lab.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());if(!text)return null;return {text:text.textContent.trim(),rect:textRect(text)};};
 const deepText=el=>{const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode())if(node.textContent.trim())return node;return null;};
 const analyzeInk=(pngBuffer,box,cropRightCss)=>{
  const image=nativeImage.createFromBuffer(pngBuffer);const raw=image.toBitmap();const dim=image.getSize();
  const scale=dim.width/(window.innerWidth||1);if(!scale)return null;
  const stride=dim.width*4;
  const inset=Math.ceil(1.6*scale),cropRight=Math.ceil((cropRightCss||0)*scale);
  const x0=Math.round(box.x*scale)+inset,y0=Math.round(box.y*scale)+inset;
  const x1=Math.round((box.x+box.w)*scale)-inset-cropRight,y1=Math.round((box.y+box.h)*scale)-inset;
  const w=x1-x0,h=y1-y0;if(w<=10||h<=4)return null;
  const lum=[];const hist=new Map();
  for(let row=0;row<h;row++){
   const line=new Float64Array(w);let inkCount=0;
   for(let col=0;col<w;col++){
    const o=((y0+row)*stride)+(x0+col)*4;const b=raw[o],g=raw[o+1],r=raw[o+2];
    const l=0.299*r+0.587*g+0.114*b;line[col]=l;
    const bucket=Math.round(l/8)*8;hist.set(bucket,(hist.get(bucket)||0)+1);
   }
   lum.push(line);
  }
  let bg=0,best=-1;for(const [bucket,count] of hist)if(count>best){best=count;bg=bucket;}
  const rows=[];
  for(let row=0;row<h;row++){let count=0;for(let col=0;col<w;col++)if(Math.abs(lum[row][col]-bg)>=55)count++;if(count>=2)rows.push(row);}
  if(!rows.length)return {empty:true,bg,scale};
  const top=rows[0],bottom=rows[rows.length-1];
  const inkCenterCss=(y0+(top+bottom)/2+0.5)/scale;
  const boxCenterCss=box.y+box.h/2;
  return {inkTop:+((y0+top)/scale).toFixed(2),inkBottom:+((y0+bottom+1)/scale).toFixed(2),inkHeight:+((bottom-top+1)/scale).toFixed(2),inkCenter:+inkCenterCss.toFixed(2),boxCenter:+boxCenterCss.toFixed(2),deltaCenter:+(inkCenterCss-boxCenterCss).toFixed(2),bg,scale};
 };
 const resolveModal=()=>[...document.querySelectorAll('.modal-container .modal-content.wb-modal')].at(-1)
  ||view?.contentEl.querySelector('.wb-detail-editor.wb-modal')
  ||document.querySelector('.wb-task-detail .wb-modal.wb-detail-editor')
  ||null;
 const measureModal=(context,pngProvider)=>{
  const content=resolveModal();
  if(!content)return null;
  const shell=content.parentElement;
  const out={context,modal:{rect:rect(shell),width:getComputedStyle(shell).width,rectContent:rect(content)},controls:[],flags:[]};
  for(const el of content.querySelectorAll('input:not([type=checkbox]):not([type=radio]),textarea,select')){
   const cs=getComputedStyle(el);
   const entry={selector:el.tagName.toLowerCase()+(el.type?':'+el.type:''),aria:el.getAttribute('aria-label'),value:String(el.value||''),box:rect(el),readOnly:el.readOnly,
    styles:{display:cs.display,alignItems:cs.alignItems,lineHeight:cs.lineHeight,fontSize:cs.fontSize,fontWeight:cs.fontWeight,fontFamily:cs.fontFamily.split(',')[0],paddingTop:cs.paddingTop,paddingBottom:cs.paddingBottom,height:cs.height},label:labelOf(el)};
   if(el.tagName!=='TEXTAREA')entry.fontMetrics=metricsOf(String(el.value||''),cs);
   if(el.tagName!=='TEXTAREA'){
    const cropRight=el.tagName==='SELECT'||el.type==='date'?30:0;
    entry.ink=analyzeInk(pngProvider(),entry.box,cropRight);
    if(el.tagName==='SELECT'&&entry.ink&&entry.ink.deltaCenter!==undefined&&Math.abs(entry.ink.deltaCenter)>1)out.flags.push(entry.aria+'('+entry.selector+') 内文本偏差 '+entry.ink.deltaCenter+'px');
   }
   out.controls.push(entry);
  }
  const row=content.querySelector('.wb-field-row');
  if(row){out.linkRow={rect:rect(row)};const pick=row.querySelector('.wb-pick');if(pick){out.linkRow.pickButton=rect(pick);const svg=pick.querySelector('svg');if(svg)out.linkRow.pickIcon=rect(svg);out.linkRow.iconVsButton=+( (rounded(svg.getBoundingClientRect()).y+rounded(svg.getBoundingClientRect()).h/2)-(pick.getBoundingClientRect().y+pick.getBoundingClientRect().h/2) ).toFixed(2);}}
  const destination=content.querySelector('.wb-destination-list');
  if(destination){const labelNode=deepText(destination);if(labelNode){out.destination={label:{text:labelNode.textContent.trim(),rect:textRect(labelNode)}};const pick=destination.querySelector('select');if(pick){out.destination.select={box:rect(pick),value:pick.value};out.destination.labelVsSelectCenter=+((textRect(labelNode).y+textRect(labelNode).h/2)-(pick.getBoundingClientRect().y+pick.getBoundingClientRect().h/2)).toFixed(2);out.destination.selectInk=analyzeInk(pngProvider(),out.destination.select.box,30);if(out.destination.selectInk&&out.destination.selectInk.deltaCenter!==undefined&&Math.abs(out.destination.selectInk.deltaCenter)>1)out.flags.push('写入清单(destination) select 内文本偏差 '+out.destination.selectInk.deltaCenter+'px');}}}
  const actions=content.querySelector('.wb-modal-actions,.wb-detail-actions');
  if(actions){out.actions={rect:rect(actions),buttons:[...actions.querySelectorAll('button')].map(b=>({text:b.textContent.trim(),rect:rect(b)}))};const hint=actions.querySelector('.wb-kbd-hint');if(hint)out.actions.hint={text:hint.textContent,rect:textRect(hint)};}
  return out;
 };
 const closeModals=async()=>{for(let i=0;i<10;i++){const gate=[...document.querySelectorAll('.wb-modal .wb-gate button')].find(b=>b.textContent.trim()==='放弃修改');if(gate){gate.click();await sleep(200);continue;}const panel=view?.contentEl.querySelector('.wb-detail-editor [aria-label="关闭任务详情"],.wb-task-detail [aria-label="关闭任务详情"]');if(panel){panel.click();await sleep(250);continue;}const close=document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button');if(!close.length)break;close[close.length-1].click();await sleep(200);}await sleep(250);};
 const openAdd=async()=>{app.commands.executeCommandById('obsidian-home:add-task');await wait(()=>document.querySelector('.modal-container .modal-content.wb-modal'),'添加任务模态');await sleep(350);};
 const setValue=(el,value)=>{const proto=el.tagName==='TEXTAREA'?window.HTMLTextAreaElement.prototype:window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};
 const fillByLabel=(content,values)=>{for(const [aria,value] of Object.entries(values)){const el=content.querySelector('[aria-label="'+aria+'"]');if(el&&!el.readOnly)setValue(el,value);}};
 const fillValues={'名称':'几何基线名称','链接或笔记（可选）':'[[Notes/Growth]]','子任务（可选）':'第一步\n第二步','截止日期':'2026-11-02','备注':'备注基线正文'};
 let view=null;const taskId='qa-geo-'+Date.now().toString(36);
 const write=async(path,text)=>{const parts=path.split('/');for(let i=1;i<parts.length;i++){const folder=parts.slice(0,i).join('/');if(!app.vault.getAbstractFileByPath(folder))await app.vault.createFolder(folder);}const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);};
 const todayPath=(await p.workbench.preview()).path;
 let originalToday=null;const shots=[];
 const geometry={capturedAt:new Date().toISOString(),cssThemeBefore:themeBefore,states:{},shots,flags:{}};
 try{
  if(maximized)win.unmaximize();win.setSize(1440,900);
  originalToday=await app.vault.adapter.exists(todayPath)?await app.vault.adapter.read(todayPath):null;
  await write(todayPath,'---\ncreated: '+todayPath.split('/').pop().slice(0,-3)+'\ntags: [daily]\n---\n\n## 工作台\n\n### 工作\n- [ ] 几何基线任务 <!-- wb:id='+taskId+' -->\n\n## 记录\n基线几何合成正文。\n');
  p.data.invalidate();p.workbench.resetIndex();
  let leaf=app.workspace.getLeavesOfType('obsidian-home')[0];if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'obsidian-home',active:false});}app.workspace.setActiveLeaf?.(leaf,{focus:false});view=leaf.view;
  view.contentEl.querySelector('[data-wb-focus="preset-write"]')?.click();await sleep(400);
  view.module='tasks';view.taskScope={scope:'list',list:'工作'};await view.render();await sleep(300);
  await wait(()=>view.contentEl.querySelector('.wb-item[data-wb-id="'+taskId+'"]'),'基线任务行');
  const openDetail=async()=>{view.contentEl.querySelector('.wb-item[data-wb-id="'+taskId+'"] .wb-item-title').click();await wait(()=>view?.contentEl.querySelector('.wb-detail-editor.wb-modal')||document.querySelector('.wb-task-detail .wb-modal.wb-detail-editor'),'任务详情模态');await sleep(350);};
  const setModalWidth=async px=>{const content=resolveModal();if(content){content.parentElement.style.width=px+'px';await sleep(300);}};
  const grabShot=async name=>{
   const image=await win.webContents.capturePage();
   const path=globalThis.qaCaptureRoot+'/'+name+'.png';const buffer=image.toPNG();fs.writeFileSync(path,buffer);
   shots.push({name,path,scale:image.getSize().width/(window.innerWidth||1)});
   return ()=>buffer;
  };
  const setTheme=async name=>{if((app.customCss.theme||'')!==name){app.customCss.setTheme(name);await sleep(600);}};
  const setDark=isDark=>{document.body.classList.toggle('theme-dark',isDark);document.body.classList.toggle('theme-light',!isDark);};
  const variants=[{name:'default-light',theme:'',dark:false},{name:'default-dark',theme:'',dark:true},{name:'minimal-light',theme:'Minimal',dark:false},{name:'minimal-dark',theme:'Minimal',dark:true}];
  const allFlags=[];
  for(const variant of variants){
   await setTheme(variant.theme);setDark(variant.dark);await sleep(250);
   const states={};
   await openAdd();
   const content=resolveModal();fillByLabel(content,fillValues);await sleep(200);
   let provider=await grabShot('add-'+variant.name+'-wide');
   states['add-wide']=measureModal('添加任务/标准宽度',provider);
   await setModalWidth(380);
   provider=await grabShot('add-'+variant.name+'-380');
   states['add-380']=measureModal('添加任务/380px 窄模态',provider);
   await setModalWidth('');
   await closeModals();await sleep(250);
   await openDetail();
   const detailContent=resolveModal();fillByLabel(detailContent,fillValues);await sleep(200);
   provider=await grabShot('detail-'+variant.name+'-wide');
   states['detail-wide']=measureModal('任务详情/标准宽度',provider);
   await setModalWidth(380);
   provider=await grabShot('detail-'+variant.name+'-380');
   states['detail-380']=measureModal('任务详情/380px 窄模态',provider);
   await closeModals();await sleep(250);
   for(const key of Object.keys(states))if(states[key])allFlags.push(...states[key].flags.map(f=>variant.name+'/'+key+': '+f));
   geometry.states[variant.name]=states;
  }
  geometry.flags.list=allFlags;geometry.flags.count=allFlags.length;
  geometry.environment={innerWidth:window.innerWidth,innerHeight:window.innerHeight,devicePixelRatio:window.devicePixelRatio,baseTheme:themeBefore};
  fs.writeFileSync(globalThis.qaCaptureRoot+'/geometry.json',JSON.stringify(geometry,null,1));
  if(allFlags.length)throw Error('select 内文本中心线偏差超差（>1px）：'+allFlags.join('；'));
  return {passed:1,results:['几何采集完成：4 主题 × 4 状态；全部 select 内文本中心线偏差 ≤1px'],flags:allFlags,shots:shots.map(s=>s.path),output:globalThis.qaCaptureRoot+'/geometry.json'};
 }catch(error){return {error:String(error?.message||error),stack:error?.stack,shots:shots.map(s=>s.path)};}
 finally{
  await closeModals();
  try{
   const exists=await app.vault.adapter.exists(todayPath);
   if(originalToday!==null)await write(todayPath,originalToday);
   else if(exists){const current=await app.vault.adapter.read(todayPath);if(current.includes('基线几何合成正文'))await app.vault.delete(app.vault.getAbstractFileByPath(todayPath));}
  }catch{}
  try{if((app.customCss.theme||'')!==themeBefore)app.customCss.setTheme(themeBefore);}catch{}
  document.body.classList.toggle('theme-dark',darkBefore);document.body.classList.toggle('theme-light',!darkBefore);
  try{if(view)await view.render();}catch{}
  win.webContents.setBackgroundThrottling(throttled);
  win.setSize(size[0],size[1]);if(maximized&&!win.isMinimized())win.maximize();
 }
})().catch(error=>({error:error.message,stack:error.stack}));
