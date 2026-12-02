export class RenderQueue {
 private epoch=0;
 private opened=false;
 private chain:Promise<void>=Promise.resolve();
 private queued?:Promise<void>;
 constructor(private readonly run:(current:()=>boolean)=>Promise<void>){}
 get pending(){return this.queued!==undefined;}

 open(){
  if(this.opened)return;
  this.opened=true;this.epoch++;
  this.chain=Promise.resolve();this.queued=undefined;
 }
 close(){this.opened=false;this.epoch++;this.queued=undefined;}

 request():Promise<void>{
  if(!this.opened)return Promise.resolve();
  if(this.queued)return this.queued;
  const epoch=this.epoch;
  const current=()=>this.opened&&epoch===this.epoch;
  const next=this.chain.catch(()=>{}).then(async()=>{
   if(this.queued===next)this.queued=undefined;
   if(current())await this.run(current);
  });
  this.queued=next;this.chain=next;return next;
 }
}
