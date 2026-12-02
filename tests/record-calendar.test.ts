import { describe, it, expect } from 'vitest';
import { calendarGrid, countRecordDates, parseDateJump, recordInRange, shiftDate, shiftMonth } from '../src/record-calendar';
import { normalizeRecordView } from '../src/settings';

describe('记录日历月网格',()=>{
 it('周一开头、固定六周 42 格：2026 年 11 月首格 10-26、末格 12-06，邻月 12 格置外',()=>{
  const cells=calendarGrid(2026,11);
  expect(cells).toHaveLength(42);
  expect(cells[0]).toEqual({date:'2026-10-26',outside:true});
  expect(cells[6]).toEqual({date:'2026-11-01',outside:false});
  expect(cells[35]).toEqual({date:'2026-11-30',outside:false});
  expect(cells[41]).toEqual({date:'2026-12-06',outside:true});
  expect(cells.filter(cell=>cell.outside)).toHaveLength(12);
 });
 it('闰月与非闰月：2024 年 2 月 29 天在格内，2023 年 2 月 28 天，网格逐日连续且日期合法',()=>{
  const leap=calendarGrid(2024,2);
  expect(leap.filter(cell=>!cell.outside)).toHaveLength(29);
  expect(leap.filter(cell=>!cell.outside)[0].date).toBe('2024-02-01');
  expect(calendarGrid(2023,2).filter(cell=>!cell.outside)).toHaveLength(28);
  const days=leap.map(cell=>Date.parse(cell.date+'T00:00:00Z'));
  expect(days.every((time,index)=>index===0||time-days[index-1]===86400000)).toBe(true);
  expect(days.every(time=>!Number.isNaN(time))).toBe(true);
 });
 it('月份翻页跨年回绕：前后移动一个月，键保持 YYYY-MM',()=>{
  expect(shiftMonth('2026-11',-1)).toBe('2026-10');
  expect(shiftMonth('2026-01',-1)).toBe('2025-12');
  expect(shiftMonth('2026-12',1)).toBe('2027-01');
  expect(shiftMonth('2024-02',1)).toBe('2024-03');
 });
 it('每日条数派生：按日期聚合计数，空输入回空表，不受其他字段影响',()=>{
  const rows=[{date:'2026-11-03'},{date:'2026-11-03'},{date:'2026-11-04'},{date:'2026-10-30'}];
  const counts=countRecordDates(rows);
  expect(counts.get('2026-11-03')).toBe(2);
  expect(counts.get('2026-11-04')).toBe(1);
  expect(counts.get('2026-10-30')).toBe(1);
  expect(counts.size).toBe(3);
  expect(countRecordDates([]).size).toBe(0);
 });
 it('视图归一化：持久化里的指定日期范围无效回落全部时间，其余字段保留',()=>{
  expect(normalizeRecordView({text:'并发',range:'day',limit:40})).toEqual({text:'并发',range:'all',limit:40});
  expect(normalizeRecordView({range:'month',limit:10000})).toEqual({text:'',range:'month',limit:400});
  expect(normalizeRecordView({range:'today'})).toEqual({text:'',range:'today',limit:20});
 });
 it('时间范围谓词：今天/周/月/指定日期的边界与全部时间恒真',()=>{
  const today='2026-11-04';const weekStart='2026-10-29';const monthStart='2026-10-06';
  expect(recordInRange({date:'2026-11-04'},'today',undefined,today,weekStart,monthStart)).toBe(true);
  expect(recordInRange({date:'2026-11-03'},'today',undefined,today,weekStart,monthStart)).toBe(false);
  expect(recordInRange({date:'2026-10-29'},'week',undefined,today,weekStart,monthStart)).toBe(true);
  expect(recordInRange({date:'2026-10-28'},'week',undefined,today,weekStart,monthStart)).toBe(false);
  expect(recordInRange({date:'2026-10-06'},'month',undefined,today,weekStart,monthStart)).toBe(true);
  expect(recordInRange({date:'2026-10-05'},'month',undefined,today,weekStart,monthStart)).toBe(false);
  expect(recordInRange({date:'2026-11-01'},'day','2026-11-01',today,weekStart,monthStart)).toBe(true);
  expect(recordInRange({date:'2026-11-02'},'day','2026-11-01',today,weekStart,monthStart)).toBe(false);
  expect(recordInRange({date:'2020-01-01'},'all',undefined,today,weekStart,monthStart)).toBe(true);
  expect(recordInRange({date:'2020-01-01'},'day',undefined,today,weekStart,monthStart)).toBe(false);
 });
 it('日期直达解析：支持完整日期、当年短日期、中文写法、相对词与偏移，拒绝非法日期',()=>{
  const today='2026-11-28';
  expect(shiftDate(today,-2)).toBe('2026-11-26');
  expect(shiftDate('2026-03-01',-1)).toBe('2026-02-28');
  expect(shiftDate('2024-03-01',-1)).toBe('2024-02-29');
  expect(parseDateJump('2025-03-09',today)).toBe('2025-03-09');
  expect(parseDateJump('2025/3/9',today)).toBe('2025-03-09');
  expect(parseDateJump('2025.3.9',today)).toBe('2025-03-09');
  expect(parseDateJump('2025年3月9日',today)).toBe('2025-03-09');
  expect(parseDateJump('20250309',today)).toBe('2025-03-09');
  expect(parseDateJump('5-1',today)).toBe('2026-05-01');
  expect(parseDateJump('10/12',today)).toBe('2026-10-12');
  expect(parseDateJump('10月12日',today)).toBe('2026-10-12');
  expect(parseDateJump('0501',today)).toBe('2026-05-01');
  expect(parseDateJump('今天',today)).toBe('2026-11-28');
  expect(parseDateJump('昨天',today)).toBe('2026-11-27');
  expect(parseDateJump('前天',today)).toBe('2026-11-26');
  expect(parseDateJump('明天',today)).toBe('2026-11-29');
  expect(parseDateJump('后天',today)).toBe('2026-11-30');
  expect(parseDateJump('上周',today)).toBe('2026-11-21');
  expect(parseDateJump('-7',today)).toBe('2026-11-21');
  expect(parseDateJump('+3',today)).toBe('2026-12-01');
  expect(parseDateJump('',today)).toBeNull();
  expect(parseDateJump('2026-02-30',today)).toBeNull();
  expect(parseDateJump('2026-13-01',today)).toBeNull();
  expect(parseDateJump('随便写点',today)).toBeNull();
 });
});
