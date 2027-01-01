import type { HomeDataService } from '../data-service';
import type { RecordService } from '../record-service';
import type { HomeSettings, OnboardingSandboxState, SandboxFileRecord } from '../settings';
import { normalizePath, SourceError } from '../source';

export const SANDBOX_DEFAULT_FOLDER='Daily Workbench 示例';
export const SANDBOX_MARKER='daily-workbench-onboarding-v1';
export const SANDBOX_PROP='wb-sample';
export const SANDBOX_ARTICLE_NAME='精读示范 · 把一天过成一条线.md';
export const SANDBOX_GOAL_NAME='示例目标 · 每天阅读 20 分钟.md';
export const SANDBOX_QUOTE='好工具不会抢走你的注意力，而是让散落的想法顺着同一天流成一条线。';

export function hashSandboxText(text:string):string {
 const normalized=text.replace(/\r\n|\r/g,'\n');
 let hash=0x811c9dc5;
 for(let i=0;i<normalized.length;i++){
  hash^=normalized.charCodeAt(i);
  hash=Math.imul(hash,0x01000193);
 }
 return (hash>>>0).toString(16).padStart(8,'0')+':'+normalized.length;
}

export interface SandboxCreateResult {
 state:OnboardingSandboxState;
 articlePath:string;
 goalPath:string;
}

export interface SandboxCleanupResult {
 deleted:string[];
 preserved:{path:string;reason:'modified'}[];
 missing:string[];
 annotationRemoved:boolean;
}

export async function createOnboardingSandbox(deps:{
 data:HomeDataService;
 records:Pick<RecordService,'annotateNote'>;
 settings:HomeSettings;
 today:string;
 folder?:string;
}):Promise<SandboxCreateResult> {
 const folder=normalizePath(deps.folder?.trim()||SANDBOX_DEFAULT_FOLDER);
 if(!folder||!deps.data.allowed(folder))throw new SourceError('forbidden');
 const articlePath=folder+'/'+SANDBOX_ARTICLE_NAME;
 const goalPath=folder+'/'+SANDBOX_GOAL_NAME;
 if(!deps.data.allowed(articlePath)||!deps.data.allowed(goalPath))throw new SourceError('forbidden');
 if(await deps.data.stat(articlePath)||await deps.data.stat(goalPath)){
  throw new Error('示例目录中已存在同名文件，请先清理或手动检查后重试。');
 }
 const segments=folder.split('/');
 for(let i=1;i<=segments.length;i++){
  const dir=segments.slice(0,i).join('/');
  if(!deps.data.allowed(dir))throw new SourceError('forbidden');
  if(!await deps.data.stat(dir))await deps.data.mkdir(dir);
 }
 const articleContent=[
  '---',
  `${SANDBOX_PROP}: ${SANDBOX_MARKER}`,
  `created: ${deps.today}`,
  'wb-status: unread',
  '---',
  '# 把一天过成一条线',
  '',
  '## 为什么把记录和任务放在一起',
  `${SANDBOX_QUOTE}`,
  '',
  '读完这一小段后，可以在右侧跟读伴侣侧栏中查看这段无污染离岸批注，也可以点击「标为已消化」或「分享批注图」体验完整闭环。',
  '',
 ].join('\n');
 const goalContent=[
  '---',
  `${SANDBOX_PROP}: ${SANDBOX_MARKER}`,
  'type: long-term-goal',
  'status: active',
  `created: ${deps.today}`,
  'checkin: true',
  'metric: 时长',
  'unit: 分钟',
  '---',
  '## 打卡',
  `- ${deps.today} 08:30 [时长:: 20 分钟] 体验示例打卡`,
  '',
  '## 任务',
  `- [ ] 阅读一页示范文章并留下一条批注 ⏳ ${deps.today} <!-- wb:focus -->`,
  '',
 ].join('\n');

 await deps.data.create(articlePath,articleContent);
 try{
  await deps.data.create(goalPath,goalContent);
 }catch(error){
  await deps.data.trash?.(articlePath).catch(()=>undefined);
  throw error;
 }
 const files:SandboxFileRecord[]=[
  {path:articlePath,hash:hashSandboxText(articleContent),marker:SANDBOX_MARKER},
  {path:goalPath,hash:hashSandboxText(goalContent),marker:SANDBOX_MARKER},
 ];
 if(!deps.settings.linkedGoalPaths.includes(goalPath)){
  deps.settings.linkedGoalPaths=[...deps.settings.linkedGoalPaths,goalPath];
 }
 let annotationPath:string|undefined;
 let annotationVersion:string|undefined;
 try{
  const created=await deps.records.annotateNote({
   notePath:articlePath,
   heading:'为什么把记录和任务放在一起',
   quote:SANDBOX_QUOTE,
   comment:'这是首日体验示例批注，原文文件保持零改动。',
   kind:'quote',
  });
  annotationPath=created.row.path;
  annotationVersion=created.row.version;
 }catch{
  annotationPath=undefined;
  annotationVersion=undefined;
 }
 return {
  state:{
   folder,
   files,
   goalPath,
   ...(annotationPath&&annotationVersion?{annotationPath,annotationVersion}:{}),
  },
  articlePath,
  goalPath,
 };
}

