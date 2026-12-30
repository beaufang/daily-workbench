export class RenderQueue {
 private epoch=0;
 private opened=false;
 private chain:Promise<void>=Promise.resolve();
 private queued?:Promise<void>;
 constructor(private readonly run:(current:()=>boolean)=>Promise<void>){}
 afterPaint(win:Window,ready:()=>void){
  const epoch=this.epoch;
  let frame=0,cancelled=false;
  const schedule=()=>{
   const pending=this.chain;
   const paint=()=>{
    if(cancelled||epoch!==this.epoch)return;
    frame=win.requestAnimationFrame(()=>{
     if(pending!==this.chain){schedule();return;}
     frame=win.requestAnimationFrame(()=>{
      if(cancelled||epoch!==this.epoch)return;
      if(pending===this.chain)ready();else schedule();
     });
    });
   };
   void pending.then(paint,paint);
  };
  schedule();
  return ()=>{cancelled=true;win.cancelAnimationFrame(frame);};
 }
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
