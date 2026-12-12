(() => {
 if(window.qaHomeAccess){window.qaHomeAccess.hookRenders();return window.qaHomeAccess.summary();}
 const counters={calls:0,sourceReads:0,blocked:0,broadEnumeration:0,renders:0};
 const restores=[];
 const forbidden=p=>/^(?:Private)(?:\/|$)/i.test(p)||/\.mdenc$/i.test(p)||p==='Notes/qa-excluded.md';
 const wrap=(owner,name,{broad=false,read=false}={})=>{
  if(typeof owner?.[name]!=='function')return;
  const previous=owner[name];
  owner[name]=function qaWrapped(...args){
   const direct=(new Error()).stack?.split('\n')[2]||'';
   const isHome=/plugin:daily-workbench|\/daily-workbench\/main\.js/.test(direct);
   if(isHome){
    counters.calls++;
    const first=args[0];const path=typeof first==='string'?first:first?.path;
    const normalized=typeof path==='string'?path.replaceAll('\\','/'):'';
    if(broad){counters.broadEnumeration++;counters.blocked++;throw new Error('QA prohibited source operation');}
    if(forbidden(normalized)){counters.blocked++;throw new Error('QA prohibited source operation');}
    if(read&&!normalized.startsWith('.obsidian/'))counters.sourceReads++;
   }
   return previous.apply(this,args);
  };
  restores.push(()=>owner[name]=previous);
 };
 for(const name of ['getFiles','getMarkdownFiles'])wrap(app.vault,name,{broad:true});
 for(const name of ['getRoot'])wrap(app.vault,name);
 for(const name of ['getAbstractFileByPath','getFileByPath','getFolderByPath','process','modify','create','createFolder'])wrap(app.vault,name);
 for(const name of ['read','cachedRead'])wrap(app.vault,name,{read:true});
 for(const name of ['read','stat','list'])wrap(app.vault.adapter,name,{read:name==='read'});
 wrap(app.metadataCache,'getFileCache');
 const hookRenders=()=>{
  const view=app.workspace.getLeavesOfType('daily-workbench')[0]?.view;
  if(!view||view.__qaRenderHook)return false;
  const original=view.render.bind(view);
  view.render=(...args)=>{counters.renders++;return original(...args);};
  view.__qaRenderHook=true;
  return true;
 };
 hookRenders();
 window.qaHomeAccess={summary:()=>({...counters}),reset:()=>{for(const key in counters)counters[key]=0;},restore:()=>{for(const restore of restores)restore();delete window.qaHomeAccess;},hookRenders};
 return window.qaHomeAccess.summary();
})()
