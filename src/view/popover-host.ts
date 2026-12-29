export function popoverBottomLimit(doc:Document,viewport:Window,gap:number):number {
 let limit=viewport.innerHeight-gap;
 if(!doc.body.classList.contains('is-phone'))return limit;
 const kb=parseFloat(viewport.getComputedStyle(doc.documentElement).getPropertyValue('--keyboard-height'))||0;
 if(kb>0)return Math.max(gap*2,Math.min(limit,viewport.innerHeight-kb-gap));
 if(!doc.body.classList.contains('is-hidden-nav')){
  const nav=doc.querySelector<HTMLElement>('.mobile-navbar');
  if(nav&&nav.getClientRects().length>0){
   const rect=nav.getBoundingClientRect();
   if(rect.height>0&&rect.top<viewport.innerHeight)limit=Math.min(limit,rect.top-gap);
  }
  const bodyStyle=viewport.getComputedStyle(doc.body);
  const navHeight=parseFloat(bodyStyle.getPropertyValue('--navbar-height'))||0;
  const safe=parseFloat(bodyStyle.getPropertyValue('--safe-area-inset-bottom'))||0;
  const floating=doc.body.classList.contains('is-floating-nav')||doc.body.classList.contains('auto-full-screen')||doc.body.classList.contains('has-native-chrome');
  const reserve=floating?navHeight+safe:safe;
  if(reserve>0)limit=Math.min(limit,viewport.innerHeight-reserve-gap);
 }
 return Math.max(gap*2,limit);
}
