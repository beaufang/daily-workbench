(async()=>{
 const qa=eval(require('fs').readFileSync(globalThis.qaScriptRoot+'/evolution-qa.js','utf8'));
 const {plugin,results,assert,read,home,definitions,click,type,key,wait,dailyPath}=qa;
 const win=require('@electron/remote').getCurrentWindow();
 const original=structuredClone(plugin.settings.navigation);
 const today=dailyPath(moment(plugin.capture.environment.now()).format('YYYY-MM-DD'));
 const before=await read(today);
 const path=app.vault.configDir+'/plugins/daily-workbench/view-state.json';
 const view=await home();
 const {root,q,control}=definitions(view);
 const holder=root.parentElement;
 const style=root.getAttribute('style');
 const dark=document.body.classList.contains('theme-dark');
 const theme=d=>{document.body.classList.toggle('theme-dark',d);document.body.classList.toggle('theme-light',!d);};
 const shot=async name=>{
  win.webContents.invalidate();await new Promise(resolve=>setTimeout(resolve,340));await win.webContents.capturePage();
  win.webContents.invalidate();await new Promise(resolve=>setTimeout(resolve,300));
  const rect=root.getBoundingClientRect();
  const visible=q('.wb-nav-menu')||q('.wb-narrow-switch');
  assert(rect.bottom<=innerHeight+1&&visible.getBoundingClientRect().bottom<=innerHeight+1,name+' 完整位于窗口内');
  const image=await win.webContents.capturePage({x:Math.floor(rect.x),y:Math.floor(rect.y),width:Math.ceil(rect.width),height:Math.ceil(rect.height)});
  assert(!image.isEmpty()&&visible.scrollWidth<=visible.clientWidth+1,name+' 可见且无横向溢出');
  require('fs').writeFileSync(globalThis.qaCaptureRoot+'/'+name+'.png',image.toPNG());
 };
 const press=selector=>click(()=>q(selector),selector);
 const act=name=>click(()=>control(name),name);
 const search=()=>q('.wb-nav-search');
 const pin=id=>press('.wb-nav-grid [data-nav="'+id+'"]');
 const saved=async()=>JSON.parse(await read(path)).navigation;
 try{
  plugin.settings.navigation={pins:['goals'],recent:[]};
  await view.render();
  await act('smart-due');
  await wait(()=>control('smart-due')?.getAttribute('aria-selected')==='true','排期');
  const input=q('.wb-capture .wb-record-input');
  type(input,'切换功能时保留这段文字');
  await act('navigation');
  assert(search()&&document.activeElement===search(),'桌面导航可直接输入');
  assert(root.querySelectorAll('.wb-nav-grid button').length===16,'分组入口完整');
  type(search(),'周报');
  assert(q('.wb-nav-hits [data-nav="weekly"]'),'按同义词搜索周报');
  key(search(),'Enter',{isComposing:true});
  assert(search(),'输入法确认不启动功能');
  key(search(),'Escape');assert(search()?.value==='','先清除搜索词');
  key(search(),'Escape');assert(!search(),'再次退出');
  key(control('navigation'),'k',{ctrlKey:true,code:'KeyK'});
  await wait(search,'快捷键打开导航');
  type(search(),'看板');key(search(),'Enter');
  await wait(()=>q('.wb-kanban-wrap')&&q('.wb-nav-back'),'回车启动看板');
  await press('.wb-nav-back');
  await wait(()=>!q('.wb-kanban-wrap')&&control('smart-due')?.getAttribute('aria-selected')==='true','看板返回排期');
  assert(q('.wb-capture .wb-record-input').textContent.includes('保留这段文字'),'跨功能返回后保留记录草稿');
  await act('navigation');await press('.wb-nav-edit');
  assert(q('.wb-nav-grid [data-nav="daily"]')?.disabled&&q('.wb-nav-grid [data-nav="daily"] .wb-nav-locked'),'桌面端今日收口已常驻顶栏不可重复固定');
  await pin('weekly');await pin('studio');
  assert(root.querySelectorAll('.wb-nav-grid [aria-pressed="true"]').length===2,'最多固定两项');
  await press('.wb-nav-done');
  await wait(()=>control('nav-weekly'),'周复盘已固定');
  await wait(async()=>(await saved())?.pins.join(',')==='goals,weekly','设备偏好保存');
  assert((await saved()).recent[0]==='board','最近使用只记录功能标识');
  await act('navigation');
  await press('.wb-nav-edit');await pin('goals');key(q('.wb-nav-menu'),'Escape');
  assert(plugin.settings.navigation.pins.length===2,'取消编辑不改变结果');
  theme(false);await shot('navigation-desktop');
  await press('.wb-nav-close');
  root.style.maxWidth='790px';
  const selected=tab=>control('narrow-'+tab)?.getAttribute('aria-pressed')==='true'&&q('.wb-studio')?.dataset.wbMode===tab&&q('.wb-col-'+tab);
  await act('narrow-tasks');await wait(()=>selected('tasks'),'窄屏任务与选中项一致');
  for(const isDark of [true,false]){
   theme(isDark);
   const on=getComputedStyle(control('narrow-tasks')),off=getComputedStyle(control('narrow-records'));
   assert(on.boxShadow.includes('inset')&&!off.boxShadow.includes('inset')&&on.backgroundColor!==off.backgroundColor,(isDark?'深色':'浅色')+'窄屏只有当前页签显示指示线');
  }
  const snapshot=plugin.records.snapshot;
  let release,reading=false,mismatch=false;
  const held=new Promise(resolve=>{release=resolve;});
  const observer=new MutationObserver(()=>{
   if(!selected('tasks')&&!selected('records'))mismatch=true;
  });
  observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-pressed','data-wb-mode']});
  try{
   plugin.records.snapshot=async function(...args){reading=true;await held;return snapshot.apply(this,args);};
   await act('narrow-records');await wait(()=>reading,'记录读取中');
   await act('narrow-tasks');
   release();await view.render();
   assert(!mismatch&&selected('tasks'),'读取记录期间切回任务，页签和内容始终同步');
  }finally{
   observer.disconnect();release();plugin.records.snapshot=snapshot;
  }
  await act('narrow-records');await wait(()=>selected('records'),'窄屏返回记录');
  holder.classList.add('is-phone','is-mobile');
  root.style.width='380px';root.style.height='670px';root.style.maxHeight='85%';root.style.maxWidth='100%';root.style.flex='none';
  await wait(()=>control('narrow-records')&&q('.wb-narrow-switch .wb-nav-trigger'),'手机顶栏');
  await act('narrow-records');await wait(()=>q('.wb-capture .wb-record-input'),'手机记录');
  assert(q('.wb-top .wb-narrow-switch')&&control('nav-goals')&&!control('nav-weekly')&&control('record-privacy'),'顶栏保留首个常用项和隐私开关');
  assert(q('.wb-record .wb-rec-act-btn')&&q('.wb-record').querySelectorAll('.wb-rec-act-btn').length===2,'切为手机布局时同步精简记录操作');
  {
   const imeVars=['--safe-area-inset-bottom','--keyboard-height','--view-bottom-spacing','--mobile-toolbar-height'];
   const prevVars=imeVars.map(k=>[k,holder.style.getPropertyValue(k),holder.style.getPropertyPriority(k)]);
   const prevFloating=holder.classList.contains('is-floating-nav');
   const prevNative=holder.classList.contains('has-native-chrome');
   const prevHeight=root.style.height;
   try{
    q('.wb-capture .wb-record-input').focus();
    await wait(()=>q('.wb-capture').classList.contains('is-focused'),'手机记录输入聚焦');
    holder.classList.add('is-floating-nav');
    holder.style.setProperty('--safe-area-inset-bottom','24px');
    holder.style.setProperty('--keyboard-height','0px');
    holder.style.setProperty('--view-bottom-spacing','72px');
    assert(parseFloat(getComputedStyle(q('.wb-page')).paddingBottom)>=71,'手机未弹出键盘时保留悬浮导航底部空间');
    root.style.height='410px';
    holder.style.setProperty('--safe-area-inset-bottom','280px');
    holder.style.setProperty('--keyboard-height','280px');
    holder.style.setProperty('--view-bottom-spacing','48px');
    assert(parseFloat(getComputedStyle(q('.wb-page')).paddingBottom)<=1,'手机悬浮导航弹出键盘时不重复扣减安全区');
    assert(q('.wb-capture').getBoundingClientRect().bottom<=q('.wb-studio').getBoundingClientRect().bottom+1,'手机悬浮导航弹出键盘时记录框完整可见');
    assert(control('capture-submit').getBoundingClientRect().bottom<=q('.wb-studio').getBoundingClientRect().bottom+1,'手机悬浮导航弹出键盘时提交按钮完整可见');
    holder.classList.remove('is-floating-nav');
    holder.classList.add('has-native-chrome');
    holder.style.setProperty('--mobile-toolbar-height','48px');
    holder.style.setProperty('--view-bottom-spacing','48px');
    holder.style.setProperty('--safe-area-inset-bottom','280px');
    holder.style.setProperty('--keyboard-height','280px');
    assert(parseFloat(getComputedStyle(q('.wb-page')).paddingBottom)<=1,'手机原生导航栏弹出键盘时不重复扣减安全区');
    assert(control('capture-submit').getBoundingClientRect().bottom<=q('.wb-studio').getBoundingClientRect().bottom+1,'手机原生导航栏弹出键盘时提交按钮完整可见');
   }finally{
    if(document.activeElement===q('.wb-capture .wb-record-input'))document.activeElement.blur();
    root.style.height=prevHeight;
    holder.classList.toggle('is-floating-nav',prevFloating);
    holder.classList.toggle('has-native-chrome',prevNative);
    for(const [k,v,p] of prevVars){if(v)holder.style.setProperty(k,v,p);else holder.style.removeProperty(k);}
   }
  }
  await act('navigation');theme(true);
  assert(document.activeElement!==search()&&q('.wb-page').inert,'手机展开不聚焦输入框且阻隔背景');
  assert(q('.wb-nav-grid button').getBoundingClientRect().height>=44,'手机触摸目标高度至少 44 像素');
  await shot('navigation-phone');
  await press('.wb-nav-edit');await pin('weekly');await pin('studio');
  await shot('navigation-phone-edit');
  await press('.wb-nav-done');
  await wait(()=>control('nav-goals')&&plugin.settings.navigation.pins.join(',')==='goals,studio','顶栏常用项更新');
  await shot('navigation-phone-bar');
  assert(q('.wb-narrow-switch').getBoundingClientRect().bottom<=q('.wb-studio').getBoundingClientRect().top+1,'手机顶栏位于窗口内');
  await act('nav-goals');await wait(()=>q('.wb-nav-back')&&control('long-term-goals')?.getAttribute('aria-selected')==='true','顶栏打开目标');
  assert(control('nav-goals')?.getAttribute('aria-pressed')==='true'&&control('narrow-tasks')?.getAttribute('aria-pressed')==='false','手机顶栏目标高亮且任务取消高亮');
  await act('narrow-tasks');
  await wait(()=>control('narrow-tasks')?.getAttribute('aria-pressed')==='true'&&control('nav-goals')?.getAttribute('aria-pressed')==='false'&&control('long-term-goals')?.getAttribute('aria-selected')!=='true'&&!q('.wb-nav-back'),'手机顶栏从目标切回任务');
  await act('nav-goals');await wait(()=>control('nav-goals')?.getAttribute('aria-pressed')==='true'&&control('long-term-goals')?.getAttribute('aria-selected')==='true'&&q('.wb-nav-back'),'手机顶栏从任务切到目标');
  await press('.wb-nav-back');
  await wait(()=>control('narrow-tasks')?.getAttribute('aria-pressed')==='true'&&control('nav-goals')?.getAttribute('aria-pressed')==='false'&&control('long-term-goals')?.getAttribute('aria-selected')!=='true','顶栏返回任务');
  await act('narrow-records');await wait(()=>q('.wb-capture .wb-record-input')?.textContent.includes('保留这段文字'),'返回手机记录并保留草稿');
  assert(!q('.wb-page').inert,'顶栏返回恢复操作');
  await act('navigation');
  type(search(),'打卡');
  assert(q('.wb-nav-hits [data-nav="checkin"]'),'手机搜索快速打卡');
  const hit=q('.wb-nav-hits [data-nav="checkin"]');
  const y=hit.getBoundingClientRect().top;
  hit.focus();
  assert(Math.abs(y-hit.getBoundingClientRect().top)<1,'搜索框失焦后结果位置稳定');
  await press('.wb-nav-close');
  assert((await read(today))===before,'导航不改写日记');
 }catch(error){return {error:error.message,stack:error.stack,results};}
 finally{
  q('.wb-nav-close')?.click();
  holder.classList.remove('is-phone','is-mobile');
  if(style===null)root.removeAttribute('style');else root.setAttribute('style',style);
  theme(dark);
  plugin.settings.navigation=original;
  await plugin.savePrefs();await view.render();
 }
 return {passed:results.length,results};
})().catch(error=>({error:error.message,stack:error.stack}));
