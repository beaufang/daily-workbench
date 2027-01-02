// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { msg } from '../src/i18n';
import type HomePlugin from '../src/main';
import { themes } from '../src/share/art';
import { openCustomShare, openShare } from '../src/view/modals/share-note';

const notices=vi.hoisted(()=>[] as string[]);
vi.mock('obsidian',async original=>{
  const base=await original<typeof import('obsidian')>();
  return {...base,Modal:class extends base.Modal{constructor(app:App){super(app);this.app=app;}},Notice:class{constructor(message:string){notices.push(message);}}};
});
afterEach(()=>{document.body.replaceChildren();expect(notices).toEqual([]);notices.length=0;});

let urls=0;
const brush=new Proxy({canvas:{width:1600,height:2000,ownerDocument:document}} as Record<string,unknown>,{
  get:(target,key)=>key in target?Reflect.get(target,key):()=>({width:8,data:[],addColorStop(){}})
});
beforeEach(()=>{
  Object.defineProperty(window,'createEl',{configurable:true,value:(tag:string)=>document.createElement(tag)});
  HTMLCanvasElement.prototype.getContext=vi.fn(()=>brush) as unknown as HTMLCanvasElement['getContext'];
  HTMLCanvasElement.prototype.toDataURL=vi.fn(()=>'data:image/png;base64,'+btoa('png'));
  Object.defineProperty(Blob.prototype,'arrayBuffer',{configurable:true,value(){return new Promise<ArrayBuffer>((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result as ArrayBuffer);reader.onerror=()=>reject(reader.error);reader.readAsArrayBuffer(this);
  });}});
  URL.createObjectURL=vi.fn(()=>'blob:page-'+ ++urls);
  URL.revokeObjectURL=vi.fn();
});

const q=<T extends HTMLElement>(selector:string)=>document.querySelector<T>(selector)!;
const all=(selector:string)=>Array.from(document.querySelectorAll<HTMLElement>(selector));
const button=(selector:string)=>q<HTMLButtonElement>(selector);
const preview=()=>q<HTMLImageElement>('.wb-share-preview');
const type=(field:HTMLInputElement|HTMLTextAreaElement,value:string)=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
function setup(){
  const privacy=new Set<(enabled:boolean)=>void>();
  const cssListeners=new Set<()=>void>();
  const save=vi.fn(async()=>{}),createBinary=vi.fn(async(_path:string,_bytes:ArrayBuffer)=>{}),saveLocalStorage=vi.fn();
  const plugin={
    app:{
      loadLocalStorage:()=>null,saveLocalStorage,
      fileManager:{getAvailablePathForAttachment:async(name:string)=>name},
      workspace:{
        on:(name:string,cb:()=>void)=>{if(name==='css-change')cssListeners.add(cb);return {name,cb};},
        offref:(ref:{cb?:()=>void})=>{if(ref?.cb)cssListeners.delete(ref.cb);},
      },
    },
    data:{allowed:()=>true,createBinary},workbench:{isDaily:()=>true},settings:{shareAuthor:''},
    t:(key:Parameters<typeof msg>[1])=>msg('zh',key),save,markOnboardingShared:vi.fn(),
    onRecordPrivacy:(listener:(enabled:boolean)=>void)=>{privacy.add(listener);return ()=>privacy.delete(listener);},
  } as unknown as HomePlugin;
  return {plugin,privacy,cssListeners,save,createBinary,saveLocalStorage};
}

