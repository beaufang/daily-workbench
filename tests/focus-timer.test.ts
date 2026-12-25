import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_COUNTDOWN_MINUTES,
  FocusTimer,
  activeElapsedMs,
  clampCountdownMinutes,
  convertFocusToGoalMetric,
  deserializeFocusState,
  displayClock,
  focusMinutes,
  focusTaskKey,
  formatClock,
  isCountdownExpired,
  pauseFocus,
  remainingMs,
  resumeFocus,
  serializeFocusState,
  shouldSettleOnStop,
  startFocus,
  stopFocus,
  switchFocusMode,
  tickFocus,
} from '../src/workbench/focus-timer';
import { taskCapture } from '../src/related-records';

function createFakeHost(initial: unknown = null, startTime = 1_000_000) {
  let now = startTime;
  let stored = initial;
  let nextId = 1;
  const intervals = new Map<number, { fn: () => void; ms: number }>();
  const saves: (string | null)[] = [];
  const changes: unknown[] = [];
  const ticks: unknown[] = [];
  const expires: unknown[] = [];
  const host = {
    now: () => now,
    setInterval: (fn: () => void, ms: number) => {
      const id = nextId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id: number) => {
      intervals.delete(id);
    },
    load: () => stored,
    save: (value: string | null) => {
      stored = value;
      saves.push(value);
    },
    onChange: (state: unknown) => {
      changes.push(state);
    },
    onTick: (state: unknown) => {
      ticks.push(state);
    },
    onExpire: (state: unknown) => {
      expires.push(state);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const item of [...intervals.values()]) item.fn();
  };
  return {
    host,
    advance,
    setNow: (value: number) => {
      now = value;
    },
    getStored: () => stored,
    intervalCount: () => intervals.size,
    saves,
    changes,
    ticks,
    expires,
  };
}

