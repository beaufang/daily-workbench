import { MarkdownView, Modal, Notice, Platform, TFile } from 'obsidian';
import type HomePlugin from '../../main';
import { preferredTheme, themes } from '../../share/art';
import type { CustomShareSpec } from '../../share/cards';
import { shareContent, type ShareOptions } from '../../share/content';
import { externalImages, imageByteLimit, loadExternalImages } from '../../share/images';
import { renderDiagrams } from '../../share/diagram';
import { paginate, formats, WIDTH } from '../../share/layout';
import { drawPage, png, specimen } from '../../share/render';
import { MAX_SHARE_AUTHOR, normalizeShareAuthor } from '../../settings';
import { button, icon, node } from '../dom';

const styleKey='daily-workbench:share-style';

export function registerShare(plugin:HomePlugin){
 const {workspace}=plugin.app;
 const valid=(file:TFile)=>file.extension.toLowerCase()==='md'&&plugin.data.allowed(file.path);
 let articleButton:HTMLButtonElement|undefined;
 const syncArticleButton=()=>{
  const view=workspace.getActiveViewOfType(MarkdownView);
  const visible=view?.file&&valid(view.file)&&(Platform.isMobile||view.containerEl.closest('.is-mobile'));
  if(visible&&articleButton?.parentElement===view.containerEl)return;
  articleButton?.remove();articleButton=undefined;
  if(!view||!visible)return;
  const label=plugin.t('shareArticle');
  articleButton=button(view.containerEl,'',()=>{
   const file=view.file;
   if(file&&valid(file))openShare(plugin,file.path,view.getViewData(),{title:file.basename});
  },'wb-share-article');
  icon(articleButton,'image');
  node('span',articleButton,'',label);
  articleButton.ariaLabel=label;
  view.contentEl.before(articleButton);
 };
 plugin.register(()=>articleButton?.remove());
 workspace.onLayoutReady(syncArticleButton);
 plugin.registerEvent(workspace.on('file-open',syncArticleButton));
 plugin.registerEvent(workspace.on('active-leaf-change',syncArticleButton));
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

class ShareModal extends Modal{
 private images=new Map<string,HTMLCanvasElement>();
 private unsubscribe?:()=>void;
 private url='';
 private refreshTimer?:number;
 private closed=false;
 private busy=false;
 private detail?:Modal;

 constructor(
  private plugin:HomePlugin,
  private path:string,
  private source:ReturnType<typeof shareContent>,
  private recordSensitive=false,
  private reflectionPlaceholder?:string
 ){
  super(plugin.app);
 }
 onOpen(){
  this.modalEl.classList.add('wb-share-modal');
  this.titleEl.textContent=this.plugin.t('shareImage');
  this.titleEl.classList.add('wb-modal-title');
  this.contentEl.classList.add('wb-share');
  this.unsubscribe=this.plugin.onRecordPrivacy(enabled=>{if(enabled&&(this.recordSensitive||this.plugin.workbench.isDaily(this.path)))this.close();});
  this.contentEl.textContent='正在排版…';
  void this.load().catch(()=>{this.contentEl.textContent='图片生成失败，请尝试分享较短的选区。';});
 }
 onClose(){
  this.closed=true;this.detail?.close();window.clearTimeout(this.refreshTimer);this.unsubscribe?.();
  if(this.url)URL.revokeObjectURL(this.url);
  this.images.clear();this.contentEl.empty();
 }
 private async load(){
  const links=new Set(this.source.blocks.flatMap(b=>b.image?[b.image]:[]));
  const external=externalImages(links);
  const pixelBudget=12_000_000/Math.max(1,links.size);
  const decode=async(link:string,bytes:ArrayBuffer)=>{
   const win=this.contentEl.ownerDocument.defaultView!;
   const url=URL.createObjectURL(new Blob([bytes]));
   try{
    const img=win.createEl('img');img.src=url;await img.decode();
    if(this.closed)return;
    const w=img.naturalWidth,h=img.naturalHeight;
    const scale=Math.min(1,1396/w,1500/h,Math.sqrt(pixelBudget/(w*h)));
    const canvas=win.createEl('canvas');
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height);
    this.images.set(link,canvas);
   }finally{URL.revokeObjectURL(url);}
  };
  for(const link of links){
   if(this.closed)return;
   if(!/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(link)||/[:\\]|^\/\//.test(link))continue;
   try{
    const decoded=decodeURIComponent(link);
    if(!this.plugin.data.allowed(decoded.replace(/^\.\//,'')))continue;
    const target=this.app.metadataCache.getFirstLinkpathDest(decoded,this.path);
    if(!target||!this.plugin.data.allowed(target.path)||target.stat.size>imageByteLimit)continue;
    await decode(link,await this.app.vault.readBinary(target));
   }catch{continue;}
  }
  if(!this.closed)await this.build(links.size-external.length-this.images.size,external,decode);
 }
 private build(skipped:number,external:string[],decode:(link:string,bytes:ArrayBuffer)=>Promise<void>){
  const root=this.contentEl,doc=root.ownerDocument;
  root.empty();
  const stage=node('div',root,'wb-share-stage');
  const preview=node('img',stage,'wb-share-preview');
  preview.alt='分享图片预览';
  const zoom=button(stage,'',()=>{
   if(!file)return;
   const detail=this.detail=new Modal(this.app);
   detail.onClose=()=>{this.detail=undefined;detail.contentEl.empty();};
   detail.modalEl.classList.add('wb-share-detail');
   detail.titleEl.textContent=theme.name+' · '+count.textContent;
   const large=node('img',detail.contentEl);
   large.alt=preview.alt;large.src=this.url;
   large.addEventListener('click',()=>detail.close());
   detail.open();
  },'wb-share-zoom');
  icon(zoom,'zoom-in');zoom.ariaLabel='放大预览';
  preview.addEventListener('click',()=>{if(!Platform.isMobile)zoom.click();});
  const pager=node('div',stage,'wb-share-pager');
  const panel=node('div',root,'wb-share-panel');
  const canvas=doc.defaultView!.createEl('canvas'),brush=canvas.getContext('2d')!;
  let theme=preferredTheme(this.app.loadLocalStorage(styleKey)),height=formats[0].height,index=0,pages:ReturnType<typeof paginate>=[],file:File|undefined;
  const prev=button(pager,'',()=>turn(-1));icon(prev,'chevron-left');prev.ariaLabel='上一张';
  const count=node('span',pager);
  const next=button(pager,'',()=>turn(1));icon(next,'chevron-right');next.ariaLabel='下一张';
  let startX=0;
  preview.addEventListener('touchstart',e=>{startX=e.touches[0].clientX;},{passive:true});
  preview.addEventListener('touchend',e=>{
   const delta=e.changedTouches[0].clientX-startX;
   if(Math.abs(delta)>50)turn(delta>0?-1:1);
  });
  const turn=(step:number)=>{
   if(!file||this.busy||index+step<0||index+step>=pages.length)return;
   index+=step;refresh();
  };
  const group=(label:string)=>{
   node('div',panel,'wb-share-label',label);
   return node('div',panel,'wb-share-options');
  };
  const remote=node('div',panel,'wb-share-remote');
  remote.hidden=!external.length;
  const hint=node('span',remote,'',external.length+' 张外链图片未加载。加载会访问图片所在网站。');
  hint.setAttribute('role','status');
  const load=button(remote,'加载外链图片',async()=>{
   if(this.busy)return;
   this.busy=true;controls();
   hint.textContent='正在加载外链图片…';
   try{
    const missing=()=>external.filter(link=>!this.images.has(link));
    await loadExternalImages(missing(),decode,()=>this.closed);
    if(this.closed)return;
    const failed=missing().length;
    remote.hidden=!failed;
    hint.textContent=failed+' 张外链图片未加载，请检查网络、代理或图片权限。';
    load.textContent='重试';
    await layout();
   }finally{this.busy=false;controls();}
  },'wb-share-load');
  const presets=group('图片样式');
  presets.classList.add('wb-share-themes');
  const choices=themes.map(option=>{
   const b=button(presets,'',()=>{
    theme=option;
    void layout();
    this.app.saveLocalStorage(styleKey,option.id);
   },'wb-share-theme');
   b.ariaLabel=option.name;
   const thumb=node('canvas',b);thumb.width=400;thumb.height=200;
   thumb.textContent=option.name;
   specimen(thumb.getContext('2d')!,option);
   return b;
  });
  const ratiosGroup=group('图片比例');
  const ratios=formats.map(format=>button(ratiosGroup,format.label,()=>{height=format.height;void layout();}));
  const sizeGroup=group('正文字号');
  const sizes=[{label:'紧凑',scale:.88},{label:'标准',scale:1},{label:'大字',scale:1.16}];
  let typeScale=1;
  const sizeButtons=sizes.map(({label,scale})=>button(sizeGroup,label,()=>{typeScale=scale;void layout();}));
  const field=(label:string,value:string,hint:string,multi=false)=>{
   const line=node('label',panel,'wb-share-field');
   node('span',line,'wb-share-label',label);
   const input=multi?node('textarea',line):node('input',line);
   if(input.instanceOf(HTMLInputElement))input.type='text';
   input.placeholder=hint;input.value=value;
   input.addEventListener('input',()=>{
    window.clearTimeout(this.refreshTimer);
    revision++;file=undefined;batch=[];controls();
    this.refreshTimer=window.setTimeout(()=>{void layout();},180);
   });
   return input;
  };
  const title=field('标题',this.source.title,'留空隐藏标题',true);
  node('div',panel,'wb-share-help','回车换行，用 ==重点== 标出标题中的强调文字');
  const author=field('署名',this.plugin.settings.shareAuthor,'可选');
  author.maxLength=MAX_SHARE_AUTHOR;
  const authorBar=node('div',panel,'wb-share-author-bar');
  const authorHint=node('span',authorBar,'wb-share-author-hint');
  let savingAuthor=false;
  const saveDefaultAuthor=async(next:string,savedText:string)=>{
   if(this.busy||savingAuthor)return;
   savingAuthor=true;controls();
   const previous=this.plugin.settings.shareAuthor;
   this.plugin.settings.shareAuthor=next;
   try{
    await this.plugin.save();
    if(this.closed)return;
    if(next&&author.value!==next){author.value=next;void layout();}
    status.textContent=savedText;
    syncAuthorBar();
   }catch{
    if(this.plugin.settings.shareAuthor===next)this.plugin.settings.shareAuthor=previous;
    if(!this.closed)status.textContent=this.plugin.t('settingsSaveFailed');
   }finally{
    savingAuthor=false;
    if(!this.closed)controls();
   }
  };
  const authorAction=button(authorBar,'',()=>{
   const saved=this.plugin.settings.shareAuthor;
   const current=normalizeShareAuthor(author.value);
   if(current&&current!==saved)void saveDefaultAuthor(current,this.plugin.t('shareAuthorDefaultSaved'));
   else if(saved)void saveDefaultAuthor('',this.plugin.t('shareAuthorDefaultCleared'));
  },'wb-share-author-action');
  authorAction.dataset.wbShareAuthorAction='true';
  const syncAuthorBar=()=>{
   const saved=this.plugin.settings.shareAuthor;
   const current=normalizeShareAuthor(author.value);
   if(!current&&!saved){authorBar.hidden=true;return;}
   authorBar.hidden=false;
   if(current&&current!==saved){
    authorHint.textContent=saved?this.plugin.t('shareAuthorDefaultCurrent').replace('{name}',saved):'';
    authorAction.textContent=this.plugin.t('shareAuthorSetDefault');
   }else if(current&&current===saved){
    authorHint.textContent=this.plugin.t('shareAuthorDefaultActive');
    authorAction.textContent=this.plugin.t('shareAuthorClearDefault');
   }else{
    authorHint.textContent=this.plugin.t('shareAuthorDefaultCurrent').replace('{name}',saved);
    authorAction.textContent=this.plugin.t('shareAuthorClearDefault');
   }
  };
  author.addEventListener('input',syncAuthorBar);
  syncAuthorBar();
  const reflection=this.reflectionPlaceholder
   ?field('一句感悟','',this.reflectionPlaceholder,false)
   :undefined;
  if(reflection){
   reflection.maxLength=120;
   reflection.dataset.wbFocus='share-reflection';
  }
  const paint=(target:HTMLCanvasElement,i:number)=>drawPage(target,theme,height,pages,i,author.value);
  if(skipped)node('div',panel,'wb-share-warning',skipped+' 个嵌入未显示（受限、过大或格式不支持）');
  const exportPage=(out:HTMLCanvasElement,i:number,previewFile:File)=>{
   if(i===index)return previewFile;
   paint(out,i);
   return png(out);
  };
  const sources=this.source.blocks.flatMap(block=>block.kind==='mermaid'?[block.source]:[]);
  const warning=node('div',panel,'wb-share-warning');
  warning.hidden=true;
  const status=node('div',panel,'wb-share-status');status.setAttribute('role','status');
  const actions=node('div',root,'wb-share-actions');
  const nav=doc.defaultView!.navigator;
  const pageName=(i:number)=>'Note-'+String(i+1).padStart(3,'0')+'.png';
  const save=button(actions,'保存全部到附件',async()=>{
   if(this.busy||!file)return;
   this.busy=true;controls();
   const stamp=Date.now(),out=doc.defaultView!.createEl('canvas');
   let saved=0,last='';
   try{
    for(let i=0;i<pages.length;i++){
     if(this.closed)return;
     status.textContent='正在保存 '+(i+1)+' / '+pages.length;
     const blob=exportPage(out,i,file);
     const bytes=await blob.arrayBuffer();
     if(this.closed||!this.plugin.data.allowed(this.path))return;
     last=await this.app.fileManager.getAvailablePathForAttachment('Note-'+stamp+'-'+String(i+1).padStart(3,'0')+'.png',this.path);
     if(this.closed)return;
     await this.plugin.data.createBinary(last,bytes);saved++;
    }
    status.textContent='已保存 '+saved+' 张到 '+(last.slice(0,last.lastIndexOf('/')+1)||'库根目录');
   }catch{status.textContent='已保存 '+saved+' 张，第 '+(saved+1)+' 张失败。请检查附件目录和可用空间。';}
   finally{out.width=0;this.busy=false;controls();}
  },'mod-cta');
  const share=button(actions,'分享此张',async()=>{
   if(!file)return;
   try{await nav.share({files:[file]});}
   catch(error){if((error as Error).name!=='AbortError')status.textContent='系统分享不可用，请保存到附件。';}
  });
  let batch:File[]=[];
  const shareAll=button(actions,'分享全部',async()=>{
   if(this.busy||!file)return;
   this.busy=true;controls();
   const out=doc.defaultView!.createEl('canvas');
   try{
    if(!batch.length){
     let bytes=0;
     for(let i=0;i<pages.length;i++){
      if(this.closed)return;
      status.textContent='正在准备 '+(i+1)+' / '+pages.length;
      const blob=exportPage(out,i,file);
      await new Promise<void>(resolve=>window.setTimeout(resolve,0));
      if(this.closed)return;
      bytes+=blob.size;
      if(bytes>48_000_000)throw Error('size');
      batch.push(new File([blob],pageName(i),{type:'image/png'}));
     }
     if(!nav.canShare({files:batch}))throw Error('unsupported');
     if(!nav.userActivation?.isActive){
      status.textContent='已准备好 '+batch.length+' 张，再点一次「分享全部」打开系统分享。';return;
     }
    }
    if(!this.closed)await nav.share({files:batch});
    status.textContent='已交给系统分享';batch=[];
   }catch(error){
    batch=[];
    status.textContent=(error as Error).name==='AbortError'?'已取消分享':'无法一次分享整组图片，请保存到附件或单张分享。';
   }finally{out.width=0;this.busy=false;controls();}
  });
  const copy=button(actions,'复制此张',async()=>{
   if(!file)return;
   try{await nav.clipboard.write([new ClipboardItem({'image/png':file})]);status.textContent='已复制此张图片';}
   catch{status.textContent='复制失败，请保存到附件。';}
  });
  const download=button(actions,'下载此张',()=>{
   if(!file)return;
   const a=doc.defaultView!.createEl('a');a.href=this.url;a.download=file.name;a.click();
  });
  download.hidden=Platform.isMobile;
  copy.hidden=!nav.clipboard?.write||typeof ClipboardItem==='undefined';
  const controls=()=>{
   for(const b of [...choices,...ratios,...sizeButtons,title,author,...(reflection?[reflection]:[]),load])b.disabled=this.busy;
   authorAction.disabled=this.busy||savingAuthor;
   prev.disabled=this.busy||!file||!index;next.disabled=this.busy||!file||index+1>=pages.length;
   for(const b of [share,shareAll,save,copy,download,zoom])b.disabled=this.busy||!file;
   if(file||!this.url){
    share.hidden=!file||!nav.share||!nav.canShare?.({files:[file]});
    shareAll.hidden=share.hidden||pages.length<2;
   }
  };
  let diagrams=new Map<string,HTMLCanvasElement>(),diagramKey='',revision=0;
  const refresh=()=>{
   window.clearTimeout(this.refreshTimer);
   file=undefined;controls();
   count.textContent=pages.length?(index+1)+' / '+pages.length:'—';
   pager.hidden=pages.length<2;
   preview.hidden=!pages.length;
   status.textContent=pages.length?'PNG · '+WIDTH+' × '+height+(Platform.isMobile?' · 可长按预览图':''):'没有可分享的内容';
   if(!pages.length)return;
   try{
    paint(canvas,index);
    const blob=png(canvas);
    if(this.url)URL.revokeObjectURL(this.url);
    file=new File([blob],pageName(index),{type:'image/png'});
    this.url=URL.createObjectURL(file);preview.src=this.url;controls();
   }catch{
    preview.hidden=true;status.textContent='图片生成失败，请缩短选区。';
   }
  };
  const layout=async()=>{
   window.clearTimeout(this.refreshTimer);
   const current=++revision;
   batch=[];
   choices.forEach((b,i)=>b.setAttribute('aria-pressed',String(themes[i]===theme)));
   ratios.forEach((b,i)=>b.setAttribute('aria-pressed',String(formats[i].height===height)));
   sizeButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(sizes[i].scale===typeScale)));
   const active=theme;
   const paletteKey=active.id;
   if(sources.length&&diagramKey!==paletteKey){
    file=undefined;controls();
    preview.hidden=true;count.textContent='—';warning.hidden=true;
    status.textContent='正在绘制 Mermaid 图…';
    const cancelled=()=>this.closed||current!==revision;
    const rendered=await renderDiagrams(sources,active,doc,this.app,this.path,cancelled);
    if(cancelled())return;
    diagrams=rendered;diagramKey=paletteKey;
   }
   const failed=sources.filter(source=>!diagrams.has(source)).length;
   warning.hidden=!failed;
   warning.textContent=failed?failed+' 张 Mermaid 图未能绘制，已改为显示源码。':'';
   const blocks=reflection?.value.trim()
    ?[...this.source.blocks,{kind:'quote' as const,runs:[{text:reflection.value.trim()}]}]
    :this.source.blocks;
   pages=paginate(title.value,blocks,active,height,(font,text)=>{
    brush.font=font;return brush.measureText(text).width;
   },this.images,{typeScale,diagrams,annotation:this.source.annotation,headerLabel:this.source.headerLabel});
   index=0;refresh();
  };
  return layout();
 }
}
