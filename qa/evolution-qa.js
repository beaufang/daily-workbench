(() => {
 const appDoc=document;
 const expected=globalThis.qaExpectedVault;
 if(!expected||app.vault.adapter.basePath.replaceAll('\\','/')!==expected)throw Error('Refusing non-QA vault');
 const plugin=app.plugins.plugins['daily-workbench'];
 const results=[];
 const backups=new Map();
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const wait=async(check,label)=>{
  for(let attempt=0;attempt<160;attempt++){
   const value=await check();
   if(value)return value;
   await pause(50);
  }
  throw Error('Timeout: '+label);
 };
 const assert=(ok,label)=>{if(!ok)throw Error(label);results.push(label);};
 const read=async path=>await app.vault.adapter.exists(path)?app.vault.adapter.read(path):null;
 const scoped=path=>{
  if(!/^Daily\/Workbench\/\d{4}-\d{2}-\d{2}\.md$/.test(path))throw Error('Fixture path out of scope');
 };
 const write=async(path,text)=>{
  scoped(path);
  if(!backups.has(path))backups.set(path,await read(path));
  const file=app.vault.getAbstractFileByPath(path);
  if(file)await app.vault.modify(file,text);else await app.vault.create(path,text);
  plugin.data.invalidate(path);plugin.records.markDirty(path);plugin.workbench.markDirty(path);
 };
 const cleanup=async()=>{
  for(const [path,before] of backups){
   const file=app.vault.getAbstractFileByPath(path);
   if(before===null){if(file)await app.vault.delete(file);}
   else if(file)await app.vault.modify(file,before);else await app.vault.create(path,before);
  }
 };
 const home=async()=>{
  let leaf=app.workspace.getLeavesOfType('daily-workbench')[0];
  if(!leaf){leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'daily-workbench',active:false});}
  await leaf.loadIfDeferred();
  app.workspace.setActiveLeaf(leaf,{focus:false});
  await leaf.view.render();
  return leaf.view;
 };
 const btn=(parent,label)=>Array.from(parent?.querySelectorAll('button')??[]).find(x=>x.textContent.trim()===label&&!x.disabled);
 const clickable=control=>control?.isConnected&&!control.disabled&&control.getClientRects().length;
 const click=async(find,label)=>{
  return wait(()=>{
   const control=find();
   if(!clickable(control))return;
   control.click();
   return control;
  },label);
 };
 const activeMenu=()=>Array.from(appDoc.querySelectorAll('.menu')).filter(menu=>menu.getClientRects().length).at(-1);
 const menuTitles=()=>Array.from(activeMenu()?.querySelectorAll('.menu-item-title')??[]);
 const menu=async label=>{
  const find=()=>menuTitles().map(title=>({value:title.textContent.trim(),item:title.closest('.menu-item')}))
   .find(({value,item})=>clickable(item)&&!item.classList.contains('is-disabled')&&(typeof label==='string'?value===label:label.test(value)))?.item;
  await wait(find,String(label));
  for(let i=0;i<10&&!(app.keymap?.getActiveScope?.()?.keys?.some(k=>k.key==='ArrowDown')&&app.keymap?.getActiveScope?.()?.keys?.some(k=>k.key==='Enter'));i++)await pause(20);
  return click(find,String(label));
 };
 const submenu=async(parentLabel,childLabel)=>{
  const match=(value,target)=>typeof target==='string'?value===target||value===target+'…':target.test(value);
  const parent=await wait(()=>menuTitles().map(title=>({value:title.textContent.trim(),item:title.closest('.menu-item')}))
   .find(({value,item})=>clickable(item)&&!item.classList.contains('is-disabled')&&match(value,parentLabel))?.item,String(parentLabel));
  parent.click();
  await wait(()=>menuTitles().some(el=>match(el.textContent.trim(),childLabel)),String(childLabel));
  return menu(childLabel);
 };
 const closeModal=(root,label)=>click(()=>root.closest('.modal')?.querySelector('.modal-close-button,.modal-header-button'),label);
 const type=(field,text)=>{
  field.focus();
  if(field.isContentEditable)field.textContent=text;else field.value=text;
  field.dispatchEvent(new Event('input',{bubbles:true}));
 };
 const key=(field,key,more={})=>field.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...more}));
 const dailyPath=date=>'Daily/Workbench/'+date+'.md';
 const dateFrom=path=>path.split('/').at(-1).slice(0,-3);
 const dateShift=(date,n)=>moment(date,'YYYY-MM-DD',true).add(n,'day').format('YYYY-MM-DD');
 const definitions=(view)=>{
  const root=view.contentEl;
  const q=selector=>root.querySelector(selector);
  const control=key=>q('[data-wb-focus="'+key+'"]');
  const record=text=>Array.from(root.querySelectorAll('.wb-record')).find(row=>row.querySelector('.wb-record-text')?.textContent.includes(text));
  return {root,q,control,record,row:id=>q('.wb-item[data-wb-id="'+id+'"]')};
 };
 return {plugin,results,assert,wait,read,write,cleanup,home,click,btn,menu,submenu,menuTitles,closeModal,type,key,dailyPath,dateFrom,dateShift,definitions};
})()