describe('专注计时纯状态机', () => {
  it('分钟数钳制在 1 到 240 之间，非法值回退默认值', () => {
    expect(clampCountdownMinutes(0)).toBe(1);
    expect(clampCountdownMinutes(-10)).toBe(1);
    expect(clampCountdownMinutes(300)).toBe(240);
    expect(clampCountdownMinutes(Number.NaN)).toBe(DEFAULT_COUNTDOWN_MINUTES);
    expect(clampCountdownMinutes(Number.POSITIVE_INFINITY)).toBe(DEFAULT_COUNTDOWN_MINUTES);
    expect(clampCountdownMinutes(18.6)).toBe(19);
  });

  it('正计时与倒计时格式及暂停耗时排除正确', () => {
    expect(formatClock(0, false)).toBe('00:00');
    expect(formatClock(65_900, false)).toBe('01:05');
    expect(formatClock(65_100, true)).toBe('01:06');
    expect(formatClock(3_661_000, false)).toBe('1:01:01');

    const started = startFocus({ taskId: 't1', taskPath: 'Daily/2026-12-25.md', title: '写章' }, 1000);
    expect(focusTaskKey(started)).toBe('Daily/2026-12-25.md\0t1');
    expect(started.mode).toBe('stopwatch');
    expect(displayClock(started, 1000 + 65_000)).toBe('01:05');

    const paused = pauseFocus(started, 1000 + 30_000);
    expect(paused.phase).toBe('paused');
    expect(paused.resumedAt).toBeUndefined();
    expect(activeElapsedMs(paused, 1000 + 120_000)).toBe(30_000);

    const resumed = resumeFocus(paused, 1000 + 120_000);
    expect(resumed.phase).toBe('running');
    expect(activeElapsedMs(resumed, 1000 + 150_000)).toBe(60_000);
  });

  it('模式切换：切倒计时重置新时长，切正计时保留进行中累计耗时，结算态归零', () => {
    const sw = startFocus({ taskId: 't1', taskPath: 'a.md', title: 'A' }, 0);
    const cd = switchFocusMode(sw, 'countdown', 25, 120_000);
    expect(cd.mode).toBe('countdown');
    expect(cd.durationMs).toBe(25 * 60_000);
    expect(cd.elapsedMs).toBe(0);
    expect(remainingMs(cd, 120_000 + 10_000)).toBe(25 * 60_000 - 10_000);

    const back = switchFocusMode(cd, 'stopwatch', 25, 120_000 + 90_000);
    expect(back.mode).toBe('stopwatch');
    expect(back.elapsedMs).toBe(90_000);

    const settled = stopFocus(back, 120_000 + 150_000)!;
    const restarted = switchFocusMode(settled, 'stopwatch', 25, 120_000 + 200_000);
    expect(restarted.phase).toBe('running');
    expect(restarted.elapsedMs).toBe(0);
  });

  it('倒计时到期与停止阈值（<60s 直接关闭，>=60s 进入结算）', () => {
    const cd = startFocus({ taskId: 't1', taskPath: 'a.md', title: 'A', mode: 'countdown', minutes: 2 }, 0);
    expect(shouldSettleOnStop(cd, 59_999)).toBe(false);
    expect(stopFocus(cd, 59_999)).toBeNull();
    expect(shouldSettleOnStop(cd, 60_000)).toBe(true);
    expect(stopFocus(cd, 60_000)?.phase).toBe('settling');

    expect(isCountdownExpired(cd, 119_999)).toBe(false);
    expect(tickFocus(cd, 119_999).justExpired).toBe(false);
    const expired = tickFocus(cd, 120_000);
    expect(expired.justExpired).toBe(true);
    expect(expired.state.phase).toBe('settling');
    expect(expired.state.expired).toBe(true);
    expect(focusMinutes(expired.state, 999_999)).toBe(2);
    expect(stopFocus(expired.state, 999_999)).toBeNull();

    const pausedAtEnd = pauseFocus(cd, 125_000);
    expect(pausedAtEnd.phase).toBe('settling');
    expect(pausedAtEnd.expired).toBe(true);
  });

  it('序列化与反序列化容错及关闭期间超时恢复', () => {
    expect(deserializeFocusState(null, 0)).toBeNull();
    expect(deserializeFocusState('{broken', 0)).toBeNull();
    expect(deserializeFocusState({ taskId: '', taskPath: 'a.md', title: 'x', mode: 'stopwatch', phase: 'running', durationMs: 0, startedAt: 0, elapsedMs: 0, resumedAt: 0 }, 0)).toBeNull();

    const cd = startFocus({ taskId: 't1', taskPath: 'g.md', title: '阅读', goalPath: 'g.md', mode: 'countdown', minutes: 25 }, 0);
    const raw = serializeFocusState(cd);
    const active = deserializeFocusState(raw, 10 * 60_000);
    expect(active?.recoveredExpired).toBe(false);
    expect(active?.state.phase).toBe('running');
    expect(remainingMs(active!.state, 10 * 60_000)).toBe(15 * 60_000);

    const overdue = deserializeFocusState(raw, 26 * 60_000);
    expect(overdue?.recoveredExpired).toBe(true);
    expect(overdue?.state.phase).toBe('settling');
    expect(overdue?.state.expired).toBe(true);
    expect(overdue?.state.elapsedMs).toBe(25 * 60_000);
  });

  it('目标时长指标换算覆盖分钟、小时、秒与非时长单位', () => {
    expect(convertFocusToGoalMetric(30 * 60_000, { name: '时长', unit: '分钟' })).toEqual({
      metric: { name: '时长', unit: '分钟', value: 30 },
      label: '30 分钟',
    });
    expect(convertFocusToGoalMetric(10_000, { name: 'Time', unit: 'min' })?.metric.value).toBe(1);
    expect(convertFocusToGoalMetric(90 * 60_000, { name: '阅读', unit: '小时' })).toEqual({
      metric: { name: '阅读', unit: '小时', value: 1.5 },
      label: '1.5 小时',
    });
    expect(convertFocusToGoalMetric(60_000, { name: 'Time', unit: 'h' })?.metric.value).toBe(0.02);
    expect(convertFocusToGoalMetric(45_000, { name: '时长', unit: '秒' })?.metric.value).toBe(45);
    expect(convertFocusToGoalMetric(30 * 60_000, { name: '页数', unit: '页' })).toBeNull();
    expect(convertFocusToGoalMetric(30 * 60_000, undefined)).toBeNull();
  });

  it('FocusTimer 仅在状态变化写存储，每秒 tick 仅触发轻量回调，dispose 不清存储', () => {
    const fake = createFakeHost(null, 0);
    const timer = new FocusTimer(fake.host);
    const tickSpy = vi.fn();
    timer.subscribeTick(tickSpy);

    timer.start({ taskId: 't1', taskPath: 'd.md', title: '任务一', mode: 'countdown', minutes: 1 });
    expect(fake.intervalCount()).toBe(1);
    expect(fake.saves).toHaveLength(1);
    expect(fake.changes).toHaveLength(1);

    fake.advance(1000);
    fake.advance(1000);
    expect(fake.ticks).toHaveLength(2);
    expect(tickSpy).toHaveBeenCalledTimes(2);
    expect(fake.saves).toHaveLength(1);
    expect(fake.changes).toHaveLength(1);

    timer.dispose();
    expect(fake.intervalCount()).toBe(0);
    expect(fake.getStored()).toBeTruthy();

    const restored = new FocusTimer(fake.host);
    const result = restored.restore();
    expect(result.recoveredExpired).toBe(false);
    expect(result.state?.phase).toBe('running');
    expect(fake.intervalCount()).toBe(1);

    fake.advance(58_000);
    expect(restored.state?.phase).toBe('settling');
    expect(restored.state?.expired).toBe(true);
    expect(fake.expires).toHaveLength(1);
    expect(fake.intervalCount()).toBe(0);

    restored.syncTask({ taskPath: 'd2.md', title: '新名' });
    expect(restored.state?.taskPath).toBe('d2.md');
    expect(restored.state?.title).toBe('新名');
    restored.markProgressLogged();
    restored.markCheckinLogged();
    expect(restored.state?.progressLogged).toBe(true);
    expect(restored.state?.checkinLogged).toBe(true);

    restored.clear();
    expect(restored.state).toBeNull();
    expect(fake.getStored()).toBeNull();
  });

  it('taskCapture 支持附带中英文专注时长', () => {
    expect(taskCapture('progress', 'zh', 'Daily/2026-12-25', '工作台', '写第二章', undefined, '专注 35 分钟'))
      .toBe('进展：[[Daily/2026-12-25#工作台|写第二章]]（专注 35 分钟）\n');
    expect(taskCapture('progress', 'en', 'Daily/2026-12-25', 'Workbench', 'Draft', undefined, 'Focused 20 min'))
      .toBe('Progress: [[Daily/2026-12-25#Workbench|Draft]] (Focused 20 min)\n');
  });
});
