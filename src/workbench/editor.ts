import { MarkdownView, Notice, type Editor } from 'obsidian';
import { splitRawLines } from '../markdown';
import type HomePlugin from '../main';

export function registerWorkbenchIds(plugin:HomePlugin){
 const editors=new Map<Editor,number>();const files=new Map<string,number>();let closed=false;
 const daily=(path:string)=>plugin.data.allowed(path)&&plugin.workbench.isDaily(path);
 const supplement=async(editor:Editor,path:string,current:()=>string|undefined)=>{
  if(closed||!daily(path)||current()!==path)return 0;const before=editor.getValue();const changes=await plugin.workbench.missingIds(path,before);
  if(closed||current()!==path||before!==editor.getValue())return 0;
  if(changes.length){const selections=editor.listSelections();editor.transaction({changes:changes.map(change=>({from:{line:change.line,ch:change.ch},text:change.text}))},'workbench-id');const position=(point:{line:number;ch:number})=>({line:point.line,ch:point.ch+changes.filter(change=>change.line===point.line&&change.ch<point.ch).reduce((sum,change)=>sum+change.text.length,0)});editor.setSelections(selections.map(selection=>({anchor:position(selection.anchor),head:position(selection.head)})));}return changes.length;
 };
 const scheduleEditor=(editor:Editor,path:string,current:()=>string|undefined)=>{if(!daily(path))return;const old=editors.get(editor);if(old!==undefined)window.clearTimeout(old);const timer=window.setTimeout(()=>{if(editors.get(editor)===timer)editors.delete(editor);void supplement(editor,path,current).catch(()=>{});},900);editors.set(editor,timer);};
 plugin.registerEvent(plugin.app.workspace.on('editor-change',(editor,info)=>{if(info.file)scheduleEditor(editor,info.file.path,()=>info.file?.path);}));
 const scheduleFile=(path:string)=>{if(!daily(path))return;const old=files.get(path);if(old!==undefined)window.clearTimeout(old);const timer=window.setTimeout(()=>{
  if(files.get(path)===timer)files.delete(path);if(closed)return;
  const views=plugin.app.workspace.getLeavesOfType('markdown').map(leaf=>leaf.view).filter((view):view is MarkdownView=>view instanceof MarkdownView&&view.file?.path===path);
  if(views.length){const view=views[0];void supplement(view.editor,path,()=>view.file?.path).catch(()=>{});return;}
  void (async()=>{const before=await plugin.data.read(path);const changes=await plugin.workbench.missingIds(path,before);if(!changes.length||closed)return;
   await plugin.data.process(path,current=>{if(current!==before)throw Error('Source changed');const lines=splitRawLines(current);for(const change of [...changes].reverse())lines[change.line]=lines[change.line].slice(0,change.ch)+change.text+lines[change.line].slice(change.ch);return lines.join('');});plugin.refresh(path);
  })().catch(()=>{});
 },900);files.set(path,timer);};
 plugin.registerEvent(plugin.app.vault.on('modify',file=>scheduleFile(file.path)));
 plugin.registerEvent(plugin.app.vault.on('create',file=>scheduleFile(file.path)));
 plugin.registerEvent(plugin.app.vault.on('rename',file=>scheduleFile(file.path)));
 plugin.addCommand({id:'assign-current-task-ids',name:'为当前日记补充任务 ID',editorCallback:(editor,view)=>{if(!view.file||!daily(view.file.path)){new Notice('请在已允许的日记中使用');return;}void supplement(editor,view.file.path,()=>view.file?.path).then(count=>new Notice(count?'已补充 '+count+' 个任务 ID':'没有需要补充 ID 的清单任务')).catch(()=>new Notice('无法补充 ID，请检查来源、章节或重复 ID'));}});
 plugin.register(()=>{closed=true;for(const timer of editors.values())window.clearTimeout(timer);for(const timer of files.values())window.clearTimeout(timer);editors.clear();files.clear();});
}
