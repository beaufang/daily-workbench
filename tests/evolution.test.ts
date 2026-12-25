import { expect, it } from 'vitest';
import { calendarDate, localCalendar } from '../src/capture-service';
import { hasTag, markdownTags, wikiLinks } from '../src/markdown-tokens';
import { formatRecordCitation, scanRecords } from '../src/record-service';
import { historicalRecords, reviewSample } from '../src/record-topics';
import { normalizeSavedRecordFilters, normalizeRecordView, normalizeWipLimit } from '../src/settings';
import { dailyTaskSummary } from '../src/workbench/query';
import { parseQuickTask, quickAtOptions, quickTaskCompletion, scheduleColumn, scheduleColumns } from '../src/workbench/scheduling';
import { scanWorkbench } from '../src/workbench/parse';

it('区分标签边界、代码、链接片段和色值',()=>{
 const tick=String.fromCharCode(96);
 const text=['#ai/agent #air, #复盘',tick+'#inline'+tick,'[网页](https://example.invalid/#url)','[[Note#head]]','#ABCDEF',
  tick.repeat(3),'#fenced',tick.repeat(3)].join('\n');
 const tags=markdownTags(text);
 expect(tags).toEqual(['#ai/agent','#air','#复盘']);
 expect(hasTag(['#air'],'#ai')).toBe(false);
 expect(hasTag(tags,'#ai')).toBe(true);
 expect(wikiLinks(tick+'[[不计入]]'+tick+'\n[[2026-11-29#工作台|验证]]')).toEqual([
  {target:'2026-11-29#工作台',heading:'工作台',label:'验证'},
 ]);
});

it('只为唯一标题生成时间锚点，保留手写时间精度',()=>{
 const rows=scanRecords('## 记录\n### 9:02\n一\n### 09:03\n二\n### 09:03\n三\n','Daily/2026-11-29.md','2026-11-29');
 expect(formatRecordCitation(rows[0],'2026-11-29')).toBe('[[2026-11-29#9:02|2026-11-29 09:02]]');
 expect(rows[1].ambiguous).toBe(true);
 expect(formatRecordCitation(rows[2],'2026-11-29')).toBe('[[2026-11-29|2026-11-29 09:03]]');
});

it('只用今日完成与未完成聚焦节点组成脉搏',()=>{
 const source=['## 工作台','### 工作','- [/] 进行中 📅 2026-11-29 <!-- wb:focus --> <!-- wb:id=a -->',
  '  - [x] 已完成 ✅ 2026-11-29 <!-- wb:id=b -->','- [ ] 积压 <!-- wb:id=c -->',
  '- [ ] 逾期 📅 2026-11-28 <!-- wb:id=d -->','- [=] 已暂停 <!-- wb:focus --> <!-- wb:id=e -->'].join('\n');
 const summary=dailyTaskSummary(scanWorkbench(source,'Daily/2026-11-29.md').items,'2026-11-29');
 expect(summary.completed.map(row=>row.id)).toEqual(['b']);
 expect(summary.doing).toBe(1);
 expect(summary.focus.map(row=>row.id)).toEqual(['a','d']);
});

it('无 ID 的四级外写与清单外条目不进入任务树',()=>{
 const source=['## 工作台','### 工作','- [ ] 一 <!-- wb:id=a -->',
  '  - [ ] 二 <!-- wb:id=b -->','    - [ ] 三 <!-- wb:id=c -->','      - [ ] 四','## 其他','- [ ] 清单外'].join('\n');
 const scanned=scanWorkbench(source,'Daily/2026-11-29.md');
 expect(scanned.items).toHaveLength(1);expect(scanned.byId.get('c')!.children).toHaveLength(0);expect(scanned.byId.size).toBe(3);
});

it('快捷录入保持未知标签，支持跨年和星期',()=>{
 const now=new Date('2026-11-29T01:00:00Z');
 const today=calendarDate(localCalendar(now));
 expect(parseQuickTask('读完手册 #阅读 !高 @明天 *',now,today,['工作','阅读'])).toEqual({
  title:'读完手册',list:'阅读',priority:'high',due:'2026-11-30',focused:true,
 });
 expect(parseQuickTask('梳理 #未来 @01-02',now,today,['工作'])).toEqual({title:'梳理 #未来',due:'2027-01-02'});
 expect(parseQuickTask('复盘 @周日',now,today,[]).due).toBe('2026-12-06');
 expect(parseQuickTask('复盘 @周天',now,today,[]).due).toBe('2026-12-06');
 expect(parseQuickTask('周报 @本周天',now,today,[]).due).toBe('2026-11-29');
 expect(parseQuickTask('复盘 @星期一',now,today,[]).due).toBe('2026-11-30');
 expect(parseQuickTask('复盘 @下星期天',now,today,[]).due).toBe('2026-12-06');
 expect(parseQuickTask('核心修复 !高 @置顶',now,today,[])).toEqual({title:'核心修复',priority:'high',pinned:true});
 expect(parseQuickTask('错误日期 @2026-02-29',now,today,[]).title).toContain('@2026-02-29');
});

