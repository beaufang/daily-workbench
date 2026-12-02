(() => {
 const boundedRetry=async(action,confirm,attempts=3)=>{
  let ok=false;
  for(let attempt=0;attempt<attempts&&!ok;attempt++){
   await action();
   ok=await confirm().then(()=>true).catch(()=>false);
  }
  return ok;
 };
 return {boundedRetry};
})()
