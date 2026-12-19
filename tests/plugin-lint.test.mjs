import { describe, expect, it, vi } from 'vitest';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';
import { checkReadme, metadataErrors } from '../scripts/plugin-metadata.mjs';

describe('社区插件检查', () => {
  it('在 CI 环境用内存样例校验类型解析、最低版本、静态样式和插件卸载范围', async ({ onTestFinished }) => {
    vi.stubEnv('CI', 'true');
    onTestFinished(() => vi.unstubAllEnvs());
    const eslint = new ESLint({
      overrideConfig: {
        languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
        rules: { 'obsidianmd/no-unsupported-api': ['error', { minAppVersion: '1.8.0' }] },
      },
    });
    const [result] = await eslint.lintText(`
      import { Plugin as Base, getLanguage } from 'obsidian';
      getLanguage();
      declare const el: HTMLElement, flag: boolean, h: string;
      el.setCssProps({ 'overflow-y': flag ? 'auto' : 'hidden' });
      el.style.display = flag ? 'block' : 'none';
      el.style.height = flag ? h : 'auto';
      el.setCssProps({ '--h': flag ? '1' : '2' });
      el.setCssStyles({ height: h });
      el.style.width = '100%';
      void /[\\[]/;
      void /a  b/;
      el.ownerDocument.createElement('span');
      const doc = el.ownerDocument;
      doc.createDocumentFragment();
      void (el as HTMLElement);
      declare const ev: KeyboardEvent;
      void ev.keyCode;
      const unused = 1;
      export class Example extends Base {
        onunload() {
          this.app.workspace.detachLeavesOfType('direct');
          for (const name of ['a']) this.app.workspace.detachLeavesOfType(name);
          if (flag) { this.app.workspace.detachLeavesOfType('nested'); }
        }
        close() { this.app.workspace.detachLeavesOfType('ok'); }
      }
      export class Other { onunload() { if (flag) this.detachLeavesOfType('ok'); } }
    `, { filePath: 'src/main.ts' });
    expect(result.messages.filter(m => m.severity === 2).map(m => m.ruleId)).toEqual([
      'obsidianmd/no-unsupported-api',
      'local/no-conditional-static-style',
      'local/no-conditional-static-style',
      'obsidianmd/no-static-styles-assignment',
      'no-useless-escape',
      'no-regex-spaces',
      'no-restricted-syntax',
      'no-restricted-syntax',
      '@typescript-eslint/no-unnecessary-type-assertion',
      '@typescript-eslint/no-deprecated',
      '@typescript-eslint/no-unused-vars',
      'obsidianmd/detach-leaves',
      'local/no-nested-detach',
      'local/no-nested-detach',
    ]);
  }, 60000);

  it('重复属性阻断检查，允许用 @supports 提供兼容回退', async () => {
    const css = await stylelint.lint({ code: '.a { height:100vh; height:100dvh; max-height:100vh; max-height:100dvh; }' });
    expect(css.errored).toBe(true);
    expect(css.results[0].warnings.map(w => w.rule)).toEqual(Array(2).fill('declaration-block-no-duplicate-properties'));
    expect((await stylelint.lint({ code: '.a { height:100vh; } @supports (height:100dvh) { .a { height:100dvh; } }' })).errored).toBe(false);
  });

  it('样式建议只警告', async () => {
    const css = await stylelint.lint({ code: '.a:has(.b) { color: red !important; }' });
    expect(css.errored).toBe(false);
    expect(css.results[0].warnings.map(w => w.rule).sort()).toEqual([
      'declaration-no-important', 'selector-pseudo-class-disallowed-list',
    ]);
  });

  it('社区审查会标记的浏览器特性只警告，单词简写写法不触发', async () => {
    const flagged = await stylelint.lint({ code: '.a { text-decoration:underline; text-decoration-color:red; } .b { text-decoration:underline dotted; }' });
    expect(flagged.errored).toBe(false);
    expect(flagged.results[0].warnings.map(w => [w.rule, w.line, w.severity])).toEqual([
      ['plugin/no-unsupported-browser-features', 1, 'warning'], ['plugin/no-unsupported-browser-features', 1, 'warning'],
    ]);
    expect((await stylelint.lint({ code: '.a { text-decoration:line-through; } .b { color:red; }' })).results[0].warnings).toEqual([]);
  });

  it('根文档检查引用式链接和 HTML，放行锚点、绝对链接和代码示例', () => {
    const ok = '[top](#top) [docs](https://example.org/doc) `[demo](local)`\n\n~~~\n![a](a.png)\n~~~';
    expect(checkReadme(ok).errors).toEqual([]);
    const bad = '![a](./a.png) [doc][ref] <img src="/b.png">\n\n[ref]: docs/help.md';
    expect(checkReadme(bad).errors).toHaveLength(3);
    expect(checkReadme('中文说明')).toMatchObject({ errors: [], warnings: [expect.any(String)] });
  });

  it('当前版本必须映射到声明的最低版本，并与 npm 版本一致', () => {
    const pkg = { version: '1.0.0' };
    const manifest = { ...pkg, minAppVersion: '1.8.7' };
    const lock = { ...pkg, packages: { '': pkg } };
    const versions = { '1.0.0': '1.8.7' };
    expect(metadataErrors(manifest, versions, pkg, lock)).toEqual([]);
    expect(metadataErrors(manifest, {}, pkg, lock)).toHaveLength(1);
    expect(metadataErrors(manifest, versions, pkg, { ...lock, version: '1.0.1' })).toHaveLength(1);
  });
});
