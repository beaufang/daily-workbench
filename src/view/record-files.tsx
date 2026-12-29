import { Notice, setTooltip, type App } from 'obsidian';
import { embedAttachment, isImagePath, type CaptureService } from '../capture-service';
import { render } from 'preact';
import { Icon } from './modal';
import { errorText } from './dom';
export async function saveRecordFiles(host: { capture: CaptureService }, files: File[],sourcePath?:string): Promise<string | undefined> {
  const embeds: string[] = [];
  const failed: string[] = [];
  let reason = '';
  for (const file of files) {
    try {
      embeds.push(embedAttachment(await host.capture.saveAttachment(file,sourcePath)));
    } catch (error) {
      failed.push(file.name || '附件');
      reason = errorText(error);
    }
  }
  if (failed.length) new Notice('附件未保存：' + failed.join('、') + '（' + reason + '）');
  if (!embeds.length) return undefined;
  return embeds.join('\n');
}

interface AttachmentChip {path:string;name:string;thumbnail?:string}
function attachmentChip(app:App,path:string):AttachmentChip{
 const file=app.vault.getFileByPath(path);
 const name=file?.name??path.split('/').pop()??path;
 return {path,name,thumbnail:file&&isImagePath(path)?app.vault.getResourcePath(file):undefined};
}
export function renderAttachmentChips(container:HTMLElement,paths:string[],app:App,onRemove:(path:string)=>void){
 render(paths.map(path=>{
  const chip=attachmentChip(app,path);
  return <span key={path} class="wb-attachment-chip" role="listitem">
   {chip.thumbnail?<img class="wb-attachment-thumb" src={chip.thumbnail} alt="" draggable={false} loading="lazy"/>:<Icon name="paperclip"/>}
   <span class="wb-attachment-name" ref={el=>{if(el)setTooltip(el,chip.name);}}>{chip.name}</span>
   <button type="button" class="wb-attachment-remove" aria-label={'移除附件 '+chip.name} aria-description="仅移除正文引用"
    onMouseDown={event=>event.preventDefault()} onClick={()=>onRemove(path)}><Icon name="x"/></button>
  </span>;
 }),container);
}
