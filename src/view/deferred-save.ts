export class DeferredSave {
 private timer?:ReturnType<typeof setTimeout>;
 private dirty=false;
 private inFlight?:Promise<void>;
 private failure?:{error:unknown};
 constructor(private readonly save:()=>Promise<void>,private readonly delay=400){}
 schedule(){
  this.dirty=true;this.clearTimer();
  this.timer=setTimeout(()=>{this.timer=undefined;void this.drain().catch(()=>{});},this.delay);
 }
 async flush(){
  this.clearTimer();
  if(this.failure&&!this.inFlight){const {error}=this.failure;this.failure=undefined;throw error;}
  try{do{await this.drain();}while(this.dirty||this.inFlight);}
  catch(error){if(this.failure?.error===error)this.failure=undefined;throw error;}
 }
 private clearTimer(){
  clearTimeout(this.timer);this.timer=undefined;
 }
 private drain():Promise<void>{
  if(this.inFlight)return this.inFlight;
  if(!this.dirty)return Promise.resolve();
  const pending=this.savePending();this.inFlight=pending;
  void pending.then(()=>{this.inFlight=undefined;},()=>{this.inFlight=undefined;});
  return pending;
 }
 private async savePending(){
  while(this.dirty){
   this.clearTimer();this.dirty=false;
   try{await this.save();}
   catch(error){this.clearTimer();this.dirty=true;this.failure={error};throw error;}
  }
  this.failure=undefined;
 }
}
