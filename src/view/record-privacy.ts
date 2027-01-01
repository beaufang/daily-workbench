export interface RecordPrivacyHost {
 readonly recordPrivacy:boolean;
 onRecordPrivacy(listener:(enabled:boolean)=>void):()=>void;
 setRecordPrivacy(next:boolean):void;
}

export interface BindPrivacyOptions {
 keyTarget?:HTMLElement|null;
 blurSelector?:string;
}

export const PRIVACY_BLUR_SELECTOR='.wb-record-input,.wb-capture-input,.wb-studio-input,.wb-agent-preview,.wb-topics-search,.wb-topics-save-input,.wb-record-search,.wb-rail-save-input,.wb-distill-modal .wb-field input';

export function bindRecordPrivacy(
 plugin:Partial<RecordPrivacyHost>,
 targets:readonly HTMLElement[],
 options:BindPrivacyOptions={}
):()=>void {
 const blurSelector=options.blurSelector??PRIVACY_BLUR_SELECTOR;
 const sync=(enabled:boolean)=>{
  for(const target of targets)target.classList.toggle('is-record-privacy',enabled);
  if(enabled){
   for(const target of targets){
    const active=target.ownerDocument.activeElement as HTMLElement|null;
    if(active&&target.contains(active)&&active.closest(blurSelector))active.blur();
   }
  }
 };
 const keyTarget=options.keyTarget===undefined?targets[0]:options.keyTarget;
 const onKey=(event:KeyboardEvent)=>{
  if(!event.isComposing&&event.altKey&&!event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='p'&&plugin.setRecordPrivacy){
   event.preventDefault();event.stopPropagation();
   plugin.setRecordPrivacy(!plugin.recordPrivacy);
  }
 };
 const unbind=plugin.onRecordPrivacy?.(sync);
 keyTarget?.addEventListener('keydown',onKey,true);
 sync(!!plugin.recordPrivacy);
 return ()=>{
  unbind?.();
  keyTarget?.removeEventListener('keydown',onKey,true);
 };
}

export function distillMessage(path:string,privacy:boolean,synthesis:boolean){
 const label=synthesis?'已汇总沉淀到':'已沉淀到';
 return privacy?label+'笔记':label+' '+path.replace(/\.md$/i,'');
}

export function maskPrivacyToast(text:string):string {
 if(text.startsWith('已沉淀到 '))return '已沉淀到笔记';
 if(text.startsWith('已汇总沉淀到 '))return '已汇总沉淀到笔记';
 if(text.startsWith('已合成到 '))return '已合成笔记';
 if(text.startsWith('已保存筛选器'))return '已保存筛选器';
 if(text.startsWith('已删除筛选器'))return '已删除筛选器';
 return text;
}
