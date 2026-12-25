import { describe, expect, it, vi } from 'vitest';
import {
  AUTO_LOG_MAX_MINUTES,
  DEFAULT_COUNTDOWN_MINUTES,
  FocusTimer,
  activeElapsedMs,
  clampCountdownMinutes,
  completeFocus,
  convertFocusToGoalMetric,
  deserializeFocusPreference,
  deserializeFocusState,
  displayClock,
  extendFocus,
  focusMinutes,
  focusProgressRatio,
  focusTaskKey,
  formatClock,
  isCountdownExpired,
  needsSpentConfirm,
  pauseFocus,
  pendingSpentDelta,
  remainingMs,
  resumeFocus,
  serializeFocusPreference,
  serializeFocusState,
  shouldSettleOnStop,
  startFocus,
  stopFocus,
  switchFocusMode,
  tickFocus,
} from '../src/workbench/focus-timer';
import { taskCapture } from '../src/related-records';

function createFakeHost(initial: unknown = null, startTime = 1_000_000, initialPref: unknown = null) {
  let now = startTime;
  let stored = initial;
  let storedPref = initialPref;
  let nextId = 1;
  const intervals = new Map<number, { fn: () => void; ms: number }>();
  const saves: (string | null)[] = [];
  const prefSaves: string[] = [];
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
    loadPref: () => storedPref,
    savePref: (value: string) => {
      storedPref = value;
      prefSaves.push(value);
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
    getPref: () => storedPref,
    intervalCount: () => intervals.size,
    saves,
    prefSaves,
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

  it('taskCapture 支持附带中英文专注时长与补充正文', () => {
    expect(taskCapture('progress', 'zh', 'Daily/2026-12-25', '工作台', '写第二章', undefined, '专注 35 分钟'))
      .toBe('进展：[[Daily/2026-12-25#工作台|写第二章]]（专注 35 分钟）\n');
    expect(taskCapture('progress', 'en', 'Daily/2026-12-25', 'Workbench', 'Draft', undefined, 'Focused 20 min'))
      .toBe('Progress: [[Daily/2026-12-25#Workbench|Draft]] (Focused 20 min)\n');
    expect(taskCapture('progress', 'zh', 'Daily/2026-12-25', '工作台', '写第二章', undefined, '专注 12 分钟', '完成框架'))
      .toBe('进展：[[Daily/2026-12-25#工作台|写第二章]] · 完成框架（专注 12 分钟）\n');
  });

  it('偏好序列化与跨会话记忆、续时、进度比例与完成结算', () => {
    expect(deserializeFocusPreference(null)).toEqual({ mode: 'stopwatch', minutes: DEFAULT_COUNTDOWN_MINUTES });
    expect(deserializeFocusPreference('{oops')).toEqual({ mode: 'stopwatch', minutes: DEFAULT_COUNTDOWN_MINUTES });
    expect(deserializeFocusPreference(serializeFocusPreference({ mode: 'countdown', minutes: 18 })))
      .toEqual({ mode: 'countdown', minutes: 18 });

    const cd = startFocus({ taskId: 't1', taskPath: 'a.md', title: 'A', mode: 'countdown', minutes: 10 }, 0);
    expect(focusProgressRatio(cd, 5 * 60_000)).toBeCloseTo(0.5);
    expect(focusProgressRatio(startFocus({ taskId: 't2', taskPath: 'a.md', title: 'B' }, 0), 5 * 60_000)).toBe(0);

    const ext = extendFocus(cd, 5, 4 * 60_000);
    expect(ext.mode).toBe('countdown');
    expect(ext.durationMs).toBe(15 * 60_000);
    expect(ext.elapsedMs).toBe(4 * 60_000);
    expect(ext.phase).toBe('running');

    const expired = tickFocus(cd, 10 * 60_000).state;
    const extExpired = extendFocus(expired, 5, 11 * 60_000);
    expect(extExpired.expired).toBeUndefined();
    expect(extExpired.phase).toBe('running');
    expect(remainingMs(extExpired, 11 * 60_000)).toBe(5 * 60_000);

    const sw = startFocus({ taskId: 't1', taskPath: 'a.md', title: 'A' }, 0);
    const swExt = extendFocus(sw, 5, 2 * 60_000);
    expect(swExt.mode).toBe('countdown');
    expect(remainingMs(swExt, 2 * 60_000)).toBe(5 * 60_000);

    expect(completeFocus(cd, 30_000)).toBeNull();
    const completed = completeFocus(cd, 3 * 60_000)!;
    expect(completed.phase).toBe('settling');
    expect(completed.completedDuringFocus).toBe(true);
    expect(completeFocus(completed, 5 * 60_000)).toBeNull();
    expect(deserializeFocusState(serializeFocusState(completed), 6 * 60_000)?.state.completedDuringFocus).toBe(true);

    const fake = createFakeHost(null, 0);
    const timer1 = new FocusTimer(fake.host);
    timer1.start({ taskId: 't1', taskPath: 'd.md', title: '一' });
    timer1.switchMode('countdown', 18);
    expect(fake.prefSaves).toHaveLength(1);
    timer1.clear();
    timer1.dispose();

    const timer2 = new FocusTimer(fake.host);
    timer2.restore();
    expect(timer2.preference).toEqual({ mode: 'countdown', minutes: 18 });
    const next = timer2.start({ taskId: 't2', taskPath: 'd.md', title: '二' });
    expect(next.mode).toBe('countdown');
    expect(next.durationMs).toBe(18 * 60_000);

    timer2.stop(true);
    const restarted = timer2.restart()!;
    expect(restarted.phase).toBe('running');
    expect(restarted.mode).toBe('countdown');
    expect(restarted.durationMs).toBe(18 * 60_000);

    timer2.resetPreference();
    expect(timer2.preference).toEqual({ mode: 'stopwatch', minutes: DEFAULT_COUNTDOWN_MINUTES });
  });

  it('3 小时忘关阈值、增量防重与 spent 元数据序列化恢复', () => {
    expect(AUTO_LOG_MAX_MINUTES).toBe(180);

    const sw180 = { ...startFocus({ taskId: 's1', taskPath: 'd.md', title: '长专注' }, 0), elapsedMs: 180 * 60_000, resumedAt: 0 };
    expect(needsSpentConfirm(sw180, 0)).toBe(false);
    expect(stopFocus(sw180, 0)?.spentNeedsConfirm).toBeUndefined();

    const sw181 = { ...startFocus({ taskId: 's1', taskPath: 'd.md', title: '忘关' }, 0), elapsedMs: 181 * 60_000, resumedAt: 0 };
    expect(needsSpentConfirm(sw181, 0)).toBe(true);
    const settledLong = stopFocus(sw181, 0)!;
    expect(settledLong.spentNeedsConfirm).toBe(true);
    const restoredLong = deserializeFocusState(serializeFocusState(settledLong), 0)!.state;
    expect(restoredLong.spentNeedsConfirm).toBe(true);

    const cd240 = { ...startFocus({ taskId: 'c1', taskPath: 'd.md', title: '超长倒计时', mode: 'countdown', minutes: 240 }, 0), elapsedMs: 240 * 60_000, resumedAt: 0 };
    expect(needsSpentConfirm(cd240, 0)).toBe(false);
    expect(pendingSpentDelta(cd240, 0)).toBe(240);

    const fake = createFakeHost(null, 0);
    const timer = new FocusTimer(fake.host);
    timer.start({ taskId: 't1', taskPath: 'd.md', title: '增量', mode: 'countdown', minutes: 10 });
    timer.restoreState({ ...timer.state!, elapsedMs: 10 * 60_000, resumedAt: 0 });
    timer.stop(true);
    expect(pendingSpentDelta(timer.state!, 0)).toBe(10);
    timer.markSpentLogged(10, '2026-12-25');
    expect(pendingSpentDelta(timer.state!, 0)).toBe(0);
    expect(timer.state?.spentLogged).toBe(10);
    expect(timer.state?.spentLoggedDate).toBe('2026-12-25');

    timer.extend(5);
    expect(timer.state?.spentLogged).toBe(10);
    expect(pendingSpentDelta(timer.state!, 5 * 60_000)).toBe(5);

    timer.markSpentUndone();
    expect(timer.state?.spentDismissed).toBe(true);
    expect(timer.state?.spentLogged).toBeUndefined();
    expect(pendingSpentDelta(timer.state!, 5 * 60_000)).toBe(0);

    const restoredDismissed = deserializeFocusState(serializeFocusState(timer.state!), 5 * 60_000)!.state;
    expect(restoredDismissed.spentDismissed).toBe(true);
  });
});
