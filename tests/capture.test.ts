import { describe, it, expect, vi } from 'vitest';
vi.mock('obsidian',()=>({AbstractInputSuggest:class{},Component:class{},MarkdownRenderer:{render:async()=>{}},Menu:class{},Modal:class{},Notice:class{},Platform:{isMacOS:false},getAllTags:()=>[],moment:()=>({format:()=>''}),prepareFuzzySearch:()=>()=>null,setIcon:()=>{},setTooltip:()=>{}}));
import { HomeDataService } from '../src/data-service';
import type { SafeStore } from '../src/source';
import { defaultSettings } from '../src/settings';
import { CaptureService, CaptureDraft, calendarPartsFor, resolveRecordTime, RecordTimeError, ATTACHMENT_MAX_BYTES, attachmentDestination, attachmentExt, attachmentStem, embedAttachment, isImagePath, dailyConfig } from '../src/capture-service';
import { coreDailyConfig } from '../src/features/capture';

function fixture(initial:Record<string,string>={}) {
 const files={...initial};const visits:string[]=[];const folders=new Set(['Daily','Templates']);
 const store:SafeStore={
  async children(path){visits.push('children:'+path);return path?Object.keys(files).filter(x=>x.startsWith(path+'/')).map(p=>({path:p,folder:false,mtime:0})):[...folders].filter(f=>!f.includes('/')).map(f=>({path:f,folder:true}));},
  async stat(path){visits.push('stat:'+path);return folders.has(path)?{path,folder:true}:path in files?{path,folder:false,mtime:0}:null;},
  async metadata(path){visits.push('metadata:'+path);return {};},async read(path){visits.push('read:'+path);if(!(path in files))throw Error('missing');return files[path];},
  async process(path,transform){if(!(path in files))throw Error('missing');return files[path]=transform(files[path]);},
  async create(path,text){visits.push('create:'+path);if(path in files)throw Error('exists');files[path]=text;},
  async createBinary(path,data){visits.push('createBinary:'+path);if(path in files)throw Error('exists');files[path]='<bin:'+data.byteLength+'>';},async mkdir(path){folders.add(path);}
 };
 const settings=defaultSettings();const data=new HomeDataService(store,settings);
 let now=new Date('2026-10-12T16:01:00Z');
 const service=new CaptureService(data,{now:()=>now,format:(parts,format)=>format==='YYYY-MM-DD'?`${parts.year}-${parts.month}-${parts.day}`:`${parts.year}/${parts.month}/${parts.day}`,daily:()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'})});
 return {data,store,files,visits,settings,service,setNow:(date:Date)=>now=date};
}
describe('日记捕捉公开契约',()=>{
 it('核心日记嵌套配置根时从该根创建日期子目录，不访问禁止祖先',async()=>{const f=fixture();f.service.environment.daily=()=>({folder:{kind:'folder',path:'Work/Daily'},format:'YYYY/MM/DD'});f.service.environment.format=()=> '2026/10/13';const target=await f.service.preview('daily');await f.service.submit('daily','允许目录中的记录',target);expect(await f.data.read(target.path)).toBe('## 记录\n### 00:01:00\n允许目录中的记录\n');expect(f.visits).toEqual(['stat:Work/Daily/2026/10/13.md','stat:Work/Daily','stat:Work/Daily/2026','stat:Work/Daily/2026/10','create:Work/Daily/2026/10/13.md','read:Work/Daily/2026/10/13.md']);});
 it('追加到真实记录章节并保留 CRLF、frontmatter、链接和代码示例',async()=>{
  const f=fixture({'Daily/2026-10-13.md':'---\r\nsource: original\r\n---\r\n```md\r\n## 记录\r\n```\r\n##   记录  \r\n[[Notes/A]]\r\n\r\n## 其他\r\n保留\r\n'});
  const target=await f.service.preview('daily');expect(target).toEqual({kind:'heading',path:'Daily/2026-10-13.md',heading:'记录'});
  await f.service.submit('daily','新增观察',target);
  expect(await f.data.read(target.path)).toBe('---\r\nsource: original\r\n---\r\n```md\r\n## 记录\r\n```\r\n##   记录  \r\n[[Notes/A]]\r\n\r\n### 00:01:00\r\n新增观察\r\n## 其他\r\n保留\r\n');
 });
 it('处理期间同一次提交最多写入一次，成功才清空草稿',async()=>{
  const f=fixture({'Daily/2026-10-13.md':'## 记录\n'});const draft=new CaptureDraft(f.service);draft.input='一次记录';await draft.select('daily');
  const first=draft.submit();expect(await draft.submit()).toBe(false);expect(await first).toBe(true);expect(draft.input).toBe('');expect(await f.data.read('Daily/2026-10-13.md')).toBe('## 记录\n### 00:01:00\n一次记录\n');
 });
 it('模板章节有歧义时拒绝创建日记并保留输入',async()=>{
  const f=fixture({'Templates/Daily.md':'## 记录\n第一\n## 记录\n第二\n'});f.service.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD',template:{kind:'note',path:'Templates/Daily.md'}});
  const draft=new CaptureDraft(f.service);draft.input='新记录';await draft.select('daily');expect(await draft.submit()).toBe(false);expect(draft.input).toBe('新记录');expect(await f.data.stat('Daily/2026-10-13.md')).toBeNull();
 });
 it('自定义日期路径沿用单一模板，保留来源字段与未知模板变量',async()=>{
  const f=fixture({'Templates/Daily.md':'---\nsource: original\ncreated: {{date:YYYY-MM-DD}}\n---\n# {{title}}\n{{date}} {{time:HH:mm}} {{unknown}}\n'});
  f.service.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY/MM/DD',template:{kind:'note',path:'Templates/Daily.md'}});f.service.environment.format=(p,format)=>format==='HH:mm'?'00:01':format==='YYYY/MM/DD'?'2026/10/13':'2026-10-13';
  const target=await f.service.preview('daily');expect(target.path).toBe('Daily/2026/10/13.md');await f.service.submit('daily','新的观察',target);
  expect(await f.data.read(target.path)).toBe('---\nsource: original\ncreated: 2026-10-13\n---\n# 13\n2026/10/13 00:01 {{unknown}}\n\n## 记录\n### 00:01:00\n新的观察\n');expect(f.visits.some(x=>x.startsWith('children:'))).toBe(false);
 });
 it('跨上海午夜后拒绝旧预览，动态日记入口在点击时选择当天',async()=>{
  const f=fixture();f.setNow(new Date('2026-10-12T15:59:00Z'));const old=await f.service.preview('daily');expect(old.path).toBe('Daily/2026-10-12.md');f.setNow(new Date('2026-10-12T16:01:00Z'));await expect(f.service.submit('daily','观察',old)).rejects.toMatchObject({code:'conflict'});expect(await f.service.openDaily()).toEqual({kind:'note',path:'Daily/2026-10-13.md'});expect(await f.data.stat(old.path)).toBeNull();
 });
 it('按日期打开日记：路径取自核心日记格式，缺失时用模板并按目标日期填充',async()=>{
  const f=fixture({'Templates/Daily.md':'# {{title}}\ncreated: {{date}}\n{{time:HH:mm}}\n'});
  f.service.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD',template:{kind:'note',path:'Templates/Daily.md'}});
  f.service.environment.format=(parts,format)=>format==='HH:mm'?`${parts.hour}:${parts.minute}`:`${parts.year}-${parts.month}-${parts.day}`;
  const target=await f.service.openDailyAt('2025-01-02');expect(target).toEqual({kind:'note',path:'Daily/2025-01-02.md'});
  expect(await f.data.read(target.path)).toBe('# 2025-01-02\ncreated: 2025-01-02\n00:01\n');
  f.files[target.path]='原样保留';f.data.invalidate(target.path);expect(await f.service.openDailyAt('2025-01-02')).toEqual({kind:'note',path:'Daily/2025-01-02.md'});expect(await f.data.read(target.path)).toBe('原样保留');
 });
 it('日期分量：日期取目标，时分秒沿用当前时间，非法日期拒绝',async()=>{
  expect(calendarPartsFor('2025-01-02',new Date('2026-10-12T16:01:00Z'))).toMatchObject({year:'2025',month:'01',day:'02',hour:'00',minute:'01'});
  expect(calendarPartsFor('2025-02-30',new Date('2026-10-12T16:01:00Z'))).toBeNull();
 });
 it('未配置核心日记或目标被排除时拒绝按日期打开，且不访问来源',async()=>{
  const f=fixture();f.service.environment.daily=()=>null;
  await expect(f.service.openDailyAt('2025-01-02')).rejects.toMatchObject({code:'missing'});expect(f.visits).toEqual([]);
  f.service.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD'});
  f.settings.policy.excludePaths=['Daily/2025-01-02.md'];f.data.updateSettings(f.settings);
  await expect(f.service.openDailyAt('2025-01-02')).rejects.toMatchObject({code:'forbidden'});
 });
 it('模板读取失败或被排除时保留草稿，不扫描模板目录或创建替代文件',async()=>{
  const f=fixture();f.service.environment.daily=()=>({folder:{kind:'folder',path:'Daily'},format:'YYYY-MM-DD',template:{kind:'note',path:'Templates/Failed.md'}});const draft=new CaptureDraft(f.service);draft.input='保留记录';await draft.select('daily');expect(await draft.submit()).toBe(false);expect(draft.input).toBe('保留记录');f.settings.policy.excludePaths=['Templates/Failed.md'];f.data.updateSettings(f.settings);f.visits.length=0;expect(await draft.submit()).toBe(false);expect(f.visits).toEqual(['stat:Daily/2026-10-13.md']);expect(await f.data.stat('Daily/2026-10-13.md')).toBeNull();
 });
 it('写入使用最新正文，重复真实标题时拒绝歧义且不覆盖并发编辑',async()=>{
  const f=fixture({'Daily/2026-10-13.md':'## 记录\n旧文字\n'});f.store.process=async(path,transform)=>{f.files[path]='## 记录\n并发编辑\n## 其他\n保留\n';return f.files[path]=transform(f.files[path]);};await f.service.submit('daily','新增');expect(await f.data.read('Daily/2026-10-13.md')).toBe('## 记录\n并发编辑\n### 00:01:00\n新增\n## 其他\n保留\n');f.data.invalidate();f.files['Daily/2026-10-13.md']='## 记录\nA\n## 记录\nB\n';f.store.process=async(path,transform)=>f.files[path]=transform(f.files[path]);const draft=new CaptureDraft(f.service);draft.input='保留';await draft.select('daily');expect(await draft.submit()).toBe(false);expect(draft.input).toBe('保留');expect(await f.data.read('Daily/2026-10-13.md')).toBe('## 记录\nA\n## 记录\nB\n');
 });
 it('同一秒已有同文本记录标题时自动 +1 秒写入',async()=>{
  const f=fixture({'Daily/2026-10-13.md':'## 记录\n### 00:01:00\n已有\n'});const draft=new CaptureDraft(f.service);draft.input='第二条';await draft.select('daily');
  await draft.submit();
  expect(await f.data.read('Daily/2026-10-13.md')).toBe('## 记录\n### 00:01:00\n已有\n### 00:01:01\n第二条\n');
 });
 it('同文本标题顺延护栏耗尽时显式报错，不再静默复用已占用时间',()=>{
  const parts={year:'2026',month:'10',day:'13',hour:'00',minute:'01',second:'00'};const pad=(value:number)=>String(value).padStart(2,'0');
  let hour=0,minute=1,second=0;const lines=['## 记录'];
  for(let guard=0;guard<3600;guard++){lines.push('### '+pad(hour)+':'+pad(minute)+':'+pad(second)+'\n占用');second++;if(second>59){second=0;minute++;if(minute>59){minute=0;hour=(hour+1)%24;}}}
  let thrown:unknown;try{resolveRecordTime(lines.join('\n'),parts);}catch(error){thrown=error;}
  expect(thrown).toBeInstanceOf(RecordTimeError);expect((thrown as Error).message).toBe('记录时间顺延 3600 秒仍全部被占用，找不到空闲的时间标题，请先整理日记再写入');expect((thrown as {code?:string}).code).toBe('conflict');
  expect(resolveRecordTime('## 记录\n### 00:01:00\n已有\n',parts)).toBe('00:01:01');
 });
 it('核心日记不可用时保留输入，且不访问来源',async()=>{
  const f=fixture();const draft=new CaptureDraft(f.service);draft.input='保留';f.service.environment.daily=()=>null;await draft.select('daily');expect(await draft.submit()).toBe(false);expect(draft.input).toBe('保留');expect(f.visits).toEqual([]);
 });
 it('附件使用宿主分配的路径，并为并发粘贴分别分配文件名',async()=>{
  const f=fixture();
  const buffer=new ArrayBuffer(8);
  const file={name:'报错截图.png',type:'image/png',size:8,arrayBuffer:async()=>buffer};
  f.service.environment.attachmentPath=async(name,source)=>{
   expect(source).toBe('Archive/Daily/2025-01-01.md');
   const path='Archive/Daily/'+name;
   return f.files[path]?path.replace('.png','-2.png'):path;
  };
  const [first,second]=await Promise.all([
   f.service.saveAttachment(file,'Archive/Daily/2025-01-01.md'),
   f.service.saveAttachment(file,'Archive/Daily/2025-01-01.md')
  ]);
  expect(first).toBe('Archive/Daily/20261013-000100.png');
  expect(second).toBe('Archive/Daily/20261013-000100-2.png');
  expect(f.files[first]).toBe('<bin:8>');
  expect(f.files[second]).toBe('<bin:8>');
 });
 it('原生附件位置支持库根、当前笔记目录、相对与固定子目录',()=>{
  const path='Daily/Archive/2025-01-01.md';
  expect(attachmentDestination('/',path)).toBe('');
  expect(attachmentDestination('.',path)).toBe('Daily/Archive');
  expect(attachmentDestination('./',path)).toBe('Daily/Archive');
  expect(attachmentDestination('./Media',path)).toBe('Daily/Archive/Media');
  expect(attachmentDestination('Media',path)).toBe('Media');
  expect(attachmentDestination('./Media','Untitled.md')).toBe('Media');
 });
 it('附件扩展名：文件名优先、MIME 兜底；空文件与超限拒绝且不访问来源',async()=>{
  expect(attachmentExt('报告.PDF','application/pdf')).toBe('pdf');
  expect(attachmentExt(undefined,'image/jpeg')).toBe('jpg');
  expect(attachmentExt('无扩展','image/png')).toBe('png');
  expect(attachmentExt('无扩展','')).toBe('bin');
  expect(attachmentStem({year:'2026',month:'10',day:'13',hour:'00',minute:'01',second:'05'})).toBe('20261013-000105');
  const f=fixture();
  await expect(f.service.saveAttachment({type:'image/png',size:0,arrayBuffer:async()=>new ArrayBuffer(0)})).rejects.toMatchObject({message:'附件为空'});
  await expect(f.service.saveAttachment({name:'大文件.png',type:'image/png',size:ATTACHMENT_MAX_BYTES+1,arrayBuffer:async()=>new ArrayBuffer(0)})).rejects.toMatchObject({message:'附件超过 20 MB：大文件.png'});
  expect(f.visits).toEqual([]);
 });
 it('宿主返回的附件路径被排除时拒绝保存，不改写另一处',async()=>{
  const f=fixture();f.settings.policy.excludePaths=['Media'];f.data.updateSettings(f.settings);
  f.service.environment.attachmentPath=async name=>'Media/'+name;
  await expect(f.service.saveAttachment({name:'a.png',type:'image/png',size:3,arrayBuffer:async()=>new ArrayBuffer(3)})).rejects.toMatchObject({code:'failed',message:'附件目标位于排除范围，请检查 Obsidian 附件设置：a.png'});
  expect(f.visits).toEqual([]);
 });
});
describe('附件嵌入文本助手',()=>{
 it('生成附件嵌入引用并按扩展名识别图片',()=>{
  expect(embedAttachment('Attachments/20261013-000100.png')).toBe('![[Attachments/20261013-000100.png]]');
  expect(isImagePath('Attachments/报错截图.PNG')).toBe(true);
  expect(isImagePath('Attachments/报告.pdf')).toBe(false);
  expect(isImagePath('Attachments/无扩展')).toBe(false);
 });
 it('日常记录提交在写盘前拒绝切断记录的标题与未闭合标记，且仅命中二级记录章节',async()=>{
  const f=fixture({'Daily/2026-10-13.md':'## 记录\n### 00:00:00\n已有\n\n## 工作台\n### 记录\n- [ ] 同名清单\n'});
  await expect(f.service.submit('daily','正文\n## 二级标题\n后半段')).rejects.toMatchObject({code:'conflict'});
  await expect(f.service.submit('daily','正文\n```ts\n未闭合围栏')).rejects.toMatchObject({code:'conflict'});
  await expect(f.service.submit('daily','正文\n<!-- 未闭合注释')).rejects.toMatchObject({code:'conflict'});
  expect(await f.data.read('Daily/2026-10-13.md')).not.toContain('未闭合');
  await f.service.submit('daily','正常写入');
  expect(await f.data.read('Daily/2026-10-13.md')).toBe('## 记录\n### 00:00:00\n已有\n\n### 00:01:00\n正常写入\n## 工作台\n### 记录\n- [ ] 同名清单\n');
 });
 it('支持库根目录作为日记来源（flat 与 YYYY/YYYY-MM-DD 子目录），且缺失或被排除模板报错清晰',async()=>{
  const f=fixture();
  f.service.environment.daily=()=>({folder:{kind:'folder',path:''},format:'YYYY-MM-DD'});
  const target=await f.service.preview('daily');
  expect(target).toEqual({kind:'heading',path:'2026-10-13.md',heading:'记录'});
  await f.service.submit('daily','根目录第一条',target);
  expect(await f.data.read('2026-10-13.md')).toBe('## 记录\n### 00:01:00\n根目录第一条\n');
  const opened=await f.service.openDailyAt('2026-10-14');
  expect(opened).toEqual({kind:'note',path:'2026-10-14.md'});

  f.service.environment.daily=()=>({folder:{kind:'folder',path:''},format:'YYYY/YYYY-MM-DD'});
  f.service.environment.format=(parts,fmt)=>fmt==='YYYY/YYYY-MM-DD'?`${parts.year}/${parts.year}-${parts.month}-${parts.day}`:`${parts.year}-${parts.month}-${parts.day}`;
  const nested=await f.service.preview('daily');
  expect(nested.path).toBe('2026/2026-10-13.md');
  await f.service.submit('daily','根目录分层写入',nested);
  expect(await f.data.read('2026/2026-10-13.md')).toBe('## 记录\n### 00:01:00\n根目录分层写入\n');

  f.service.environment.daily=()=>({folder:{kind:'folder',path:''},format:'YYYY-MM-DD',template:{kind:'note',path:'Templates/Missing.md'}});
  await expect(f.service.openDailyAt('2026-10-15')).rejects.toMatchObject({message:'无法读取日记模板，无法自动创建日记：Templates/Missing.md'});
  f.settings.policy.excludePaths=['Templates/Missing.md'];f.data.updateSettings(f.settings);
  await expect(f.service.openDailyAt('2026-10-15')).rejects.toMatchObject({message:'日记模板位于排除目录中，无法自动创建日记：Templates/Missing.md'});
 });
 it('normalizeTemplate 与 dailyConfig 统一清理前导斜杠与反斜杠格式',()=>{
  const app=(template:string)=>({internalPlugins:{getPluginById:(id:string)=>id==='daily-notes'?{enabled:true,instance:{options:{folder:'',format:'',template}}}:undefined}}) as never;
  expect(coreDailyConfig(app('/Templates/Daily'))?.template).toEqual({kind:'note',path:'Templates/Daily.md'});
  expect(coreDailyConfig(app('Templates\\Daily'))?.template).toEqual({kind:'note',path:'Templates/Daily.md'});
  expect(coreDailyConfig(app('/'))?.template).toBeUndefined();

  const f=fixture();
  f.service.environment.daily=()=>({folder:{kind:'folder',path:''},format:'/YYYY\\YYYY-MM-DD'});
  expect(dailyConfig(f.data,f.service).format).toBe('YYYY/YYYY-MM-DD');
 });
});
