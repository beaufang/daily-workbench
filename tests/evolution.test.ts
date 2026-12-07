import { expect, it } from 'vitest';
import { calendarDate, localCalendar } from '../src/capture-service';
import { hasTag, markdownTags, wikiLinks } from '../src/markdown-tokens';
import { formatRecordCitation, scanRecords } from '../src/record-service';
import { historicalRecords, reviewSample } from '../src/record-topics';
import { normalizeSavedRecordFilters, normalizeRecordView, normalizeWipLimit } from '../src/settings';
import { dailyTaskSummary } from '../src/workbench/query';
import { parseQuickTask, scheduleColumn, scheduleColumns } from '../src/workbench/scheduling';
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
 expect(parseQuickTask('核心修复 !高 @置顶',now,today,[])).toEqual({title:'核心修复',priority:'high',pinned:true});
 expect(parseQuickTask('错误日期 @2026-02-29',now,today,[]).title).toContain('@2026-02-29');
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
