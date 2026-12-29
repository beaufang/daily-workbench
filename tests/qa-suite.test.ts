import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const qa = join(__dirname, '..', 'qa');
const manifest = JSON.parse(readFileSync(join(qa, 'journeys.json'), 'utf8')) as {scripts:{file:string;kind:string;requires?:string[];minimumAssertions?:number;reason?:string}[]};
const quote = (value:string) => "'" + value.replaceAll("'", "''") + "'";
function shell(body:string) {
  const dir = mkdtempSync(join(tmpdir(), 'home-suite-test-'));
  const path = join(dir, 'test.ps1');
  try {
    writeFileSync(path, `$ErrorActionPreference='Stop'\n. ${quote(join(qa,'suite-lib.ps1'))}\n$m=Get-Content -Raw -LiteralPath ${quote(join(qa,'journeys.json'))}|ConvertFrom-Json\n${body}`);
    return execFileSync('pwsh', ['-NoLogo','-NoProfile','-NonInteractive','-File',path], {encoding:'utf8',timeout:15000,stdio:'pipe',windowsHide:true});
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
describe.runIf(process.platform === 'win32')('验收套件', () => {
  it('所有顶层 JS 脚本均有明确状态，完整套件恰好覆盖全部现役旅程', () => {
    const files = readdirSync(qa).filter(name=>name.endsWith('.js')).sort();
    expect(manifest.scripts.map(entry=>entry.file).sort()).toEqual(files);
    expect(new Set(manifest.scripts.map(entry=>entry.file)).size).toBe(files.length);
    const retired = new Set(manifest.scripts.filter(entry=>entry.kind==='retired').map(entry=>entry.file));
    expect(manifest.scripts.filter(entry=>entry.kind==='journey').map(entry=>entry.file).sort()).toEqual(files.filter(name=>name.startsWith('test-')&&!retired.has(name)));
    for (const entry of manifest.scripts) {
      expect(['journey','capture','helper','retired']).toContain(entry.kind);
      if (entry.kind==='journey') expect(entry.minimumAssertions).toBeGreaterThan(0);
      if (entry.kind==='retired') expect(entry.reason).toBeTruthy();
    }
  });
  it('选择旅程会先运行它依赖的基线，共享前置只执行一次', () => {
    const plan = JSON.parse(shell("@(Get-QaSuitePlan -Manifest $m -Scripts @('test-workbench-v2.js','test-settings-ux.js'))|ForEach-Object file|ConvertTo-Json"));
    expect(plan).toEqual(['test-workbench-fixture.js','test-workbench-v2.js','test-settings-ux.js']);
  });
  it('改变窗口尺寸的 capture 明确要求可见后台窗口', () => {
    for (const entry of manifest.scripts.filter(item=>item.kind==='capture')) {
      const source = readFileSync(join(qa,entry.file),'utf8');
      if (/\.setSize\(|sendInputEvent/.test(source)) expect((entry as {requiresVisible?:boolean}).requiresVisible,entry.file).toBe(true);
    }
  });
  it('桌面与移动壳各自覆盖对应采集，互不混跑', () => {
    const plan = JSON.parse(shell("@(Get-QaSuitePlan -Manifest $m -Profile visual)|ForEach-Object file|ConvertTo-Json"));
    const mobile = JSON.parse(shell("@(Get-QaSuitePlan -Manifest $m -Scripts capture-task-batch-add-mobile.js)|ForEach-Object file|ConvertTo-Json -AsArray"));
    expect(plan).not.toContain('capture-task-batch-add-mobile.js');
    expect([...plan,...mobile].filter((file:string)=>file.startsWith('capture-')).sort()).toEqual(manifest.scripts.filter(entry=>entry.kind==='capture').map(entry=>entry.file).sort());
  });
  it('现役旅程与截图的输出不绑定主库或当前机器路径', () => {
    for (const entry of manifest.scripts.filter(item=>item.kind!=='retired')) {
      const source = readFileSync(join(qa,entry.file),'utf8');
      expect(source,entry.file).not.toMatch(/\b(?:const|let)\s+(?:output|root|captureRoot)\s*=[^\n]*[A-Za-z]:[\/\\]/);
    }
  });
  it('退役脚本和循环依赖被拒绝', () => {
    expect(()=>shell("$r=[pscustomobject]@{file='capture-retired.js';kind='retired';reason='合成退役项'};Get-QaSuitePlan -Manifest ([pscustomobject]@{scripts=@($r)}) -Scripts @('capture-retired.js')")).toThrow();
    expect(()=>shell("$m.scripts[0]|Add-Member requires @('test-workbench-v2.js');Get-QaSuitePlan -Manifest $m")).toThrow();
  });
  it('缺失断言、数量不符和禁止访问不能被报告为通过', () => {
    for (const result of ['@{passed=0;results=@()}','@{passed=160;results=@("one")}','@{passed=160;results=@(1..160);access=@{blocked=1;broadEnumeration=0}}']) {
      expect(()=>shell(`Assert-QaJourneyResult -Entry $m.scripts[0] -Result (${result})`)).toThrow();
    }
    expect(shell('Assert-QaJourneyResult -Entry $m.scripts[0] -Result @{passed=160;results=@(1..160);access=@{blocked=0;broadEnumeration=0}};"accepted"')).toContain('accepted');
  });
  it('布尔通过标记不能代替断言计数', () => {
    const run = "Assert-QaJourneyResult -Entry @{file='probe';kind='journey';minimumAssertions=2} -Result ";
    expect(()=>shell(run+"@{passed=$true;results=@('a')}")).toThrow();
    expect(()=>shell(run+"@{passed=$false;results=@('a','b')}")).toThrow();
    expect(shell(run+"@{passed=$true;results=@('a','b')};'accepted'")).toContain('accepted');
  });
  it('跳过项明确返回附条件状态，失败不会被跳过掩盖', () => {
    expect(shell("Get-QaSuiteOutcome -Results @(@{status='passed';skipped=@()})").trim()).toBe('passed');
    expect(shell("Get-QaSuiteOutcome -Results @(@{status='passed';skipped=@('需要单独验证')})").trim()).toBe('passed_with_skips');
    expect(shell("Get-QaSuiteOutcome -Results @(@{status='failed';skipped=@('未执行')})").trim()).toBe('failed');
  });
  it('每轮独立读取的访问证据不能缺失或包含禁止调用', () => {
    expect(()=>shell('Assert-QaAccessResult -Result @{}')).toThrow();
    expect(()=>shell('Assert-QaAccessResult -Result @{blocked=1;broadEnumeration=0}')).toThrow();
    expect(shell('Assert-QaAccessResult -Result @{blocked=0;broadEnumeration=0};"accepted"')).toContain('accepted');
  });
});
