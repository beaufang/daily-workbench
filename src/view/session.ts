import { FEEDBACK_MS, FlashText, UNDO_FEEDBACK_MS, type FlashTone } from './flash';
export interface UndoDeletion {undo:()=>Promise<void>}
export interface UndoEntry {kind:'tasks'|'records';label:string;run:()=>Promise<unknown>}
const UNDO_STACK_MAX=10;

export class ViewSession {
 private focusTarget?:string;
 private announcer?:(message:string)=>void;
 private readonly messageFlash=new FlashText();
 setAnnouncer(announce:(message:string)=>void){this.announcer=announce;}
 announce(message:string){if(message)this.announcer?.(message);}
 get pendingFocus(){return this.focusTarget;}
 set pendingFocus(key:string|undefined){this.focusTarget=key;}

 readonly busy=new Set<string>();
 get message(){return this.messageFlash.text;}
 set message(value:string){if(value)this.flash(value);else this.messageFlash.clear();}
 get messageTone(){return this.messageFlash.tone;}
 get messageSeq(){return this.messageFlash.seq;}
 undoVisible=false;
 flash(text:string,tone:FlashTone='ok',ttl?:number,undo=false){
  this.undoVisible=undo;if(!undo)this.echo=undefined;
  const resolved=ttl===undefined?(undo?UNDO_FEEDBACK_MS:FEEDBACK_MS):ttl;
  this.messageFlash.set(text,tone,resolved);
 }
 pauseMessage(){this.messageFlash.pause();}
 resumeMessage(){this.messageFlash.resume();}
 attachMessage(sink:(text:string,tone:FlashTone)=>void){this.messageFlash.attach((text,tone)=>{if(!text){this.echo=undefined;this.undoVisible=false;}sink(text,tone);});}
 rowError?:{id:string;text:string};
 selecting?:Set<string>;
 selectAnchor?:string;
 clipboard?:{id:string;name:string;path:string};
 gate?:{id:string;kind:'confirm'|'offer'};
 echo?:{key:string;index:number;text:string};
 private undoStack:UndoEntry[]=[];
 private pushUndo(entry:UndoEntry){
  this.undoStack.push(entry);
  if(this.undoStack.length>UNDO_STACK_MAX)this.undoStack.splice(0,this.undoStack.length-UNDO_STACK_MAX);
 }
 private latestOf(kind:'tasks'|'records'){
  for(let i=this.undoStack.length-1;i>=0;i--)if(this.undoStack[i].kind===kind)return this.undoStack[i];
  return undefined;
 }
 private removeLatestOf(kind:'tasks'|'records'){
  for(let i=this.undoStack.length-1;i>=0;i--)if(this.undoStack[i].kind===kind){this.undoStack.splice(i,1);return;}
 }
 get lastUndo():'tasks'|'records'{return this.undoStack.at(-1)?.kind??'tasks';}
 set lastUndo(_value:'tasks'|'records'){}
 get hasUndo(){return this.undoStack.length>0;}
 peekUndo(){return this.undoStack.at(-1);}
 popUndo(){return this.undoStack.pop();}
 removeUndo(entry:UndoEntry){const idx=this.undoStack.lastIndexOf(entry);if(idx<0)return false;this.undoStack.splice(idx,1);return true;}
 get undoAction():{label:string;run:()=>Promise<unknown>}|undefined{
  const hit=this.latestOf('tasks');return hit?{label:hit.label,run:hit.run}:undefined;
 }
 set undoAction(value:{label:string;run:()=>Promise<unknown>}|undefined){
  if(value)this.pushUndo({kind:'tasks',label:value.label,run:value.run});
  else this.removeLatestOf('tasks');
 }
 get recordUndo():UndoDeletion|undefined{
  const hit=this.latestOf('records');return hit?{undo:()=>Promise.resolve(hit.run()).then(()=>undefined)}:undefined;
 }
 set recordUndo(value:UndoDeletion|undefined){
  if(value)this.pushUndo({kind:'records',label:'撤销',run:value.undo});
  else this.removeLatestOf('records');
 }
 collapsedSteps=new Set<string>();
 stepAdd?:string;
 quickAdding=false;
 quickError?:string;
 quickFocusUntil=0;
 batchBusy=false;
 batchProgress?:{done:number;total:number};
 refreshing=false;
 nowTask?:{id:string;startedAt:number};
 daySlice?:string;
 recordSelecting?:Set<string>;
 crossDrag?:{kind:'record';key:string}|{kind:'task';id:string};

 clear(){
  this.focusTarget=undefined;this.busy.clear();this.messageFlash.clear();this.rowError=undefined;
  this.selecting=undefined;this.selectAnchor=undefined;this.clipboard=undefined;this.gate=undefined;this.echo=undefined;
  this.undoStack=[];this.undoVisible=false;this.collapsedSteps.clear();this.stepAdd=undefined;
  this.quickAdding=false;this.quickError=undefined;this.quickFocusUntil=0;this.batchBusy=false;this.batchProgress=undefined;this.refreshing=false;
  this.nowTask=undefined;this.daySlice=undefined;this.recordSelecting=undefined;this.crossDrag=undefined;
 }
}
