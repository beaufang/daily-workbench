import { createRef, render, type ComponentChildren, type TargetedKeyboardEvent } from 'preact';
import { useCallback } from 'preact/hooks';
import { Notice, Platform, setIcon, setTooltip } from 'obsidian';
import type HomePlugin from '../main';
import { NAV_GROUPS, NAV_ITEMS, PIN_LIMIT, findNavigation, navigationPrefs, navItem, type NavId, type NavItem } from '../navigation';
import { isNodeTarget, modKey, node, runAction } from './dom';
import { Icon } from './modal';
import { bindMobileBack } from './popover-host';

function Mark({name}:{name:string}){
  const ref=useCallback((el:HTMLSpanElement|null)=>{if(el)setIcon(el,name);},[name]);
  return <span class="wb-icon wb-nav-mark" aria-hidden="true" ref={ref}/>;
}

export class NavigationMenu {
  private panel?:HTMLElement;
  private cleanup?:()=>void;
  private draft?:NavId[];
  private query='';
  private selected=-1;
  private limit=false;
  private searching=false;
  private choices:NavItem[]=[];
  private box=createRef<HTMLElement>();
  private body=createRef<HTMLDivElement>();
  private search=createRef<HTMLInputElement>();
  private grip=(el:HTMLDivElement|null)=>{if(el)this.swipe(el);};
  constructor(private plugin:HomePlugin,private root:HTMLElement,private run:(id:NavId)=>unknown,private update:()=>unknown){}
  private get locale(){return this.plugin.resolvedLocale();}
  private text(zh:string,en:string){return this.locale==='zh'?zh:en;}
  private get prefs(){return navigationPrefs(this.plugin.settings.navigation);}
  get phone(){return Platform.isPhone||!!this.root.closest('.is-phone');}
  get pinnedId():NavId|undefined{return this.phone?this.prefs.pins[0]:undefined;}
  get isOpen(){return !!this.panel;}