it('renders single-select styles with stable thumbnails, a persisted preference and the same control states',()=>{
  const {plugin,privacy,cssListeners,saveLocalStorage}=setup();
  openShare(plugin,'Note.md','# 标题\n\n正文',{title:'标题'});
  const root=q('.wb-share');
  expect(document.querySelector('.wb-share-modal')).not.toBeNull();
  expect(Array.from(root.children).map(el=>el.className)).toEqual(['wb-share-stage','wb-share-panel','wb-share-actions']);
  expect(q('.wb-share-status').getAttribute('role')).toBe('status');
  expect(q<HTMLTextAreaElement>('.wb-share-field textarea').value).toBe('标题');
  const choices=all('.wb-share-theme');
  expect(choices.map(b=>b.getAttribute('aria-label'))).toEqual(['Obsidian 主题','工作台主题',...themes.map(theme=>theme.name)]);
  expect(choices.map(b=>b.getAttribute('aria-pressed'))).toEqual(['false','false','true','false','false','false','false','false']);
  const canvases=choices.map(b=>b.querySelector('canvas'));
  expect(canvases.slice(0,2).every(canvas=>canvas?.width===480&&canvas.height===180)).toBe(true);
  expect(canvases.slice(2).every(canvas=>canvas?.width===400&&canvas.height===200)).toBe(true);
  const first=preview().src;
  expect(first).toMatch(/^blob:page-/);
  choices[0].click();
  expect(choices.map(b=>b.getAttribute('aria-pressed'))).toEqual(['true','false','false','false','false','false','false','false']);
  expect(saveLocalStorage).toHaveBeenCalledWith('daily-workbench:share-style','obsidian');
  const obsidianLight=preview().src;
  expect(obsidianLight).not.toBe(first);
  choices[1].click();
  expect(choices.map(b=>b.getAttribute('aria-pressed'))).toEqual(['false','true','false','false','false','false','false','false']);
  expect(saveLocalStorage).toHaveBeenCalledWith('daily-workbench:share-style','workbench');
  const workbenchLight=preview().src;
  expect(workbenchLight).not.toBe(obsidianLight);
  document.body.classList.add('theme-dark');
  document.body.style.setProperty('--background-primary','#1b1f27');
  document.body.style.setProperty('--text-normal','#e6edf3');
  document.body.style.setProperty('--interactive-accent','#58a6ff');
  try{
    for(const listener of cssListeners)listener();
    expect(preview().src).not.toBe(workbenchLight);
  }finally{
    document.body.classList.remove('theme-dark');
    document.body.style.removeProperty('--background-primary');
    document.body.style.removeProperty('--text-normal');
    document.body.style.removeProperty('--interactive-accent');
  }
  choices[5].click();
  expect(choices.map(b=>b.getAttribute('aria-pressed'))).toEqual(['false','false','false','false','false','true','false','false']);
  expect(saveLocalStorage).toHaveBeenCalledWith('daily-workbench:share-style',themes[3].id);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  expect(choices.map(b=>b.querySelector('canvas'))).toEqual(canvases);
  expect(q('.wb-share-status').textContent).toBe('PNG · 1600 × 2000');
  expect(q('.wb-share-pager').hidden).toBe(true);
  expect(button('.wb-share-actions .mod-cta').disabled).toBe(false);
  expect(Array.from(q('.wb-share-actions').querySelectorAll('button')).filter(b=>!b.hidden).map(b=>b.textContent)).toEqual(['保存到附件','下载图片']);
  for(const listener of privacy)listener(true);
  expect(document.querySelector('.wb-share')).toBeNull();
  expect(privacy.size).toBe(0);
  expect(cssListeners.size).toBe(0);
});

it('relayouts debounced input for the optional reflection and title while keeping focus and the typed text',async()=>{
  const {plugin}=setup();
  openCustomShare(plugin,{path:'',title:'',blocks:[],recordSensitive:true,reflectionPlaceholder:'写下坚持的理由'});
  const reflection=q<HTMLInputElement>('[data-wb-focus="share-reflection"]'),title=q<HTMLTextAreaElement>('.wb-share-field textarea');
  expect(q('.wb-share-status').textContent).toBe('没有可分享的内容');
  expect(preview().hidden).toBe(true);
  expect(button('.wb-share-actions .mod-cta').disabled).toBe(true);
  reflection.focus();
  type(reflection,'坚持');
  expect(button('.wb-share-zoom').disabled).toBe(true);
  await vi.waitFor(()=>expect(preview().hidden).toBe(false));
  const reflected=preview().src;
  expect(reflected).toMatch(/^blob:page-/);
  expect(button('.wb-share-actions .mod-cta').disabled).toBe(false);
  expect(document.activeElement).toBe(reflection);
  expect(q('[data-wb-focus="share-reflection"]')).toBe(reflection);
  expect(reflection.value).toBe('坚持');
  title.focus();
  type(title,'标题');
  expect(button('.wb-share-actions .mod-cta').disabled).toBe(true);
  await vi.waitFor(()=>expect(preview().src).not.toBe(reflected));
  expect(button('.wb-share-actions .mod-cta').disabled).toBe(false);
  expect(document.activeElement).toBe(title);
  expect(title.value).toBe('标题');
  expect(q('.wb-share-status').textContent).toBe('PNG · 1600 × 2000');
});

it('derives the author bar and persists or rolls back the default signature',async()=>{
  const {plugin,save}=setup();
  openShare(plugin,'Note.md','正文');
  const bar=q('.wb-share-author-bar'),author=q<HTMLInputElement>('.wb-share-field input'),action=button('.wb-share-author-action');
  expect(bar.hidden).toBe(true);
  type(author,'林间来信');
  expect(bar.hidden).toBe(false);
  expect(q('.wb-share-author-hint').textContent).toBe('');
  expect(action.textContent).toBe('设为默认');
  action.click();
  await vi.waitFor(()=>expect(action.textContent).toBe('清除默认'));
  expect(plugin.settings.shareAuthor).toBe('林间来信');
  expect(q('.wb-share-author-hint').textContent).toBe(msg('zh','shareAuthorDefaultActive'));
  expect(q('.wb-share-status').textContent).toBe(msg('zh','shareAuthorDefaultSaved'));
  type(author,'');
  expect(q('.wb-share-author-hint').textContent).toBe(msg('zh','shareAuthorDefaultCurrent').replace('{name}','林间来信'));
  save.mockRejectedValueOnce(Error('disk'));
  action.click();
  await vi.waitFor(()=>expect(q('.wb-share-status').textContent).toBe(msg('zh','settingsSaveFailed')));
  expect(plugin.settings.shareAuthor).toBe('林间来信');
  expect(action.textContent).toBe('清除默认');
  action.click();
  await vi.waitFor(()=>expect(q('.wb-share-author-bar').hidden).toBe(true));
  expect(plugin.settings.shareAuthor).toBe('');
  expect(author.value).toBe('');
});

