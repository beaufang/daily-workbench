export type FlashTone='info'|'ok'|'error';
export const FEEDBACK_MS=3000;
export const UNDO_FEEDBACK_MS=6500;

export type AfterPaint=(ready:()=>void)=>()=>void;

export class FlashText {
 private cancelPaint?:()=>void;
 text='';tone:FlashTone='info';
 seq=0;
 private timer?:number;
 private deadline=0;
 private remaining=0;
 private paused=false;
 private sink?:(text:string,tone:FlashTone)=>void;
 constructor(private readonly ttl=FEEDBACK_MS){}
 attach(sink:(text:string,tone:FlashTone)=>void){this.sink=sink;sink(this.text,this.tone);}
 set(text:string,tone:FlashTone='ok',ttl=this.ttl,afterPaint?:AfterPaint){
  this.stop();this.paused=false;this.remaining=0;this.deadline=0;
  this.seq++;
  if(!text){this.text='';this.tone='info';this.publish();return;}
  this.text=text;this.tone=tone;this.publish();
  if(tone==='error'||ttl<=0)return;
  if(!afterPaint){this.arm(ttl);return;}
  this.remaining=ttl;
  this.cancelPaint=afterPaint(()=>{
   this.cancelPaint=undefined;
   if(!this.paused)this.arm(ttl);
  });
 }
 pause(){
  if(this.cancelPaint){this.paused=true;return;}
  if(this.paused||this.timer===undefined)return;
  this.paused=true;
  this.remaining=Math.max(0,this.deadline-Date.now());
  this.stop();
 }
 resume(){
  if(!this.paused)return;
  this.paused=false;
  if(this.cancelPaint)return;
  if(!this.text||this.tone==='error'||this.remaining<=0){this.remaining=0;return;}
  this.arm(this.remaining);
 }
 clear(){this.stop();this.paused=false;this.remaining=0;this.deadline=0;this.seq++;this.text='';this.tone='info';this.publish();}
 dispose(){this.stop();this.paused=false;this.remaining=0;this.deadline=0;this.sink=undefined;}
 private arm(ms:number){
  this.deadline=Date.now()+ms;
  this.timer=window.setTimeout(()=>{this.timer=undefined;this.deadline=0;this.remaining=0;this.text='';this.tone='info';this.publish();},ms);
 }
 private stop(){this.cancelPaint?.();this.cancelPaint=undefined;if(this.timer!==undefined){window.clearTimeout(this.timer);this.timer=undefined;}}
 private publish(){this.sink?.(this.text,this.tone);}
}
