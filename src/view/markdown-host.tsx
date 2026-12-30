import { useCallback } from 'preact/hooks';

export function MarkdownHost({source,className}:{source:HTMLElement;className:string}){
 const mount=useCallback((el:HTMLDivElement|null)=>{
  if(!el)return;
  el.replaceChildren(...Array.from(source.childNodes));
  return ()=>{source.replaceChildren(...Array.from(el.childNodes));};
 },[source]);
 return <div class={className+' wb-md'} ref={mount}/>;
}
