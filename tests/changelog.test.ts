import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error
import { extractReleaseNotes, parseChangelog, validateChangelogFile, validateReleaseSection } from '../scripts/changelog.mjs';

const temporary: string[] = [];
const validMarkdown = [
  '# 更新日志',
  '',
  '## [Unreleased]',
  '',
  '## [0.67.5] - 2026-12-15',
  '',
  '本次更新优化了工作台任务检索体验，并修复了多窗口下的焦点问题。',
  '',
  '### 新增',
  '- **按标签快速筛选任务**：在任务栏顶部新增标签筛选入口，可一键聚焦当前主题相关待办。',
  '',
  '### 修复',
  '- **独立窗口快捷输入**：修复弹出窗口中快捷格式化后撤销失效的问题。',
  '',
].join('\n');

function repoFixture(overrides: Partial<{ manifestVersion: string; packageVersion: string; minAppVersion: string; changelog: string | null }> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'home-changelog-'));
  temporary.push(root);
  const manifestVersion = overrides.manifestVersion ?? '0.67.5';
  const packageVersion = overrides.packageVersion ?? manifestVersion;
  const minAppVersion = overrides.minAppVersion ?? '1.8.7';
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({ id: 'daily-workbench', version: manifestVersion, minAppVersion }, null, 2));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'daily-workbench', version: packageVersion }, null, 2));
  writeFileSync(join(root, 'versions.json'), JSON.stringify({ [manifestVersion]: minAppVersion }, null, 2));
  if (overrides.changelog !== null) {
    writeFileSync(join(root, 'CHANGELOG.md'), overrides.changelog ?? validMarkdown, 'utf8');
  }
  return root;
}

afterEach(() => {
  for (const root of temporary.splice(0)) {
    if (!resolve(root).startsWith(resolve(tmpdir()) + sep)) throw Error('Unsafe temporary path');
    rmSync(root, { recursive: true, force: true });
  }
});

describe('更新日志解析、校验与发布提取', () => {
  it('校验通过标准中文更新日志，并可提取附带代码对比链接的 Release 正文', () => {
    const result = validateReleaseSection(validMarkdown, '0.67.5');
    expect(result.ok, result.errors.join('\n')).toBe(true);
    const notes = extractReleaseNotes(validMarkdown, '0.67.5', { repo: 'beaufang/daily-workbench', prevTag: '0.67.4' });
    expect(notes).toContain('本次更新优化了工作台任务检索体验');
    expect(notes).toContain('### 新增');
    expect(notes).toContain('https://github.com/beaufang/daily-workbench/compare/0.67.4...0.67.5');
    expect(notes).not.toContain('## [0.67.5]');
  });

  it('拦截缺少版本、缺少导语、未允许分类、空分类和顺序错误', () => {
    expect(validateReleaseSection(validMarkdown, '0.67.6').ok).toBe(false);

    const noLead = '## [0.67.5] - 2026-12-15\n\n### 新增\n- **新功能**：补充了清晰的用户说明。';
    expect(validateReleaseSection(noLead, '0.67.5').errors.some((e: string) => e.includes('缺少版本导语'))).toBe(true);

    const badCategory = '## [0.67.5] - 2026-12-15\n\n本次更新完善了日常记录体验。\n\n### Added\n- **新功能**：补充了清晰的用户说明。';
    expect(validateReleaseSection(badCategory, '0.67.5').errors.some((e: string) => e.includes('未允许的分类标题'))).toBe(true);

    const emptyCategory = '## [0.67.5] - 2026-12-15\n\n本次更新完善了日常记录体验。\n\n### 新增\n\n### 修复\n- **修复问题**：解决了保存时偶发闪烁。';
    expect(validateReleaseSection(emptyCategory, '0.67.5').errors.some((e: string) => e.includes('不能为空'))).toBe(true);

    const wrongOrder = [
      '## [0.67.4] - 2026-12-13',
      '',
      '上个版本的中文说明内容。',
      '',
      '### 改进',
      '- **界面细节**：统一了弹窗按钮间距与对齐。',
      '',
      '## [0.67.5] - 2026-12-15',
      '',
      '新版本的中文说明内容。',
      '',
      '### 新增',
      '- **快捷筛选**：新增按状态一键筛选入口。',
    ].join('\n');
    expect(validateReleaseSection(wrongOrder, '0.67.5').errors.some((e: string) => e.includes('最顶部'))).toBe(true);
    expect(validateReleaseSection(wrongOrder, '0.67.5', { allowHistorical: true }).ok).toBe(true);
  });

  it('拦截原始 Git 提交前缀、占位词、纯英文条目和手写 Full Changelog', () => {
    const rawCommit = '## [0.67.5] - 2026-12-15\n\n本次更新带来长期目标能力。\n\n### 新增\n- feat(goals): add phase 1 长期目标打卡';
    expect(validateReleaseSection(rawCommit, '0.67.5').errors.some((e: string) => e.includes('Git 提交前缀'))).toBe(true);

    const placeholder = '## [0.67.5] - 2026-12-15\n\n本次更新带来长期目标能力。\n\n### 新增\n- **目标打卡**：TBD 待补充细节。';
    expect(validateReleaseSection(placeholder, '0.67.5').errors.some((e: string) => e.includes('占位词'))).toBe(true);

    const englishOnly = '## [0.67.5] - 2026-12-15\n\n本次更新带来长期目标能力。\n\n### 新增\n- Added quick check-in strip for goals.';
    expect(validateReleaseSection(englishOnly, '0.67.5').errors.some((e: string) => e.includes('简体中文'))).toBe(true);

    const compareDump = '## [0.67.5] - 2026-12-15\n\n**Full Changelog**: https://github.com/beaufang/daily-workbench/compare/0.67.4...0.67.5\n\n### 改进\n- **交互优化**：优化了列表滚动体验。';
    expect(validateReleaseSection(compareDump, '0.67.5').errors.some((e: string) => e.includes('对比链接'))).toBe(true);
  });

  it('忽略代码块内的标题字样并校验非法日期与重复版本', () => {
    const withCodeBlock = `${validMarkdown}\n\`\`\`md\n## 打卡\n- 2026-12-15 晨读\n\`\`\`\n`;
    expect(parseChangelog(withCodeBlock).sections.map((s: { version: string }) => s.version)).toEqual(['Unreleased', '0.67.5']);
    expect(validateReleaseSection(withCodeBlock, '0.67.5').ok).toBe(true);

    const badDate = '## [0.67.5] - 2026-02-30\n\n本次更新完善了日常记录体验。\n\n### 修复\n- **日期解析**：修复闰月日期校验逻辑。';
    expect(validateReleaseSection(badDate, '0.67.5').errors.some((e: string) => e.includes('合法发布日期'))).toBe(true);
  });

  it('仓库级校验同时核对版本元数据一致性和 CHANGELOG.md 存在性', () => {
    const okRoot = repoFixture();
    expect(validateChangelogFile(okRoot)).toEqual({ version: '0.67.5' });

    const mismatchRoot = repoFixture({ packageVersion: '0.67.4' });
    expect(() => validateChangelogFile(mismatchRoot)).toThrow('package.json 版本');

    const missingChangelog = repoFixture({ changelog: null });
    expect(() => validateChangelogFile(missingChangelog)).toThrow('缺少 CHANGELOG.md');
  });

  it('当前仓库自身的 CHANGELOG.md 符合现行发版规范', () => {
    const root = resolve(__dirname, '..');
    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    expect(validateChangelogFile(root)).toEqual({ version: manifest.version });
  });
});
