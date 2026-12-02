export function refreshAfterComposition(input:HTMLInputElement|HTMLTextAreaElement|HTMLDivElement,enabled:()=>boolean){
 queueMicrotask(()=>{
  if(!enabled()||!input.isConnected||input.ownerDocument.activeElement!==input)return;
  input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:false}));
 });
}
