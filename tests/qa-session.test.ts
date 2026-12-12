import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const plugin = resolve(__dirname, '..');
const repo = plugin;
const library = join(plugin, 'qa/session-lib.ps1');
const temporary: string[] = [];
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const temp = () => { const path = mkdtempSync(join(tmpdir(), 'home-qa-session-')); temporary.push(path); return path; };
const run = (code: string, env: Record<string, string> = {}) => spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
  `$ErrorActionPreference='Stop'\n$WarningPreference='SilentlyContinue'\n. ${quote(library)}\n${code}`,
], { encoding: 'utf8', timeout: 30_000, windowsHide: true, env: { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), ...env } });
const json = (output: string) => JSON.parse(output.trim().split(/\r?\n/).at(-1)!);

afterEach(() => {
  for (const path of temporary.splice(0)) {
    if (!resolve(path).startsWith(resolve(tmpdir()) + sep)) throw Error('Refusing cleanup outside temporary directory');
    rmSync(path, { recursive: true, force: true });
  }
});

describe.runIf(process.platform === 'win32')('QA 会话', () => {
  it('PowerShell 5.1 在入口拒绝，尚未执行任何 CLI 操作', () => {
    const result = spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',library],{encoding:'utf8',timeout:15000,windowsHide:true});
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('7.3');
  });
  it('验收源、提交、构建和部署指纹的任一变化均令证据失效', () => {
    const result = run(`
$before=[pscustomobject]@{commit='one';sourceHash='source';artifacts=@{main='hash'};deploymentHash='deploy'}
$rejected=@()
foreach($name in @('commit','sourceHash','artifacts','deploymentHash')) {
 $after=$before|ConvertTo-Json|ConvertFrom-Json
 $after.$name=if($name -eq 'artifacts'){@{main='changed'}}else{'changed'}
 try {Assert-QaAcceptanceUnchanged -Before $before -After $after;$rejected+=$false}catch{$rejected+=$_.Exception.Message.Contains('证据失效')}
}
Assert-QaAcceptanceUnchanged -Before $before -After $before
@{rejected=$rejected}|ConvertTo-Json -Compress`);
    expect(result.status,result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({rejected:[true,true,true,true]});
  });
  it('主检出与其子路径在创建租约前被拒绝', () => {
    const result = run(`
$rejected=@()
foreach($path in @(${quote(repo)},${quote(join(repo, 'Notes'))},${quote(join(repo, 'qa/..'))})) {
 try { $lease=Enter-QaLease -VaultPath $path; Exit-QaLease $lease; $rejected+=$false } catch { $rejected+=$_.Exception.Message.Contains('Refusing') }
}
@{rejected=$rejected;lock=(Test-Path -LiteralPath ${quote(join(repo, '.qa-session.lock'))});lease=(Test-Path -LiteralPath ${quote(join(repo, '.qa-lease.json'))})}|ConvertTo-Json -Compress`);
    expect(result.status, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({ rejected: [true, true, true], lock: false, lease: false });
  }, 30_000);

  it('源码改变但构建未变时，收尾仍能识别验收漂移', () => {
    const root=temp(), build=join(root,'build'), vault=join(root,'vault'), deployed=join(vault,'.obsidian/plugins/daily-workbench');
    mkdirSync(join(build,'src'),{recursive:true});mkdirSync(deployed,{recursive:true});
    for(const name of ['main.js','manifest.json','styles.css']){writeFileSync(join(build,name),name);writeFileSync(join(deployed,name),name);}
    writeFileSync(join(build,'src/one.ts'),'const a=1;');
    const result=run(`
git -C ${quote(build)} init -q
if($LASTEXITCODE){throw 'git init failed'}
git -C ${quote(build)} -c user.name=Test -c user.email=test@example.invalid -c commit.gpgsign=false -c core.hooksPath= commit -q --allow-empty -m baseline
if($LASTEXITCODE){throw 'git commit failed'}
$sourceHash=Get-QaSourceHash -BuildDirectory ${quote(build)}
$artifacts=[ordered]@{}
foreach($name in @('main.js','manifest.json','styles.css')){$artifacts[$name]=(Get-FileHash -LiteralPath (Join-Path ${quote(build)} $name)).Hash}
@{sourceHash=$sourceHash;artifacts=$artifacts}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath ${quote(join(build,'build-info.json'))}
@{sourceHash=$sourceHash}|ConvertTo-Json|Set-Content -LiteralPath ${quote(join(vault,'.qa-build.json'))}
$before=Get-QaAcceptanceState -BuildDirectory ${quote(build)} -VaultPath ${quote(vault)}
[System.IO.File]::WriteAllText(${quote(join(build,'src/one.ts'))},'const a=2;')
$rejected=$false
try{$null=Get-QaAcceptanceState -BuildDirectory ${quote(build)} -VaultPath ${quote(vault)}}catch{$rejected=$_.Exception.Message.Contains('构建后源码已变化')}
@{rejected=$rejected}|ConvertTo-Json -Compress`);
    expect(result.status,result.stderr).toBe(0);expect(json(result.stdout)).toEqual({rejected:true});
  },30000);
  it('独占文件锁阻止另一进程抢占，释放后可以再次取得', () => {
    const vault = temp();
    const result = run(`
$lease=Enter-QaLease -VaultPath ${quote(vault)} -OwnerLabel first
try {
 $job=Start-Job -ScriptBlock {param($lib,$vault) . $lib; try {$other=Enter-QaLease -VaultPath $vault -Force; Exit-QaLease $other; return $false} catch {return $_.Exception.Message.Contains('活跃会话')} } -ArgumentList ${quote(library)},${quote(vault)}
 $null=Wait-Job $job -Timeout 15
 $blocked=[bool](Receive-Job $job)
 Remove-Job $job -Force
 $unchanged=(Get-Content -Raw -LiteralPath $lease.LeasePath|ConvertFrom-Json).token -eq $lease.Token
} finally {Exit-QaLease $lease}
$next=Enter-QaLease -VaultPath ${quote(vault)}
Exit-QaLease $next
@{blocked=$blocked;unchanged=$unchanged;released=(-not(Test-Path -LiteralPath ${quote(join(vault, '.qa-lease.json'))}))}|ConvertTo-Json -Compress`);
    expect(result.status, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({ blocked: true, unchanged: true, released: true });
  }, 30_000);

  it('释放只删除自己 token 对应的元数据', () => {
    const vault = temp();
    const result = run(`
$lease=Enter-QaLease -VaultPath ${quote(vault)}
@{token='replacement';at=(Get-Date).ToString('o')}|ConvertTo-Json|Set-Content -LiteralPath $lease.LeasePath
Exit-QaLease $lease
$token=(Get-Content -Raw -LiteralPath $lease.LeasePath|ConvertFrom-Json).token
$next=Enter-QaLease -VaultPath ${quote(vault)} -Force
Exit-QaLease $next
@{token=$token;reacquired=$true}|ConvertTo-Json -Compress`);
    expect(result.status, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({ token: 'replacement', reacquired: true });
  }, 30_000);

  it('尊重旧运行器的鲜活租约', () => {
    const vault = temp();
    writeFileSync(join(vault, '.qa-lease.json'), JSON.stringify({ owner: 'legacy', at: new Date().toISOString() }));
    const result = run(`try {$lease=Enter-QaLease -VaultPath ${quote(vault)}; Exit-QaLease $lease; throw 'unexpected success'} catch {if(-not $_.Exception.Message.Contains('已被占用')){throw}; @{blocked=$true}|ConvertTo-Json -Compress}`);
    expect(result.status, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({ blocked: true });
    expect(JSON.parse(readFileSync(join(vault, '.qa-lease.json'), 'utf8')).owner).toBe('legacy');
  }, 30_000);

  it('识别错误、失败断言、非 JSON 与超时，并保留原始文本', () => {
    const failures = ['', 'not JSON', 'null', 'true', '[]', '{"error":"boom"}', '{"errors":["reset failed"]}', '{"failed":1}', '{"ok":false}', '{"checks":[{"label":"bad","pass":false}]}', '{"assertions":[{"ok":false}]}'];
    const result = run(`
$inputs=${quote(JSON.stringify(failures))}|ConvertFrom-Json
$rejected=@();$raw=$true
foreach($inputText in $inputs){try{$null=ConvertFrom-QaEvalOutput -Output $inputText;$rejected+=$false}catch{$rejected+=$true;$raw=$raw -and $_.Exception.Data['QaOutput'] -eq $inputText}}
try{$null=ConvertFrom-QaEvalOutput -Output '{}' -TimedOut;$timedOut=$false}catch{$timedOut=$true}
$valid=ConvertFrom-QaEvalOutput -Output '=> {"passed":3,"failed":0,"checks":[{"pass":true}]}'
@{rejected=$rejected;raw=$raw;timedOut=$timedOut;passed=$valid.passed}|ConvertTo-Json -Compress`);
    expect(result.status, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({ rejected: failures.map(() => true), raw: true, timedOut: true, passed: 3 });
  }, 30_000);

  it('只接受显式结果之前的 CLI 警告，错误与失败检查仍被拒绝', () => {
    const valid = ['[warn] [tasks.Cache] synthetic warning\n=> {"passed":2}', '[warn] one\n[warn] two\n=> {"ok":true}'];
    const invalid = ['[warn] warning\n{"ok":true}', 'Error: boom\n=> {"ok":true}', '[warn] warning\n=> {"error":"boom"}', '[warn] warning\n=> {"checks":[{"pass":false}]}', '[warn] warning\n=> {"passed":2}\nextra log', '[warn] warning\n=> {}\n=> {}'];
    const result = run(`
$accepted=@();foreach($text in (${quote(JSON.stringify(valid))}|ConvertFrom-Json)){$value=ConvertFrom-QaEvalOutput -Output $text;$accepted+=($value.passed -eq 2 -or $value.ok -eq $true)}
$rejected=@();$raw=$true;foreach($text in (${quote(JSON.stringify(invalid))}|ConvertFrom-Json)){try{$null=ConvertFrom-QaEvalOutput -Output $text;$rejected+=$false}catch{$rejected+=$true;$raw=$raw -and $_.Exception.Data['QaOutput'] -eq $text}}
@{accepted=$accepted;rejected=$rejected;raw=$raw}|ConvertTo-Json -Compress`);
    expect(result.status, result.stderr).toBe(0);
    expect(json(result.stdout)).toEqual({ accepted: [true,true], rejected: invalid.map(()=>true), raw:true });
  }, 30_000);

  it('三件套核对能发现同一 main.js 下的样式与 manifest 漂移', () => {
    const root = temp(), build = join(root, 'build'), vault = join(root, 'vault');
    const deployed = join(vault, '.obsidian/plugins/daily-workbench');
    mkdirSync(build, { recursive: true }); mkdirSync(deployed, { recursive: true });
    for (const name of ['main.js', 'manifest.json', 'styles.css']) { writeFileSync(join(build, name), name); writeFileSync(join(deployed, name), name); }
    writeFileSync(join(deployed, 'styles.css'), 'old style'); writeFileSync(join(deployed, 'manifest.json'), 'old manifest');
    const result = run(`$match=Test-QaArtifactMatch -BuildDirectory ${quote(build)} -VaultPath ${quote(vault)};@{ok=$match.Ok;findings=@($match.Findings)}|ConvertTo-Json -Compress`);
    expect(result.status, result.stderr).toBe(0);
    const value = json(result.stdout);
    expect(value.ok).toBe(false);
    expect(value.findings).toHaveLength(2);
    expect(value.findings.join(' ')).toContain('styles.css'); expect(value.findings.join(' ')).toContain('manifest.json');
  }, 30_000);

  it.each(['target-error', 'reset-error', 'job-error', 'success'])('运行器处理 %s，执行收尾并释放租约', mode => {
    const root = temp(), vault = join(root, 'vault'), output = join(root, 'evidence');
    mkdirSync(vault);
    const calls = join(root, 'calls.txt'), cli = join(root, 'mock-cli.ps1');
    writeFileSync(cli, `param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Arguments)
if($Arguments -contains 'info=path'){Write-Output $env:QA_SESSION_TEST_VAULT;exit 0}
$code=$Arguments -join ' '
$phase=if($code.Contains('reset-state.js')){'reset'}elseif($code.Contains('close-tabs.js') -and $code.Contains('qa-runtime.js')){'teardown'}elseif($code.Contains('close-tabs.js')){'close-tabs'}elseif($code.Contains('qa-runtime.js') -and $code.Contains('.restore()')){'restore'}else{'target'}
Add-Content -LiteralPath $env:QA_SESSION_TEST_CALLS -Value $phase
if($phase -eq 'target' -and $env:QA_SESSION_TEST_MODE -eq 'job-error'){throw 'synthetic job failure'}
elseif($phase -eq 'target' -and $env:QA_SESSION_TEST_MODE -ne 'success'){Write-Output '{"error":"synthetic target failure"}'}
elseif($phase -eq 'reset' -and $env:QA_SESSION_TEST_MODE -eq 'reset-error'){Write-Output '{"errors":["synthetic reset failure"]}'}
else{Write-Output '{"ok":true}'}
exit 0
`);
    const result = run(`& ${quote(join(plugin, 'qa/Run-QaScript.ps1'))} -Script test-workbench-v2.js -VaultName synthetic -VaultPath ${quote(vault)} -OutputDirectory ${quote(output)} -TimeoutSec 10`, {
      OBSIDIAN_CLI: cli, QA_SESSION_TEST_VAULT: vault, QA_SESSION_TEST_CALLS: calls, QA_SESSION_TEST_MODE: mode,
    });
    if (mode === 'success') expect(result.status, result.stderr).toBe(0);
    else {
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(mode === 'reset-error' ? 'synthetic reset failure' : mode === 'job-error' ? 'synthetic job failure' : 'synthetic target failure');
    }
    const observed = readFileSync(calls, 'utf8').trim().split(/\r?\n/);
    expect(observed).toEqual(mode === 'reset-error' ? ['reset', 'teardown'] : ['reset', 'target', 'teardown']);
    expect(existsSync(join(vault, '.qa-lease.json'))).toBe(false);
    expect(existsSync(join(output, 'test-workbench-v2.js.result.json'))).toBe(mode === 'success');
    expect(existsSync(join(output, 'test-workbench-v2.js.failure.json'))).toBe(mode !== 'success');
    if (mode === 'success') expect(JSON.parse(readFileSync(join(output, 'test-workbench-v2.js.result.json'), 'utf8').replace(/^\uFEFF/, ''))).toEqual({ ok: true });
    else if (mode !== 'job-error') expect(readFileSync(join(output, 'test-workbench-v2.js.result.txt'), 'utf8')).toContain('synthetic');
  }, 30_000);
});
