import { Platform, PopoverSuggest, type App, type KeymapEventHandler } from 'obsidian';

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

interface BackGuard {
 open():void;
 close():void;
}

let backGuardCtor:(new(app:App,onBack:()=>void)=>BackGuard)|undefined;

function getBackGuardCtor(){
 if(backGuardCtor)return backGuardCtor;
 if(typeof PopoverSuggest!=='function')return undefined;
 class MobileBackGuard extends PopoverSuggest<never> {
  private active=false;
  constructor(app:App,private readonly onBack:()=>void){
   super(app);
   const scope=this.scope as unknown as {keys?:KeymapEventHandler[]};
   for(const handler of [...(scope.keys??[])])this.scope.unregister(handler);
   const el=(this as unknown as {suggestEl?:HTMLElement}).suggestEl;
   if(el){el.hidden=true;el.setAttribute('aria-hidden','true');el.classList.add('wb-back-guard');}
  }
  attachDom(){}
  detachDom(){}
  renderSuggestion(){}
  selectSuggestion(){}
  override open(){
   if(this.active)return;
   this.active=true;
   super.open();
  }
  override close(){
   if(!this.active)return;
   this.active=false;
   super.close();
  }
  override onHistoryBack(){
   if(!this.active)return;
   this.active=false;
   super.close();
   this.onBack();
  }
 }
 backGuardCtor=MobileBackGuard;
 return backGuardCtor;
}

export function bindMobileBack(app:App|undefined,doc:Document,onBack:()=>void):()=>void {
 if(!app||(!Platform.isMobile&&!doc.body.classList.contains('is-mobile')))return ()=>{};
 const Ctor=getBackGuardCtor();
 if(!Ctor)return ()=>{};
 const guard=new Ctor(app,onBack);
 guard.open();
 return ()=>guard.close();
}
