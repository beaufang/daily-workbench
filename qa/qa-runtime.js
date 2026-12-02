(() => {
 const win=require('@electron/remote').getCurrentWindow();
 const finish=state=>{
  if(state?.framePulse!==undefined)clearInterval(state.framePulse);
  if(state)win.webContents.setBackgroundThrottling(state.throttled);
 };
 const begin=id=>{
  let state=globalThis.qaSessionContext;
  if(state?.id!==id){
   finish(state);
   state={id,throttled:win.webContents.getBackgroundThrottling()};
   globalThis.qaSessionContext=state;
   win.webContents.setBackgroundThrottling(false);
   state.framePulse=setInterval(()=>{
    if(globalThis.qaSessionContext!==state){clearInterval(state.framePulse);return;}
    try{win.webContents.invalidate();}catch(error){state.frameError=String(error?.message||error);}
   },100);
  }else win.webContents.setBackgroundThrottling(false);
  return {ready:true};
 };
 const restore=()=>{
  const state=globalThis.qaSessionContext;
  try{globalThis.qaWindowState?.restore();}
  finally{try{finish(state);}finally{delete globalThis.qaSessionContext;}}
  if(state?.frameError)throw Error('后台绘制失败：'+state.frameError);
  return {restored:true};
 };
 return {begin,restore};
})()
