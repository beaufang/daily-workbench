(() => {
 const labels={records:'记录',tasks:'任务',requirements:'需求',course:'课程'};
 const wait=async(test,label)=>{for(let i=0;i<160;i++){const result=test();if(result)return result;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('Timeout: '+label);};
 const locate=(scope,paneId)=>{const root=scope.closest('.home-workbench')||scope;const id=paneId||scope.matches('.wb-pane')&&scope.dataset.wbPane||root.querySelector('.wb-pane')?.dataset.wbPane;if(!id)throw Error('Missing pane identity');return {root,id,pane:()=>Array.from(root.querySelectorAll('.wb-pane')).find(pane=>pane.dataset.wbPane===id)};};
 const menu=doc=>Array.from(doc.querySelectorAll('.menu')).filter(el=>el.getClientRects().length).at(-1);
 const title=el=>(el.querySelector('.menu-item-title')?.textContent||el.textContent||'').trim();
 const choose=async(button,matches)=>{
  if(!button)throw Error('Missing shell menu trigger');
  const doc=button.ownerDocument;
  const win=doc.defaultView;
  activeDocument=doc;activeWindow=win;
  const currentScope=()=>app.keymap.getWindowStack(win).scope;
  const previousScope=currentScope();
  button.click();
  const menuScope=await wait(()=>{
   const scope=currentScope();
   const keys=scope.keys.map(binding=>binding.key);
   return menu(doc)&&scope!==previousScope&&keys.includes('Escape')&&keys.includes('ArrowDown')&&scope;
  },'shell menu keyboard scope ready');
  const item=await wait(()=>Array.from(menu(doc)?.querySelectorAll('.menu-item')||[]).find(item=>matches(title(item))&&!item.classList.contains('is-disabled')),'shell menu option');
  item.click();
  await wait(()=>!menu(doc)&&currentScope()!==menuScope,'shell menu and keyboard scope closed');
 };
 const module=async(scope,target,paneId)=>{
  const state=locate(scope,paneId);const label=labels[target]||target;const mod=Object.keys(labels).find(key=>labels[key]===label);if(!mod)throw Error('Unknown module '+target);
  await choose(state.pane()?.querySelector('[data-wb-pane-mod]'),text=>text===label||text===label+' · 交换');
  return wait(()=>{const pane=state.pane();return pane?.dataset.wbMod===mod&&pane.ownerDocument.activeElement?.dataset.wbFocus==='pane-mod-'+state.id+'-'+mod&&pane;},'pane module '+mod);
 };
 const action=async(scope,value,paneId)=>{
  const state=locate(scope,paneId);const label={row:'向右分屏',col:'向下分屏',close:'关闭这一屏'}[value]||value;const count=state.root.querySelectorAll('.wb-pane').length;
  await choose(state.pane()?.querySelector('[data-wb-pane-tools]'),text=>text===label);
  return wait(()=>{const panes=Array.from(state.root.querySelectorAll('.wb-pane'));const expected=label==='关闭这一屏'?count-1:count+1;const active=state.root.ownerDocument.activeElement;return panes.length===expected&&(label!=='关闭这一屏'||!state.pane())&&active?.dataset.wbFocus?.startsWith('pane-mod-')&&panes;},'pane action '+label);
 };
 const click=(selector,root=document)=>{
  let target=root.querySelector(selector);if(!target)throw Error('Missing control '+selector);
  const parents=[];for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS'&&!parent.open)parents.unshift(parent);
  for(const parent of parents)parent.querySelector(':scope > summary')?.click();target=root.querySelector(selector);if(!target?.getClientRects().length)throw Error('Invisible control '+selector);target.click();return target;
 };
 const escape=async(doc=document)=>{
  if(!menu(doc))throw Error('No native menu to dismiss');activeDocument=doc;activeWindow=doc.defaultView;
  await wait(()=>app.keymap.getWindowStack(doc.defaultView).scope.keys.some(item=>item.key==='Escape'),'menu keyboard scope ready');
  const target=doc.activeElement||doc.body;const options={key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true,view:doc.defaultView};
  target.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown',options));target.dispatchEvent(new doc.defaultView.KeyboardEvent('keyup',options));
  await wait(()=>!menu(doc),'native menu dismissed by Escape');
 };
 window.qaShell={module,action,click,escape};return window.qaShell;
})()