export async function cleanupOnboardingSandbox(deps:{
 data:HomeDataService;
 records:Pick<RecordService,'reload'|'remove'>;
 settings:HomeSettings;
 state:OnboardingSandboxState;
}):Promise<SandboxCleanupResult> {
 const deleted:string[]=[];
 const preserved:{path:string;reason:'modified'}[]=[];
 const missing:string[]=[];
 const folderPrefix=deps.state.folder+'/';
 for(const item of deps.state.files){
  const normalized=normalizePath(item.path);
  if(!normalized||!normalized.startsWith(folderPrefix)||!deps.data.allowed(normalized)){
   preserved.push({path:item.path,reason:'modified'});
   continue;
  }
  const stat=await deps.data.stat(normalized).catch(()=>null);
  if(!stat||stat.folder){
   missing.push(normalized);
   continue;
  }
  deps.data.invalidateContent(normalized);
  const current=await deps.data.read(normalized).catch(()=>null);
  if(current===null||!current.includes(item.marker)||hashSandboxText(current)!==item.hash){
   preserved.push({path:normalized,reason:'modified'});
   continue;
  }
  await deps.data.trash?.(normalized);
  deps.data.invalidate(normalized);
  deleted.push(normalized);
 }
 let annotationRemoved=false;
 if(deps.state.annotationPath&&deps.state.annotationVersion&&deps.data.allowed(deps.state.annotationPath)){
  try{
   const reloaded=await deps.records.reload({
    path:deps.state.annotationPath,
    date:'',
    time:'',
    heading:'',
    text:'',
    line:0,
    lastLine:0,
    version:deps.state.annotationVersion,
   });
   if(reloaded.count===1&&reloaded.row){
    await deps.records.remove(reloaded.row);
    annotationRemoved=true;
   }else if(reloaded.count===0){
    annotationRemoved=false;
   }else{
    preserved.push({path:deps.state.annotationPath,reason:'modified'});
   }
  }catch{
   preserved.push({path:deps.state.annotationPath,reason:'modified'});
  }
 }
 if(deps.state.goalPath){
  const goalGone=deleted.includes(deps.state.goalPath)||missing.includes(deps.state.goalPath);
  if(goalGone){
   deps.settings.linkedGoalPaths=deps.settings.linkedGoalPaths.filter(path=>path!==deps.state.goalPath);
  }
 }
 if(preserved.length===0&&deps.data.allowed(deps.state.folder)){
  await deps.data.removeEmptyFolder(deps.state.folder).catch(()=>false);
 }
 return {deleted,preserved,missing,annotationRemoved};
}
