import { render, type ComponentChildren } from 'preact';

export function mountRegion(host:HTMLElement,signal:AbortSignal,view:ComponentChildren){
 if(signal.aborted)return;
 signal.addEventListener('abort',()=>render(null,host),{once:true});
 render(view,host);
}