  pins(activeId?:NavId|null):ComponentChildren{
    const pins=this.phone?this.prefs.pins:this.prefs.pins.filter(id=>id!=='daily');
    return (this.phone?pins.slice(0,1):pins).map(id=>{
      const item=navItem(id);
      const label=item[this.locale];
      const active=this.phone&&activeId===id;
      const pressed=this.phone&&activeId!==undefined?active:undefined;
      return <button type="button" key={id} class={'wb-nav-pin'+(active?' is-active':'')} data-wb-focus={'nav-'+id} aria-label={label}
        aria-pressed={pressed} ref={this.phone?undefined:el=>{if(el)setTooltip(el,label);}} onClick={()=>runAction(()=>this.launch(item))}>
        {this.phone?<span>{id==='goals'?this.text('目标','Goals'):label}</span>:<Icon name={item.icon}/>}
      </button>;
    });
  }
  triggerButton():ComponentChildren{
    const label=this.text('全部功能','All features');
    const tip=Platform.isMobile?undefined:(label+' · '+modKey()+' + K');
    return <button type="button" class="wb-nav-trigger" data-wb-focus="navigation" aria-haspopup="dialog" aria-expanded={this.isOpen}
      aria-label={label} ref={tip?el=>{if(el)setTooltip(el,tip);}:undefined} onClick={()=>runAction(()=>this.toggle())}>
      <Icon name="layout-grid"/><span>{this.text('功能','Tools')}</span>
    </button>;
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
    render(null,this.panel);
    this.panel.remove();this.panel=undefined;this.draft=undefined;this.query='';this.selected=-1;this.limit=false;this.searching=false;this.choices=[];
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
      if(this.draft){this.edit(undefined,panel);return;}
      if(this.query){this.query='';this.selected=-1;this.draw(panel);this.search.current?.focus();return;}
      this.close();
    };
    panel.addEventListener('click',event=>{if(event.target===panel)this.close();});
    doc.addEventListener('pointerdown',outside,true);
    doc.addEventListener('focusin',outside,true);
    doc.addEventListener('keydown',cancel,true);
    const unbindBack=bindMobileBack(this.plugin.app,doc,()=>this.close(false));
    this.cleanup=()=>{
      unbindBack();
      doc.removeEventListener('pointerdown',outside,true);
      doc.removeEventListener('focusin',outside,true);
      doc.removeEventListener('keydown',cancel,true);
      if(blocked)blocked.inert=false;
    };
    this.draw(panel,true);
  }
  private edit(draft:NavId[]|undefined,panel:HTMLElement){
    this.draft=draft?(this.phone?[...draft]:draft.filter(id=>id!=='daily')):undefined;
    this.query='';this.selected=-1;this.limit=false;this.searching=false;
    this.draw(panel,true);
  }
  private done(draft:NavId[]){
    const next=this.phone?draft:draft.filter(id=>id!=='daily');
    this.plugin.settings.navigation={...this.prefs,pins:next};
    this.close(false);
    void this.plugin.savePrefs().catch(()=>this.warn());
    return this.update();
  }
  private selection(){return this.query.trim()&&findNavigation(this.query.trim()).length?0:-1;}
  private itemAt(index:number){
    const target=this.choices[index];
    if(!target||!this.panel)return undefined;
    const scope=this.query.trim()?'.wb-nav-hits':'.wb-nav-grid';
    return this.panel.querySelector<HTMLElement>(scope+' [data-nav="'+target.id+'"]')??undefined;
  }
  private searchInput(value:string,panel:HTMLElement){
    this.query=value;this.selected=this.selection();
    this.draw(panel);
    if(this.query.trim()&&this.body.current)this.body.current.scrollTop=0;
  }
  private menuKey(event:TargetedKeyboardEvent<HTMLElement>,panel:HTMLElement){
    if(event.isComposing||this.draft||!this.choices.length)return;
    if(event.key==='Enter'&&this.selected>=0){
      const el=event.target as HTMLElement|null;
      if(el?.tagName==='BUTTON'&&el!==this.itemAt(this.selected))return;
      event.preventDefault();event.stopPropagation();
      this.itemAt(this.selected)?.click();
      return;
    }
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      const count=this.choices.length;
      this.selected=event.key==='ArrowDown'?(this.selected+1)%count:this.selected<=0?count-1:this.selected-1;
      this.draw(panel);
      this.itemAt(this.selected)?.scrollIntoView({block:'nearest'});
    }
  }
  private hint(draft:NavId[]){
    const names=draft.map(id=>navItem(id)[this.locale]).join(' · ');
    return (this.phone?this.text('首项固定到顶栏','First on top bar'):this.text('固定到顶栏','Top bar'))+' '+draft.length+'/'+PIN_LIMIT+'　'+names;
  }
  private draw(panel:HTMLElement,focus=false){
    const choices:NavItem[]=[];
    this.choices=choices;
    render(this.menu(choices,panel),panel);
    if(!focus)return;
    if(!Platform.isMobile&&!this.phone&&this.search.current)this.search.current.focus({preventScroll:true});
    else this.box.current?.focus({preventScroll:true});
  }
  private menu(choices:NavItem[],panel:HTMLElement):ComponentChildren{
    const prefs=this.prefs;
    const draft=this.draft;
    const phone=this.phone;
    const query=this.query.trim();
    const rows=query?findNavigation(query):[];
    const title=draft?this.text('编辑常用','Edit favorites'):this.text('全部功能','All features');
    const add=(item:NavItem,recent=false)=>{
      const locked=!!draft&&!phone&&item.id==='daily';
      const chosen=(draft??prefs.pins).includes(item.id)&&!locked;
      const index=recent?-1:choices.length;
      if(!recent)choices.push(item);
      return <button type="button" key={item.id} class={'wb-nav-item'+(!recent&&index===this.selected?' is-selected':'')} data-nav={item.id} data-group={String(item.group)}
        aria-pressed={draft&&!locked?chosen:undefined} disabled={locked}
        onClick={()=>runAction(()=>{
          if(locked)return;
          if(!draft)return this.launch(item);
          if(chosen)this.draft=draft.filter(id=>id!==item.id);
          else if(draft.length<PIN_LIMIT)this.draft=[...draft,item.id];
          else{this.limit=true;this.draw(panel);return;}
          this.limit=false;this.selected=this.selection();
          this.draw(panel);
        })}>
        <Icon name={item.icon}/><span class="wb-nav-name">{item[this.locale]}</span>
        {locked?<span class="wb-nav-locked">{this.text('已常驻','On bar')}</span>:draft?<Mark name={chosen?'check':'plus'}/>:chosen&&!recent&&<Mark name="pin"/>}
      </button>;
    };
    return <section key={draft?'edit':'main'} class={'wb-nav-menu'+(this.searching?' is-searching':'')} role="dialog" aria-label={title} aria-modal={phone} tabIndex={-1} ref={this.box}
      onKeyDown={event=>this.menuKey(event,panel)}>
      {phone&&<div class="wb-nav-grip" ref={this.grip}/>}
      <div class="wb-nav-head">
        <span class="wb-nav-title">{title}</span>
        {draft?<>
          <button type="button" onClick={()=>runAction(()=>this.edit(undefined,panel))}>{this.text('取消','Cancel')}</button>
          <button type="button" class="wb-nav-done" onClick={()=>runAction(()=>this.done(draft))}>{this.text('完成','Done')}</button>
        </>:<>
          <button type="button" class="wb-nav-edit" onClick={()=>runAction(()=>this.edit(prefs.pins,panel))}><Icon name="pin"/><span>{this.text('编辑常用','Edit favorites')}</span></button>
          <button type="button" class="wb-nav-close" aria-label={this.text('关闭','Close')} onClick={()=>this.close()}><Icon name="x"/></button>
        </>}
      </div>
      {draft&&<div class="wb-nav-hint" role="status">{this.limit?this.text('最多固定两项，请先取消一项。','Unpin a favorite first.'):this.hint(draft)}</div>}
      {!draft&&<div class="wb-nav-field">
        <Icon name="search"/>
        <input class="wb-nav-search" ref={this.search} placeholder={this.text('搜索功能，试试「打卡」','Search features…')} aria-label={this.text('搜索功能','Search features')}
          autocomplete="off" enterKeyHint="search" value={this.query} onInput={event=>this.searchInput(event.currentTarget.value,panel)}
          onFocus={phone?()=>{if(!this.searching){this.searching=true;this.draw(panel);}}:undefined}/>
        <button type="button" class="wb-nav-clear" aria-label={this.text('清空搜索','Clear search')} hidden={!this.query}
          onClick={()=>runAction(()=>{this.query='';this.selected=-1;this.draw(panel);this.search.current?.focus();})}><Icon name="x"/></button>
      </div>}
      <div class="wb-nav-body" ref={this.body}>
        {query?<div class="wb-nav-hits">
          {rows.length?rows.map(item=>add(item)):<p class="wb-nav-empty">{this.text('没有找到功能，换个关键词试试。','No matching features.')}</p>}
        </div>:<>
          {phone&&!draft&&prefs.pins.length?<div class="wb-nav-recent"><span>{this.text('常用','Favorites')}</span>{prefs.pins.map(id=>add(navItem(id),true))}</div>:null}
          {!draft&&prefs.recent.length?<div class="wb-nav-recent"><span>{this.text('最近','Recent')}</span>{prefs.recent.map(id=>add(navItem(id),true))}</div>:null}
          {NAV_GROUPS.flatMap(([zh,en],index)=>[
            <div key={'group'+index} class="wb-nav-group">{this.text(zh,en)}</div>,
            <div key={'grid'+index} class="wb-nav-grid">{NAV_ITEMS.filter(item=>item.group===index).map(item=>add(item))}</div>
          ])}
        </>}
      </div>
      {!phone&&!draft&&<div class="wb-nav-foot">{this.text('↑ ↓ 选择　 Enter 打开　 Esc 关闭','↑ ↓ Select　 Enter Open　 Esc Close')}</div>}
    </section>;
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