it('pages a long note, saves every page once and releases resources on privacy close',async()=>{
  const {plugin,createBinary,privacy}=setup();
  openShare(plugin,'Daily.md','# 长文\n\n'+Array(40).fill('这是一段足够长的正文，用来把分享图撑到多页。'.repeat(3)).join('\n\n'));
  const pager=q('.wb-share-pager');
  await vi.waitFor(()=>expect(pager.hidden).toBe(false));
  const total=Number(pager.textContent?.split('/').pop());
  expect(total).toBeGreaterThan(1);
  const prev=button('.wb-share-pager button:first-child'),next=button('.wb-share-pager button:last-child');
  expect(pager.textContent?.startsWith('1 /')).toBe(true);
  expect(prev.disabled).toBe(true);
  expect(next.disabled).toBe(false);
  const first=preview().src;
  next.click();
  expect(pager.textContent?.startsWith('2 /')).toBe(true);
  expect(preview().src).not.toBe(first);
  expect(prev.disabled).toBe(false);
  button('.wb-share-actions .mod-cta').click();
  await vi.waitFor(()=>expect(q('.wb-share-status').textContent).toContain('已保存 '+total+' 张到 库根目录'));
  expect(createBinary.mock.calls.map(call=>call[0].slice(-7))).toEqual(Array.from({length:total},(_,i)=>String(i+1).padStart(3,'0')+'.png'));
  const last=preview().src;
  for(const listener of privacy)listener(true);
  expect(document.querySelector('.wb-share')).toBeNull();
  expect(privacy.size).toBe(0);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(last);
});

it('promotes copy on desktop single-page, preserves page index on theme change, supports arrow keys and friendly download names',async()=>{
  const prevClipboardItem=globalThis.ClipboardItem;
  const prevClipboard=navigator.clipboard;
  const write=vi.fn(async()=>{});
  Object.defineProperty(globalThis,'ClipboardItem',{configurable:true,writable:true,value:class{constructor(readonly items:Record<string,Blob>){}}});
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write}});
  try{
    const {plugin}=setup();
    openShare(plugin,'Note.md','# 思考：==减法==\n\n单页内容',{title:'思考：==减法=='});
    expect(button('.wb-share-actions .mod-cta').textContent).toBe('复制图片');
    expect(Array.from(q('.wb-share-actions').querySelectorAll('button')).filter(b=>!b.hidden).map(b=>b.textContent)).toEqual(['复制图片','保存到附件','下载图片']);
    button('.wb-share-actions .mod-cta').click();
    await vi.waitFor(()=>expect(write).toHaveBeenCalledOnce());
    expect(q('.wb-share-status').textContent).toBe('已复制图片');
    const downloads:string[]=[];
    const origCreateEl=window.createEl;
    Object.defineProperty(window,'createEl',{configurable:true,value:(tag:string)=>{
      const el=document.createElement(tag);
      if(tag==='a')el.click=()=>{downloads.push((el as HTMLAnchorElement).download);};
      return el;
    }});
    try{
      Array.from(q('.wb-share-actions').querySelectorAll('button')).find(b=>b.textContent==='下载图片')!.click();
      expect(downloads[0]).toMatch(/^思考：减法-\d{8}-01\.png$/);
    }finally{
      Object.defineProperty(window,'createEl',{configurable:true,value:origCreateEl});
    }
    document.body.replaceChildren();
    openShare(plugin,'Long.md','# 长文\n\n'+Array(40).fill('这是一段足够长的正文，用来把分享图撑到多页。'.repeat(3)).join('\n\n'));
    const pager=q('.wb-share-pager');
    await vi.waitFor(()=>expect(pager.hidden).toBe(false));
    expect(button('.wb-share-actions .mod-cta').textContent).toBe('保存全部到附件');
    const modalEl=q('.wb-share-modal');
    modalEl.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    expect(pager.textContent?.startsWith('2 /')).toBe(true);
    all('.wb-share-theme')[2].click();
    expect(pager.textContent?.startsWith('2 /')).toBe(true);
    const titleField=q<HTMLTextAreaElement>('.wb-share-field textarea');
    titleField.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
    expect(pager.textContent?.startsWith('2 /')).toBe(true);
    modalEl.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
    expect(pager.textContent?.startsWith('1 /')).toBe(true);
  }finally{
    if(prevClipboardItem===undefined)delete (globalThis as Record<string,unknown>).ClipboardItem;
    else Object.defineProperty(globalThis,'ClipboardItem',{configurable:true,writable:true,value:prevClipboardItem});
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:prevClipboard});
  }
});