it('快捷录入支持全角符号、多 @ 令牌、相对日期、进行中与重复规则',()=>{
 const now=new Date('2026-12-10T01:00:00Z');
 const today=calendarDate(localCalendar(now));
 expect(parseQuickTask('撰写复盘 ＃工作 ！最高 ＠下周一 ＠进行中 ＠每周 ＠置顶 *',now,today,['工作','阅读'])).toEqual({
  title:'撰写复盘',list:'工作',priority:'highest',due:'2026-12-14',state:'doing',recurrence:'every week',pinned:true,focused:true,
 });
 expect(parseQuickTask('跟进客户 @3天后',now,today,[]).due).toBe('2026-12-13');
 expect(parseQuickTask('提交总结 @+2w',now,today,[]).due).toBe('2026-12-24');
 expect(parseQuickTask('月末结算 @月底',now,today,[]).due).toBe('2026-12-31');
 expect(parseQuickTask('周会准备 @本周五',now,today,[]).due).toBe('2026-12-11');
 expect(parseQuickTask('安排排期 @12/25',now,today,[]).due).toBe('2026-12-25');
 expect(parseQuickTask('常规巡检 @工作日 @聚焦',now,today,[])).toEqual({title:'常规巡检',recurrence:'every weekday',focused:true});
 expect(parseQuickTask('拆解方案 @计划明天 @本周五',now,today,[])).toEqual({title:'拆解方案',scheduled:'2026-12-11',due:'2026-12-11'});
 expect(parseQuickTask('整理材料 @计划本周五',now,today,[])).toEqual({title:'整理材料',scheduled:'2026-12-11'});
 expect(parseQuickTask('专项复盘 @计划2026-12-30',now,today,[])).toEqual({title:'专项复盘',scheduled:'2026-12-30'});
 expect(parseQuickTask('英文语法 @plan:tomorrow',now,today,[])).toEqual({title:'英文语法',scheduled:'2026-12-11'});
 expect(quickAtOptions(now,today).some(item=>item.token==='@进行中')).toBe(true);
 expect(quickAtOptions(now,today).some(item=>item.token==='@计划明天'&&item.kind==='scheduled')).toBe(true);
});

it('快捷录入自动补全准确识别 # ! @ > [[ 触发与全角符号',()=>{
 expect(quickTaskCompletion('准备周报 #工',7)).toEqual({kind:'list',start:5,end:7,query:'工'});
 expect(quickTaskCompletion('准备周报 ！高',7)).toEqual({kind:'priority',start:5,end:7,query:'高'});
 expect(quickTaskCompletion('准备周报 @明',7)).toEqual({kind:'at',start:5,end:7,query:'明'});
 expect(quickTaskCompletion('补单测 >任务 拖拽',10)).toEqual({kind:'parent',start:4,end:10,query:'任务 拖拽'});
 expect(quickTaskCompletion('查看 [[设计',7)).toEqual({kind:'link',start:3,end:7,query:'设计'});
 expect(quickTaskCompletion('[[笔记 #不触发',9)).toBeNull();
 expect(quickTaskCompletion('[[笔记 @不触发',9)).toEqual({kind:'link',start:0,end:9,query:'笔记 @不触发'});
 expect(quickTaskCompletion('普通文字',4)).toBeNull();
});

it('排期列的默认日期一致，周末保留有效去处',()=>{
 for(const day of ['2026-11-23','2026-11-28','2026-11-29']){
  const now=new Date(day+'T01:00:00Z');
  for(const col of scheduleColumns(now,day)){
   if(col.due!==undefined)expect(scheduleColumn(col.due,day)).toBe(col.key);
  }
 }
 const monday='2026-11-23';
 expect(scheduleColumn('2026-11-26',monday)).toBe('week');
 expect(scheduleColumns(new Date(monday+'T01:00:00Z'),monday).find(col=>col.key==='week')?.due).toBe('2026-11-29');
});

it('保存筛选器的上限和本机标签结构保留旧默认值',()=>{
 const filters=normalizeSavedRecordFilters(Array.from({length:10},(_,i)=>({name:'主题 '+i,tags:['#ai','#AI','#复盘'],range:'day',date:'2026-11-05'})));
 expect(filters).toHaveLength(8);
 expect(filters[0]).toEqual({name:'主题 0',text:'',tags:['#ai','#复盘'],range:'day',date:'2026-11-05'});
 expect(normalizeRecordView({tags:['#ai','#AI','#复盘']})).toEqual({text:'',range:'all',limit:20,tags:['#ai','#复盘']});
 expect(normalizeWipLimit(null)).toBe(3);
 expect(normalizeWipLimit(0)).toBe(0);
});

it('回顾同日优先，抽样优先使用上一批未出现的记录',()=>{
 const dates=['2025-11-29','2024-11-29','2025-11-02','2024-01-03','2023-03-12'];
 const records=dates.flatMap(date=>scanRecords('## 记录\n### 08:00:00\n历史记录 #回顾','Daily/'+date+'.md',date));
 expect(historicalRecords(records,'2026-11-29').records.map(row=>row.date)).toEqual(dates.slice(0,2));
 expect(historicalRecords(records,'2026-11-30').fallback).toBe(true);
 expect(reviewSample(records,'2026-10-30','#回顾',records.slice(0,4),()=>0)[0]).toBe(records[4]);
});
