import { useLayoutEffect, useRef } from 'preact/hooks';

export function DiscardGate({text,discard,keep}:{text:string;discard:()=>void;keep:()=>void}){
 const safe=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{safe.current?.focus();},[]);
 return <div class="wb-gate wb-modal-gate" role="group" aria-label={text}>
  <span class="wb-gate-text">{text}</span>
  <button type="button" class="wb-text-button wb-gate-confirm" onClick={discard}>放弃修改</button>
  <button type="button" class="wb-text-button" ref={safe} onClick={keep}>继续编辑</button>
 </div>;
}
