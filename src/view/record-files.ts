import { Notice, setTooltip, type App } from 'obsidian';
import { embedAttachment, isImagePath, type CaptureService } from '../capture-service';
import { button, errorText, icon, node } from './dom';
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
 container.replaceChildren();
 for(const path of paths){
  const chip=attachmentChip(app,path);
  const item=node('span',container,'wb-attachment-chip');item.setAttribute('role','listitem');
  if(chip.thumbnail){const image=node('img',item,'wb-attachment-thumb');image.src=chip.thumbnail;image.alt='';image.draggable=false;image.loading='lazy';}
  else icon(item,'paperclip');
  setTooltip(node('span',item,'wb-attachment-name',chip.name),chip.name);
  const remove=button(item,'',()=>onRemove(path),'wb-attachment-remove');icon(remove,'x');
  remove.setAttribute('aria-label','移除附件 '+chip.name);remove.setAttribute('aria-description','仅移除正文引用');
  remove.addEventListener('mousedown',event=>event.preventDefault());
 }
}
