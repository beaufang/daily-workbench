import { MarkdownView, Modal, Notice, Platform, TFile, type EventRef } from 'obsidian';
import { createRef, render, type RefCallback, type RefObject } from 'preact';
import { useCallback } from 'preact/hooks';
import type HomePlugin from '../../main';
import { preferredTheme, themes, type Theme } from '../../share/art';
import { resolveDynamicShareThemes, themeRenderKey } from '../../share/obsidian-theme';
import type { CustomShareSpec } from '../../share/cards';
import { shareContent, type ShareOptions } from '../../share/content';
import { externalImages, imageByteLimit, loadExternalImages } from '../../share/images';
import { renderDiagrams } from '../../share/diagram';
import { paginate, formats, WIDTH, type Page } from '../../share/layout';
import { drawPage, png, specimen } from '../../share/render';
import { MAX_SHARE_AUTHOR, normalizeShareAuthor } from '../../settings';
import type { MessageKey } from '../../i18n';
import { runAction } from '../dom';
import { Icon } from '../modal';

const styleKey='daily-workbench:share-style';
const sizes=[{label:'紧凑',scale:.88},{label:'标准',scale:1},{label:'大字',scale:1.16}];
const previewAlt='分享图片预览';
const pageName=(index:number)=>'Note-'+String(index+1).padStart(3,'0')+'.png';
const localStamp=(now:Date)=>now.getFullYear()+String(now.getMonth()+1).padStart(2,'0')+String(now.getDate()).padStart(2,'0');
const downloadName=(title:string,now:Date,index:number)=>{
  const clean=title.replace(/==/g,'').replace(/[\\/:*?"<>|\r\n]+/g,' ').trim().slice(0,32).trim();
  return (clean||'Note')+'-'+localStamp(now)+'-'+String(index+1).padStart(2,'0')+'.png';
};
const act=(action:()=>unknown)=>()=>runAction(action);

export function registerShare(plugin:HomePlugin){
  const {workspace}=plugin.app;
  const valid=(file:TFile)=>file.extension.toLowerCase()==='md'&&plugin.data.allowed(file.path);
  function editorShare(file:TFile,text:string,selection:string){
    openShare(plugin,file.path,selection||text,{title:selection?'':file.basename});
  }
  plugin.addCommand({id:'share-note-image',name:plugin.t('shareImage'),checkCallback:checking=>{
    const view=workspace.getActiveViewOfType(MarkdownView);
    if(!view?.file||!valid(view.file))return false;
    if(!checking){
      if(view.getMode()==='source')editorShare(view.file,view.editor.getValue(),view.editor.getSelection());
      else openShare(plugin,view.file.path,view.getViewData(),{title:view.file.basename});
    }
    return true;
  }});
  plugin.registerEvent(workspace.on('editor-menu',(menu,editor,info)=>{
    const file=info.file;
    if(!file||!valid(file))return;
    const selection=editor.getSelection();
    menu.addItem(item=>item.setTitle(plugin.t(selection?'shareSelection':'shareImage')).setIcon('image')
    .onClick(()=>editorShare(file,editor.getValue(),selection)));
  }));
  plugin.registerEvent(workspace.on('file-menu',(menu,file)=>{
    if(!(file instanceof TFile)||!valid(file))return;
    menu.addItem(item=>item.setTitle(plugin.t('shareImage')).setIcon('image').onClick(async()=>{
      const view=workspace.getActiveViewOfType(MarkdownView);
      try{
        const text=view?.file===file?view.getViewData():await plugin.data.read(file.path);
        openShare(plugin,file.path,text,{title:file.basename});
      }catch{new Notice('笔记读取失败，请检查来源');}
    }));
  }));
}

export function openShare(plugin:HomePlugin,path:string,text:string,options?:ShareOptions){
  if(!plugin.data.allowed(path))return;
  if(plugin.recordPrivacy&&plugin.workbench.isDaily(path)){new Notice('请先关闭记录隐私模式');return;}
  plugin.markOnboardingShared();
  new ShareModal(plugin,path,shareContent(text,options),plugin.workbench.isDaily(path)).open();
}

export function openCustomShare(plugin:HomePlugin,spec:CustomShareSpec){
  if(spec.path&&!plugin.data.allowed(spec.path))return;
  if(spec.recordSensitive&&plugin.recordPrivacy){new Notice('请先关闭记录隐私模式');return;}
  plugin.markOnboardingShared();
  new ShareModal(plugin,spec.path,{
   title:spec.title,
   blocks:spec.blocks,
   annotation:!!spec.annotation,
   ...(spec.headerLabel?{headerLabel:spec.headerLabel}:{}),
  },spec.recordSensitive,spec.reflectionPlaceholder).open();
}

type Remote={hidden:true}|{hidden:false;loading:boolean;failed:boolean;count:number};

interface ShareView {
  theme:Theme;themeOptions:readonly Theme[];height:number;typeScale:number;pages:Page[];index:number;
  file?:File;url:string;shareable:boolean;sharePages:number;
  stale:boolean;failed:boolean;diagramFailed:number;status:string;
  busy:boolean;savingAuthor:boolean;remote:Remote;author:string;
}

interface ShareHost {
  readonly view:ShareView;
  readonly savedAuthor:string;
  readonly sourceTitle:string;
  readonly reflectionPlaceholder?:string;
  readonly skipped:number;
  readonly mobile:boolean;
  readonly copyable:boolean;
  readonly titleField:RefObject<HTMLTextAreaElement|null>;
  readonly reflectionField:RefObject<HTMLInputElement|null>;
  readonly bindPreview:RefCallback<HTMLImageElement>;
  readonly t:(key:MessageKey)=>string;
  readonly zoom:()=>void;
  readonly turn:(step:number)=>void;
  readonly edited:()=>void;
  readonly authorInput:(value:string)=>void;
  readonly pick:(option:{theme?:Theme;height?:number;typeScale?:number})=>void;
  readonly saveAuthor:()=>void;
  readonly loadExternal:()=>Promise<void>;
  readonly saveAll:()=>Promise<void>;
  readonly share:()=>Promise<void>;
  readonly shareAll:()=>Promise<void>;
  readonly copy:()=>Promise<void>;
  readonly download:()=>void;
}

function ThemeThumb({theme,half}:{theme:Theme;half?:boolean}){
  const renderKey=themeRenderKey(theme);
  const ref=useCallback((el:HTMLCanvasElement|null)=>{if(el)specimen(el.getContext('2d')!,theme);},[theme,renderKey]);
  return <canvas width={half?480:400} height={half?180:200} ref={ref}>{theme.name}</canvas>;
}

const remoteHint=(remote:Remote)=>remote.hidden?''
  :remote.loading?'正在加载外链图片…'
  :remote.failed?remote.count+' 张外链图片未加载，请检查网络、代理或图片权限。'
  :remote.count+' 张外链图片未加载。加载会访问图片所在网站。';

function ShareDialog({host}:{host:ShareHost}){
  const v=host.view,t=host.t;
  const current=normalizeShareAuthor(v.author),saved=host.savedAuthor;
  const authorBar=!current&&!saved?{hint:'',action:''}
   :current&&current!==saved?{hint:saved?t('shareAuthorDefaultCurrent').replace('{name}',saved):'',action:t('shareAuthorSetDefault')}
   :{hint:current?t('shareAuthorDefaultActive'):t('shareAuthorDefaultCurrent').replace('{name}',saved),action:t('shareAuthorClearDefault')};
  const locked=v.busy||!v.file;
  const single=v.pages.length<=1;
  const copyPrimary=single&&!host.mobile&&host.copyable;
  const saveLabel=single?'保存到附件':'保存全部到附件';
  const copyLabel=single?'复制图片':'复制此张';
  const downloadLabel=single?'下载图片':'下载此张';
  const shareLabel=single?'分享图片':'分享此张';
  return <>
   <div class="wb-share-stage">
    <img class="wb-share-preview" alt={previewAlt} src={v.url||undefined} ref={host.bindPreview} hidden={v.stale||v.failed||!v.pages.length}
     onClick={()=>{if(!host.mobile)host.zoom();}}/>
    <button type="button" class="wb-share-zoom" aria-label="放大预览" disabled={locked} onClick={act(host.zoom)}><Icon name="zoom-in"/></button>
    <div class="wb-share-pager" hidden={v.pages.length<2}>
     <button type="button" aria-label="上一张" disabled={v.busy||!v.file||!v.index} onClick={act(()=>host.turn(-1))}><Icon name="chevron-left"/></button>
     <span>{v.stale||!v.pages.length?'—':v.index+1+' / '+v.pages.length}</span>
     <button type="button" aria-label="下一张" disabled={v.busy||!v.file||v.index+1>=v.pages.length} onClick={act(()=>host.turn(1))}><Icon name="chevron-right"/></button>
    </div>
   </div>
   <div class="wb-share-panel">
    <div class="wb-share-remote" hidden={v.remote.hidden}>
     <span role="status">{remoteHint(v.remote)}</span>
     <button type="button" class="wb-share-load" disabled={v.busy} onClick={act(host.loadExternal)}>{!v.remote.hidden&&v.remote.failed?'重试':'加载外链图片'}</button>
    </div>
    <div class="wb-share-label">图片样式</div>
    <div class="wb-share-options wb-share-themes">
     {v.themeOptions.map(option=>{
      const half=option.id==='obsidian'||option.id==='workbench';
      return <button type="button" key={option.id} class={'wb-share-theme'+(half?' is-half':'')} aria-label={option.name} aria-pressed={option.id===v.theme.id}
       disabled={v.busy} onClick={act(()=>host.pick({theme:option}))}><ThemeThumb theme={option} half={half}/></button>;
     })}
    </div>
    <div class="wb-share-label">图片比例</div>
    <div class="wb-share-options">
     {formats.map(format=><button type="button" key={format.height} aria-pressed={format.height===v.height} disabled={v.busy}
      onClick={act(()=>host.pick({height:format.height}))}>{format.label}</button>)}
    </div>
    <div class="wb-share-label">正文字号</div>
    <div class="wb-share-options">
     {sizes.map(({label,scale})=><button type="button" key={scale} aria-pressed={scale===v.typeScale} disabled={v.busy}
      onClick={act(()=>host.pick({typeScale:scale}))}>{label}</button>)}
    </div>
    <label class="wb-share-field">
     <span class="wb-share-label">标题</span>
     <textarea ref={host.titleField} defaultValue={host.sourceTitle} placeholder="留空隐藏标题" disabled={v.busy} onInput={()=>host.edited()}/>
    </label>
    <div class="wb-share-help">回车换行，用 ==重点== 标出标题中的强调文字</div>
    <label class="wb-share-field">
     <span class="wb-share-label">署名</span>
     <input type="text" value={v.author} maxLength={MAX_SHARE_AUTHOR} placeholder="可选" disabled={v.busy} onInput={e=>host.authorInput(e.currentTarget.value)}/>
    </label>
    <div class="wb-share-author-bar" hidden={!current&&!saved}>
     <span class="wb-share-author-hint">{authorBar.hint}</span>
     <button type="button" class="wb-share-author-action" data-wb-share-author-action="true" disabled={v.busy||v.savingAuthor}
      onClick={act(host.saveAuthor)}>{authorBar.action}</button>
    </div>
    {host.reflectionPlaceholder&&<label class="wb-share-field">
     <span class="wb-share-label">一句感悟</span>
     <input type="text" ref={host.reflectionField} placeholder={host.reflectionPlaceholder} maxLength={120} data-wb-focus="share-reflection"
      disabled={v.busy} onInput={()=>host.edited()}/>
    </label>}
    {!!host.skipped&&<div class="wb-share-warning">{host.skipped+' 个嵌入未显示（受限、过大或格式不支持）'}</div>}
    <div class="wb-share-warning" hidden={v.stale||!v.diagramFailed}>{v.diagramFailed?v.diagramFailed+' 张 Mermaid 图未能绘制，已改为显示源码。':''}</div>
    <div class="wb-share-status" role="status">{v.status}</div>
   </div>
   <div class="wb-share-actions">
    {copyPrimary
     ?<>
      <button type="button" class="mod-cta" disabled={locked} onClick={act(host.copy)}>{copyLabel}</button>
      <button type="button" disabled={locked} onClick={act(host.saveAll)}>{saveLabel}</button>
      <button type="button" hidden={!v.shareable} disabled={locked} onClick={act(host.share)}>{shareLabel}</button>
      <button type="button" hidden={host.mobile} disabled={locked} onClick={act(host.download)}>{downloadLabel}</button>
     </>
     :<>
      <button type="button" class="mod-cta" disabled={locked} onClick={act(host.saveAll)}>{saveLabel}</button>
      <button type="button" hidden={!v.shareable} disabled={locked} onClick={act(host.share)}>{shareLabel}</button>
      <button type="button" hidden={!v.shareable||v.sharePages<2} disabled={locked} onClick={act(host.shareAll)}>分享全部</button>
      <button type="button" hidden={!host.copyable} disabled={locked} onClick={act(host.copy)}>{copyLabel}</button>
      <button type="button" hidden={host.mobile} disabled={locked} onClick={act(host.download)}>{downloadLabel}</button>
     </>}
   </div>
  </>;
}

class ShareModal extends Modal implements ShareHost {
  readonly view:ShareView;
  readonly titleField=createRef<HTMLTextAreaElement>();
  readonly reflectionField=createRef<HTMLInputElement>();
  private images=new Map<string,HTMLCanvasElement>();
  private unsubscribe?:()=>void;
  private cssChangeRef?:EventRef;
  private url='';
  private refreshTimer?:number;
  private closed=false;
  private detail?:Modal;
  private batch:File[]=[];
  private diagrams=new Map<string,HTMLCanvasElement>();
  private diagramKey='';
  private revision=0;
  private pixelBudget=0;
  private external:string[]=[];
  skipped=0;
  private sources:string[]=[];
  private canvas!:HTMLCanvasElement;
  private brush!:CanvasRenderingContext2D;
  private nav!:Navigator;

  constructor(
    private plugin:HomePlugin,
    private path:string,
    private source:ReturnType<typeof shareContent>,
    private recordSensitive=false,
    readonly reflectionPlaceholder?:string
  ){
    super(plugin.app);
    this.sources=source.blocks.flatMap(block=>block.kind==='mermaid'?[block.source]:[]);
    const savedStyle:unknown=plugin.app.loadLocalStorage(styleKey);
    const [initialObsidian,initialWorkbench]=resolveDynamicShareThemes(this.contentEl.ownerDocument);
    const initialOptions:readonly Theme[]=[initialObsidian,initialWorkbench,...themes];
    const initialTheme=savedStyle==='obsidian'?initialObsidian:savedStyle==='workbench'?initialWorkbench:preferredTheme(savedStyle);
    this.view={theme:initialTheme,themeOptions:initialOptions,height:formats[0].height,typeScale:1,pages:[],index:0,
     url:'',shareable:false,sharePages:0,stale:false,failed:false,diagramFailed:0,status:'',busy:false,savingAuthor:false,remote:{hidden:true},author:plugin.settings.shareAuthor};
  }

  onOpen(){
    this.modalEl.classList.add('wb-share-modal');
    this.titleEl.textContent=this.plugin.t('shareImage');
    this.titleEl.classList.add('wb-modal-title');
    this.contentEl.classList.add('wb-share');
    this.modalEl.addEventListener('keydown',this.onKey);
    this.unsubscribe=this.plugin.onRecordPrivacy(enabled=>{if(enabled&&(this.recordSensitive||this.plugin.workbench.isDaily(this.path)))this.close();});
    this.cssChangeRef=this.app.workspace?.on?.('css-change',this.onCssChange);
    this.syncHostTheme(false);
    render('正在排版…',this.contentEl);
    void this.load().catch(()=>{if(!this.closed)render('图片生成失败，请尝试分享较短的选区。',this.contentEl);});
  }
  onClose(){
    this.closed=true;this.detail?.close();window.clearTimeout(this.refreshTimer);this.unsubscribe?.();
    if(this.cssChangeRef)this.app.workspace?.offref?.(this.cssChangeRef);
    this.cssChangeRef=undefined;
    this.modalEl.removeEventListener('keydown',this.onKey);
    if(this.url)URL.revokeObjectURL(this.url);
    this.images.clear();render(null,this.contentEl);
  }
  private readonly onKey=(event:KeyboardEvent)=>{
    if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    const target=event.target as HTMLElement|null;
    if(target?.matches('input,textarea,select,[contenteditable="true"]'))return;
    if(this.view.pages.length<2)return;
    event.preventDefault();
    this.turn(event.key==='ArrowLeft'?-1:1);
  };

  get savedAuthor(){return this.plugin.settings.shareAuthor;}
  get sourceTitle(){return this.source.title;}
  get mobile(){return Platform.isMobile;}
  get copyable(){return !!this.nav.clipboard?.write&&typeof ClipboardItem!=='undefined';}
  readonly t=(key:MessageKey)=>this.plugin.t(key);

  private set(patch:Partial<ShareView>){Object.assign(this.view,patch);this.paint();}
  private paint(){if(!this.closed)render(<ShareDialog host={this}/>,this.contentEl);}

  private async load(){
    const links=new Set(this.source.blocks.flatMap(b=>b.image?[b.image]:[]));
    const external=externalImages(links);
    this.pixelBudget=12_000_000/Math.max(1,links.size);
    for(const link of links){
      if(this.closed)return;
      if(!/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(link)||/[:\\]|^\/\//.test(link))continue;
      try{
        const decoded=decodeURIComponent(link);
        if(!this.plugin.data.allowed(decoded.replace(/^\.\//,'')))continue;
        const target=this.app.metadataCache.getFirstLinkpathDest(decoded,this.path);
        if(!target||!this.plugin.data.allowed(target.path)||target.stat.size>imageByteLimit)continue;
        await this.decode(link,await this.app.vault.readBinary(target));
      }catch{continue;}
    }
    if(!this.closed)await this.build(links.size-external.length-this.images.size,external);
  }
  private readonly decode=async(link:string,bytes:ArrayBuffer)=>{
    const win=this.contentEl.ownerDocument.defaultView!;
    const url=URL.createObjectURL(new Blob([bytes]));
    try{
      const img=win.createEl('img');img.src=url;await img.decode();
      if(this.closed)return;
      const w=img.naturalWidth,h=img.naturalHeight;
      const scale=Math.min(1,1396/w,Math.sqrt(this.pixelBudget/(w*h)));
      const canvas=win.createEl('canvas');
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height);
      this.images.set(link,canvas);
    }finally{URL.revokeObjectURL(url);}
  };
  private build(skipped:number,external:string[]){
    const doc=this.contentEl.ownerDocument;
    this.skipped=skipped;this.external=external;
    this.canvas=doc.defaultView!.createEl('canvas');this.brush=this.canvas.getContext('2d')!;
    this.nav=doc.defaultView!.navigator;
    this.view.remote=external.length?{hidden:false,loading:false,failed:false,count:external.length}:{hidden:true};
    this.paint();
    return this.layout();
  }

  readonly bindPreview=(el:HTMLImageElement|null)=>{
    if(!el)return;
    let startX=0;
    const start=(e:TouchEvent)=>{startX=e.touches[0].clientX;};
    const end=(e:TouchEvent)=>{
      const delta=e.changedTouches[0].clientX-startX;
      if(Math.abs(delta)>50)this.turn(delta>0?-1:1);
    };
    el.addEventListener('touchstart',start,{passive:true});
    el.addEventListener('touchend',end);
    return ()=>{el.removeEventListener('touchstart',start);el.removeEventListener('touchend',end);};
  };
  private paintPage(target:HTMLCanvasElement,i:number){drawPage(target,this.view.theme,this.view.height,this.view.pages,i,this.view.author);}
  private exportPage(out:HTMLCanvasElement,i:number,previewFile:File){
    if(i===this.view.index)return previewFile;
    this.paintPage(out,i);
    return png(out);
  }

  readonly turn=(step:number)=>{
    const v=this.view;
    if(!v.file||v.busy||v.index+step<0||v.index+step>=v.pages.length)return;
    v.index+=step;this.refresh();
  };
  readonly zoom=()=>{
    const v=this.view;
    if(!v.file)return;
    const detail=this.detail=new Modal(this.app);
    detail.onClose=()=>{this.detail=undefined;render(null,detail.contentEl);};
    detail.modalEl.classList.add('wb-share-detail');
    detail.titleEl.textContent=v.theme.name+' · '+(v.index+1)+' / '+v.pages.length;
    render(<img alt={previewAlt} src={this.url} onClick={()=>detail.close()}/>,detail.contentEl);
    detail.open();
  };
  readonly edited=()=>{
    window.clearTimeout(this.refreshTimer);
    this.revision++;this.view.file=undefined;this.batch=[];
    this.paint();
    this.refreshTimer=window.setTimeout(()=>{void this.layout();},180);
  };
  readonly authorInput=(value:string)=>{
    this.view.author=value;
    window.clearTimeout(this.refreshTimer);
    this.revision++;this.view.file=undefined;this.batch=[];
    this.paint();
    if(this.view.pages.length){
      this.refreshTimer=window.setTimeout(()=>{this.refresh();},120);
    }else{
      this.refreshTimer=window.setTimeout(()=>{void this.layout();},180);
    }
  };
  readonly pick=({theme,height,typeScale}:{theme?:Theme;height?:number;typeScale?:number})=>{
    const v=this.view;
    if(theme)v.theme=theme;
    if(height!==undefined)v.height=height;
    if(typeScale!==undefined)v.typeScale=typeScale;
    void this.layout();
    if(theme)this.app.saveLocalStorage(styleKey,theme.id);
  };
  readonly saveAuthor=()=>{
    const saved=this.plugin.settings.shareAuthor,current=normalizeShareAuthor(this.view.author);
    if(current&&current!==saved)void this.saveDefaultAuthor(current,this.plugin.t('shareAuthorDefaultSaved'));
    else if(saved)void this.saveDefaultAuthor('',this.plugin.t('shareAuthorDefaultCleared'));
  };
  private async saveDefaultAuthor(next:string,savedText:string){
    const v=this.view;
    if(v.busy||v.savingAuthor)return;
    v.savingAuthor=true;this.paint();
    const previous=this.plugin.settings.shareAuthor;
    this.plugin.settings.shareAuthor=next;
    try{
      await this.plugin.save();
      if(this.closed)return;
      if(next&&v.author!==next){v.author=next;void this.layout();}
      this.set({status:savedText});
    }catch{
      if(this.plugin.settings.shareAuthor===next)this.plugin.settings.shareAuthor=previous;
      this.set({status:this.plugin.t('settingsSaveFailed')});
    }finally{
      v.savingAuthor=false;this.paint();
    }
  }
  readonly loadExternal=async()=>{
    const v=this.view,remote=v.remote;
    if(v.busy||remote.hidden)return;
    v.busy=true;v.remote={hidden:false,loading:true,failed:remote.failed,count:remote.count};
    this.paint();
    try{
      const missing=()=>this.external.filter(link=>!this.images.has(link));
      await loadExternalImages(missing(),this.decode,()=>this.closed);
      if(this.closed)return;
      const failed=missing().length;
      this.view.remote=failed?{hidden:false,loading:false,failed:true,count:failed}:{hidden:true};
      await this.layout();
    }finally{
      v.busy=false;this.paint();
    }
  };
  readonly saveAll=async()=>{
    const v=this.view,previewFile=v.file;
    if(v.busy||!previewFile)return;
    v.busy=true;this.paint();
    const doc=this.contentEl.ownerDocument;
    const stamp=Date.now(),out=doc.defaultView!.createEl('canvas');
    let saved=0,last='';
    try{
      for(let i=0;i<v.pages.length;i++){
        if(this.closed)return;
        this.set({status:'正在保存 '+(i+1)+' / '+v.pages.length});
        const blob=this.exportPage(out,i,previewFile);
        const bytes=await blob.arrayBuffer();
        if(this.closed||!this.plugin.data.allowed(this.path))return;
        last=await this.app.fileManager.getAvailablePathForAttachment('Note-'+stamp+'-'+String(i+1).padStart(3,'0')+'.png',this.path);
        if(this.closed)return;
        await this.plugin.data.createBinary(last,bytes);saved++;
      }
      this.set({status:'已保存 '+saved+' 张到 '+(last.slice(0,last.lastIndexOf('/')+1)||'库根目录')});
    }catch{this.set({status:'已保存 '+saved+' 张，第 '+(saved+1)+' 张失败。请检查附件目录和可用空间。'});}
    finally{out.width=0;v.busy=false;this.paint();}
  };
  readonly share=async()=>{
    const file=this.view.file;
    if(!file)return;
    try{await this.nav.share({files:[file]});}
    catch(error){if((error as Error).name!=='AbortError')this.set({status:'系统分享不可用，请保存到附件。'});}
  };
  readonly shareAll=async()=>{
    const v=this.view,previewFile=v.file;
    if(v.busy||!previewFile)return;
    v.busy=true;this.paint();
    const out=this.contentEl.ownerDocument.defaultView!.createEl('canvas');
    try{
      if(!this.batch.length){
        let bytes=0;
        for(let i=0;i<v.pages.length;i++){
          if(this.closed)return;
          this.set({status:'正在准备 '+(i+1)+' / '+v.pages.length});
          const blob=this.exportPage(out,i,previewFile);
          await new Promise<void>(resolve=>window.setTimeout(resolve,0));
          if(this.closed)return;
          bytes+=blob.size;
          if(bytes>48_000_000)throw Error('size');
          this.batch.push(new File([blob],pageName(i),{type:'image/png'}));
        }
        if(!this.nav.canShare({files:this.batch}))throw Error('unsupported');
        if(!this.nav.userActivation?.isActive){
          this.set({status:'已准备好 '+this.batch.length+' 张，再点一次「分享全部」打开系统分享。'});return;
        }
      }
      if(!this.closed)await this.nav.share({files:this.batch});
      this.set({status:'已交给系统分享'});this.batch=[];
    }catch(error){
      this.batch=[];
      this.set({status:(error as Error).name==='AbortError'?'已取消分享':'无法一次分享整组图片，请保存到附件或单张分享。'});
    }finally{out.width=0;v.busy=false;this.paint();}
  };
  readonly copy=async()=>{
    const file=this.view.file;
    if(!file)return;
    try{await this.nav.clipboard.write([new ClipboardItem({'image/png':file})]);this.set({status:this.view.pages.length<=1?'已复制图片':'已复制此张图片'});}
    catch{this.set({status:'复制失败，请保存到附件。'});}
  };
  readonly download=()=>{
    const file=this.view.file;
    if(!file)return;
    const now=this.plugin.capture?.environment?.now?.()??new Date();
    const title=this.titleField.current?.value??this.source.title;
    const a=this.contentEl.ownerDocument.defaultView!.createEl('a');
    a.href=this.url;a.download=downloadName(title,now,this.view.index);a.click();
  };

  private refresh(){
    window.clearTimeout(this.refreshTimer);
    const v=this.view;
    v.file=undefined;v.failed=false;
    v.status=v.pages.length?'PNG · '+WIDTH+' × '+v.height+(Platform.isMobile?' · 可长按预览图':''):'没有可分享的内容';
    if(v.pages.length){
      try{
        this.paintPage(this.canvas,v.index);
        const blob=png(this.canvas);
        if(this.url)URL.revokeObjectURL(this.url);
        v.file=new File([blob],pageName(v.index),{type:'image/png'});
        v.shareable=!!this.nav.share&&!!this.nav.canShare?.({files:[v.file]});
        v.sharePages=v.pages.length;
        this.url=v.url=URL.createObjectURL(v.file);
      }catch{v.failed=true;v.status='图片生成失败，请缩短选区。';}
    }
    this.paint();
  }
  private readonly onCssChange=()=>{
    this.syncHostTheme(true);
  };
  private syncHostTheme(relayout:boolean){
    if(this.closed)return;
    const prevKey=themeRenderKey(this.view.themeOptions[0])+'#'+themeRenderKey(this.view.themeOptions[1]);
    const [nextObsidian,nextWorkbench]=resolveDynamicShareThemes(this.contentEl.ownerDocument);
    const nextKey=themeRenderKey(nextObsidian)+'#'+themeRenderKey(nextWorkbench);
    if(prevKey===nextKey)return;
    this.view.themeOptions=[nextObsidian,nextWorkbench,...themes];
    if(this.view.theme.id==='obsidian'||this.view.theme.id==='workbench'){
      this.view.theme=this.view.theme.id==='obsidian'?nextObsidian:nextWorkbench;
      if(relayout&&this.brush){
        void this.layout();
        return;
      }
    }
    if(relayout&&this.brush)this.paint();
  }
  private async layout(){
    window.clearTimeout(this.refreshTimer);
    const v=this.view,current=++this.revision;
    this.batch=[];
    const nextDiagramKey=themeRenderKey(v.theme);
    if(this.sources.length&&this.diagramKey!==nextDiagramKey){
      Object.assign(v,{file:undefined,stale:true,status:'正在绘制 Mermaid 图…'});
      this.paint();
      const cancelled=()=>this.closed||current!==this.revision;
      const rendered=await renderDiagrams(this.sources,v.theme,this.contentEl.ownerDocument,this.app,this.path,cancelled);
      if(cancelled())return;
      this.diagrams=rendered;this.diagramKey=nextDiagramKey;
    }
    const reflection=this.reflectionField.current?.value.trim();
    const blocks=reflection?[...this.source.blocks,{kind:'quote' as const,runs:[{text:reflection}]}]:this.source.blocks;
    v.diagramFailed=this.sources.filter(source=>!this.diagrams.has(source)).length;v.stale=false;
    v.pages=paginate(this.titleField.current!.value,blocks,v.theme,v.height,(font,text)=>{this.brush.font=font;return this.brush.measureText(text).width;},this.images,
     {typeScale:v.typeScale,diagrams:this.diagrams,annotation:this.source.annotation,headerLabel:this.source.headerLabel});
    v.index=Math.min(v.index,Math.max(0,v.pages.length-1));this.refresh();
  }
}
