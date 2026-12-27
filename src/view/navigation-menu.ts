import { Notice, Platform, setTooltip } from 'obsidian';
import type HomePlugin from '../main';
import { NAV_GROUPS, NAV_ITEMS, PIN_LIMIT, findNavigation, navigationPrefs, navItem, type NavId, type NavItem } from '../navigation';
import { button, icon, isNodeTarget, modKey, node } from './dom';

export class NavigationMenu {
 private panel?:HTMLElement;
 private cleanup?:()=>void;
 private draft?:NavId[];
 private selected=-1;
 private choices:HTMLButtonElement[]=[];
 constructor(private plugin:HomePlugin,private root:HTMLElement,private run:(id:NavId)=>unknown,private update:()=>unknown){}
 private get locale(){return this.plugin.resolvedLocale();}
 private text(zh:string,en:string){return this.locale==='zh'?zh:en;}
 private get prefs(){return navigationPrefs(this.plugin.settings.navigation);}
 get phone(){return Platform.isPhone||!!this.root.closest('.is-phone');}
 get isOpen(){return !!this.panel;}

 renderPins(host:HTMLElement){
  const pins=this.phone?this.prefs.pins:this.prefs.pins.filter(id=>id!=='daily');
  for(const id of this.phone?pins.slice(0,1):pins){
   const item=navItem(id);
   const pin=button(host,'',()=>this.launch(item),'wb-nav-pin');
   pin.dataset.wbFocus='nav-'+id;
   if(this.phone)node('span',pin,'',id==='goals'?this.text('目标','Goals'):item[this.locale]);
   else{icon(pin,item.icon);setTooltip(pin,item[this.locale]);}
   pin.setAttribute('aria-label',item[this.locale]);
  }
 }
 renderTrigger(host:HTMLElement){
  const trigger=button(host,'',()=>this.toggle(),'wb-nav-trigger');
  trigger.dataset.wbFocus='navigation';
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-expanded',String(this.isOpen));
  trigger.setAttribute('aria-label',this.text('全部功能','All features'));
  icon(trigger,'layout-grid');
  node('span',trigger,'',this.text('功能','Tools'));
  if(!Platform.isMobile)setTooltip(trigger,this.text('全部功能','All features')+' · '+modKey()+' + K');
 }
 private trigger(){return this.root.querySelector<HTMLButtonElement>('.wb-nav-trigger');}
 private launch(item:NavItem){
  this.close(false);
  const prefs=this.prefs;
  prefs.recent=[item.id,...prefs.recent.filter(id=>id!==item.id)].slice(0,3);
  this.plugin.settings.navigation=prefs;
  void this.plugin.savePrefs().catch(()=>this.warn());
  return this.run(item.id);
 }
 private warn(){new Notice(this.text('导航偏好保存失败，请重试。','Could not save navigation preferences.'));}
 close(restore=true){
  if(!this.panel)return;
  this.cleanup?.();this.cleanup=undefined;
  this.panel.remove();this.panel=undefined;this.draft=undefined;this.choices=[];
  const trigger=this.trigger();
  trigger?.setAttribute('aria-expanded','false');
  if(restore)trigger?.focus({preventScroll:true});
 }
 toggle(){
  if(this.isOpen){this.close();return;}
  const anchor=this.trigger();
  if(!anchor)return;
  anchor.setAttribute('aria-expanded','true');
  const doc=this.root.ownerDocument;
  const panel=this.panel=node('div',this.root,'wb-nav-layer'+(this.phone?' is-sheet':''));
  const page=this.root.querySelector<HTMLElement>('.wb-page');
  const blocked=this.phone&&page;
  if(blocked)blocked.inert=true;
  const outside=(e:Event)=>{
   if(!isNodeTarget(e.target)||panel.contains(e.target)||this.trigger()?.contains(e.target))return;
   this.close(false);
  };
  const cancel=(e:KeyboardEvent)=>{
   if(e.key!=='Escape'||e.isComposing||!isNodeTarget(e.target)||!panel.contains(e.target))return;
   e.stopPropagation();e.preventDefault();
   const input=panel.querySelector('input');
   if(this.draft){this.draft=undefined;this.draw(panel);return;}
   if(input?.value){input.value='';input.dispatchEvent(new doc.defaultView!.Event('input'));input.focus();return;}
   this.close();
  };
  panel.addEventListener('click',event=>{if(event.target===panel)this.close();});
  doc.addEventListener('pointerdown',outside,true);
  doc.addEventListener('focusin',outside,true);
  doc.addEventListener('keydown',cancel,true);
  this.cleanup=()=>{
   doc.removeEventListener('pointerdown',outside,true);
   doc.removeEventListener('focusin',outside,true);
   doc.removeEventListener('keydown',cancel,true);
   if(blocked)blocked.inert=false;
  };
  this.draw(panel);
 }
 private draw(panel:HTMLElement){
  panel.replaceChildren();
  const box=node('section',panel,'wb-nav-menu');
  const title=this.draft?this.text('编辑常用','Edit favorites'):this.text('全部功能','All features');
  box.setAttribute('role','dialog');box.setAttribute('aria-label',title);
  box.setAttribute('aria-modal',String(this.phone));box.tabIndex=-1;
  if(this.phone)this.swipe(node('div',box,'wb-nav-grip'));
  const head=node('div',box,'wb-nav-head');
  node('span',head,'wb-nav-title',title);
  let input:HTMLInputElement|undefined,clear:HTMLButtonElement|undefined,hint:HTMLElement|undefined;
  if(this.draft){
   button(head,this.text('取消','Cancel'),()=>{this.draft=undefined;this.draw(panel);});
   button(head,this.text('完成','Done'),()=>{
    if(!this.draft)return;
    this.plugin.settings.navigation={...this.prefs,pins:this.draft};
    this.close(false);
    void this.plugin.savePrefs().catch(()=>this.warn());
    return this.update();
   },'wb-nav-done');
   hint=node('div',box,'wb-nav-hint');hint.setAttribute('role','status');
  }else{
   const edit=button(head,'',()=>{this.draft=this.prefs.pins;this.draw(panel);},'wb-nav-edit');
   icon(edit,'pin');node('span',edit,'',this.text('编辑常用','Edit favorites'));
   const exit=button(head,'',()=>this.close(),'wb-nav-close');
   icon(exit,'x');exit.setAttribute('aria-label',this.text('关闭','Close'));
   const field=node('div',box,'wb-nav-field');
   icon(field,'search');input=node('input',field,'wb-nav-search');
   input.placeholder=this.text('搜索功能，试试「打卡」','Search features…');
   input.setAttribute('aria-label',this.text('搜索功能','Search features'));
   input.autocomplete='off';input.enterKeyHint='search';
   if(this.phone)input.addEventListener('focus',()=>box.classList.add('is-searching'));
   clear=button(field,'',()=>{if(input){input.value='';list();input.focus();}},'wb-nav-clear');
   icon(clear,'x');clear.setAttribute('aria-label',this.text('清空搜索','Clear search'));
  }
  const body=node('div',box,'wb-nav-body');
  const list=()=>{
   const query=input?.value.trim()??'';
   if(clear)clear.hidden=!input?.value;
   body.replaceChildren();this.choices=[];this.selected=-1;
   const prefs=this.prefs;
   if(hint&&this.draft){
    const names=this.draft.map(id=>navItem(id)[this.locale]).join(' · ');
    hint.textContent=(this.phone?this.text('首项固定到顶栏','First on top bar'):this.text('固定到顶栏','Top bar'))+' '+this.draft.length+'/'+PIN_LIMIT+'　'+names;
   }
   const add=(host:HTMLElement,item:NavItem,recent=false)=>{
    const chosen=(this.draft??prefs.pins).includes(item.id);
    const b=button(host,'',()=>{
     if(!this.draft)return this.launch(item);
     if(chosen)this.draft=this.draft.filter(id=>id!==item.id);
     else if(this.draft.length<PIN_LIMIT)this.draft.push(item.id);
     else{if(hint)hint.textContent=this.text('最多固定两项，请先取消一项。','Unpin a favorite first.');return;}
     const scroll=body.scrollTop;
     list();body.scrollTop=scroll;
     body.querySelector<HTMLButtonElement>('[data-nav="'+item.id+'"]')?.focus({preventScroll:true});
    },'wb-nav-item');
    b.dataset.nav=item.id;b.dataset.group=String(item.group);
    icon(b,item.icon);node('span',b,'wb-nav-name',item[this.locale]);
    if(this.draft){
     b.setAttribute('aria-pressed',String(chosen));
     icon(b,chosen?'check':'plus').classList.add('wb-nav-mark');
    }else if(chosen&&!recent)icon(b,'pin').classList.add('wb-nav-mark');
    this.choices.push(b);
   };
   if(query){
    const rows=findNavigation(query);
    const hits=node('div',body,'wb-nav-hits');
    for(const item of rows)add(hits,item);
    if(rows.length)this.select(0);
    else node('p',hits,'wb-nav-empty',this.text('没有找到功能，换个关键词试试。','No matching features.'));
    body.scrollTop=0;return;
   }
   if(this.phone&&!this.draft&&prefs.pins.length){
    const favorites=node('div',body,'wb-nav-recent');
    node('span',favorites,'',this.text('常用','Favorites'));
    for(const id of prefs.pins)add(favorites,navItem(id),true);
   }
   if(!this.draft&&prefs.recent.length){
    const recent=node('div',body,'wb-nav-recent');
    node('span',recent,'',this.text('最近','Recent'));
    for(const id of prefs.recent)add(recent,navItem(id),true);
   }
   NAV_GROUPS.forEach(([zh,en],i)=>{
    node('div',body,'wb-nav-group',this.text(zh,en));
    const grid=node('div',body,'wb-nav-grid');
    for(const item of NAV_ITEMS)if(item.group===i)add(grid,item);
   });
  };
  list();
  if(!this.phone&&!this.draft)node('div',box,'wb-nav-foot',this.text('↑ ↓ 选择　 Enter 打开　 Esc 关闭','↑ ↓ Select　 Enter Open　 Esc Close'));
  input?.addEventListener('input',list);
  input?.addEventListener('keydown',e=>{
   if(e.isComposing||!this.choices.length)return;
   if(e.key==='Enter'&&this.selected>=0){e.preventDefault();e.stopPropagation();this.choices[this.selected]?.click();}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const count=this.choices.length;
    this.select(e.key==='ArrowDown'?(this.selected+1)%count:this.selected<=0?count-1:this.selected-1);
    this.choices[this.selected]?.scrollIntoView({block:'nearest'});
   }
  });
  if(!Platform.isMobile&&!this.phone&&input)input.focus({preventScroll:true});
  else box.focus({preventScroll:true});
 }
 private select(index:number){
  this.choices[this.selected]?.classList.remove('is-selected');
  this.selected=index;this.choices[index]?.classList.add('is-selected');
 }
 private swipe(grip:HTMLElement){
  let start:number|undefined;
  grip.addEventListener('pointerdown',event=>{start=event.clientY;grip.setPointerCapture(event.pointerId);});
  grip.addEventListener('pointercancel',()=>{start=undefined;});
  grip.addEventListener('pointerup',event=>{
   if(start!==undefined&&event.clientY-start>60)this.close();
   start=undefined;
  });
 }
}
