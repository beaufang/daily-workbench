import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_CATEGORIES = ['重点更新', '新增', '改进', '修复', '变更与迁移'];

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const VERSION_HEADER_RE = /^##\s+\[([^\]]+)\](?:\s*-\s*(\d{4}-\d{2}-\d{2}))?\s*$/;
const CATEGORY_HEADER_RE = /^###\s+(.+?)\s*$/;
const PLACEHOLDER_RE = /(?:^|[\s:：(\[（，。])(?:TBD|TODO|WIP|FIXME|待补充|待填写|待完善|待定|暂略|暂无|暂无更新|同上)(?:$|[\s.,，。!?！？\])）])/i;
const RAW_COMMIT_RE = /^(?:feat|fix|chore|style|refactor|docs|test|ci|build|perf|revert)(?:\([^)]+\))?!?:\s*/i;
const COMPARE_LINK_RE = /(?:full\s+changelog|\/compare\/)/i;
const CHINESE_RE = /[\u4e00-\u9fff]/;
const UNRELEASED = 'Unreleased';
const rootDefault = fileURLToPath(new URL('../', import.meta.url));

function isValidDate(text) {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseChangelog(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  const errors = [];
  const seen = new Set();
  let current = null;
  let fenced = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      if (current) current.lines.push(line);
      continue;
    }
    if (!fenced && line.startsWith('## ')) {
      const match = line.match(VERSION_HEADER_RE);
      if (!match) {
        errors.push(`第 ${i + 1} 行版本标题格式错误，应为 ## [X.Y.Z] - YYYY-MM-DD 或 ## [Unreleased]：${line}`);
        current = null;
        continue;
      }
      const [, version, date] = match;
      if (seen.has(version)) {
        errors.push(`版本号 [${version}] 在 CHANGELOG.md 中重复出现`);
      }
      seen.add(version);
      if (version !== UNRELEASED) {
        if (!SEMVER_RE.test(version)) {
          errors.push(`版本号 [${version}] 不符合无 v 前缀 SemVer（X.Y.Z）`);
        }
        if (!isValidDate(date)) {
          errors.push(`版本 [${version}] 缺少合法发布日期（YYYY-MM-DD）`);
        }
      }
      current = { version, date: date || null, line: i + 1, lines: [] };
      sections.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }

  for (const section of sections) {
    section.body = section.lines.join('\n').trim();
  }
  return { sections, errors };
}

function checkTextQuality(text, label, errors) {
  const cleaned = text.replace(/\*\*/g, '').replace(/`/g, '').trim();
  if (cleaned.length < 8) {
    errors.push(`${label}过短（至少 8 个字符），请写清对用户的实际变化：${text}`);
  }
  if (!CHINESE_RE.test(cleaned)) {
    errors.push(`${label}必须使用简体中文编写，面向中文用户直接阅读：${text}`);
  }
  if (PLACEHOLDER_RE.test(cleaned)) {
    errors.push(`${label}包含占位词（如 TBD/TODO/待补充）：${text}`);
  }
  if (RAW_COMMIT_RE.test(cleaned)) {
    errors.push(`${label}不得直接粘贴 Git 提交前缀（如 feat:/fix:/chore:）：${text}`);
  }
  if (COMPARE_LINK_RE.test(cleaned)) {
    errors.push(`${label}不得包含对比链接或 Full Changelog（由发版流水线自动追加）：${text}`);
  }
}

export function validateReleaseSection(markdown, version, options = {}) {
  const { allowHistorical = false } = options;
  const { sections, errors: parseErrors } = parseChangelog(markdown);
  const errors = [...parseErrors];
  const section = sections.find(item => item.version === version);

  if (!section) {
    errors.push(`CHANGELOG.md 缺少版本 [${version}] 的更新说明（格式：## [${version}] - YYYY-MM-DD）`);
    return { ok: false, errors, section: null };
  }

  const released = sections.filter(item => item.version !== UNRELEASED);
  if (!allowHistorical && released[0]?.version !== version) {
    errors.push(`版本 [${version}] 必须位于已发布版本的最顶部（当前顶部为 [${released[0]?.version || '无'}]）`);
  }

  const leadLines = [];
  const categories = [];
  const seenCategories = new Set();
  let currentCategory = null;
  let fenced = false;

  for (const line of section.lines) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const trimmed = line.trim();
    if (!trimmed) continue;

    const categoryMatch = line.match(CATEGORY_HEADER_RE);
    if (categoryMatch) {
      const title = categoryMatch[1].trim();
      if (!ALLOWED_CATEGORIES.includes(title)) {
        errors.push(`版本 [${version}] 使用了未允许的分类标题「${title}」，仅允许：${ALLOWED_CATEGORIES.join(' / ')}`);
      }
      if (seenCategories.has(title)) {
        errors.push(`版本 [${version}] 的分类标题「${title}」重复`);
      }
      seenCategories.add(title);
      currentCategory = { title, bullets: [] };
      categories.push(currentCategory);
      continue;
    }

    if (!currentCategory) {
      if (/^[-*]\s+/.test(trimmed)) {
        errors.push(`版本 [${version}] 导语应为简短自然段，不要在分类标题前直接写列表项：${trimmed}`);
      } else {
        leadLines.push(trimmed);
      }
      continue;
    }

    if (/^-\s+/.test(line)) {
      currentCategory.bullets.push(line.replace(/^-\s+/, '').trim());
    } else if (/^\*\s+/.test(line)) {
      errors.push(`版本 [${version}] 分类「${currentCategory.title}」请统一使用「- 」作为列表符号：${trimmed}`);
    } else if (/^\s+[-*]\s+/.test(line)) {
      const sub = trimmed.replace(/^[-*]\s+/, '').trim();
      checkTextQuality(sub, `版本 [${version}] 分类「${currentCategory.title}」子条目`, errors);
    }
  }

  const lead = leadLines.join(' ').trim();
  if (!lead) {
    errors.push(`版本 [${version}] 缺少版本导语（在第一个 ### 分类前用 1-2 句话概括本次最核心的变化）`);
  } else {
    checkTextQuality(lead, `版本 [${version}] 导语`, errors);
    if (lead.replace(/\*\*/g, '').replace(/`/g, '').trim().length < 10) {
      errors.push(`版本 [${version}] 导语过短（至少 10 个字符），请简明概括本次核心价值`);
    }
  }

  if (categories.length === 0) {
    errors.push(`版本 [${version}] 至少需要一个三级分类（${ALLOWED_CATEGORIES.join(' / ')}）`);
  }

  for (const category of categories) {
    if (category.bullets.length === 0) {
      errors.push(`版本 [${version}] 分类「${category.title}」不能为空，至少包含一条用户可见变更`);
    }
    for (const bullet of category.bullets) {
      checkTextQuality(bullet, `版本 [${version}] 分类「${category.title}」条目`, errors);
    }
  }

  return { ok: errors.length === 0, errors, section };
}

export function extractReleaseNotes(markdown, version, options = {}) {
  const { repo = '', prevTag = '', allowHistorical = false } = options;
  const result = validateReleaseSection(markdown, version, { allowHistorical });
  if (!result.ok) {
    throw Error(`版本 [${version}] 更新日志校验未通过：\n- ${result.errors.join('\n- ')}`);
  }
  const parts = [result.section.body];
  if (repo && prevTag) {
    parts.push('---', `**完整代码对比**：https://github.com/${repo}/compare/${prevTag}...${version}`);
  }
  return `${parts.join('\n\n')}\n`;
}

export function validateChangelogFile(root = rootDefault, versionOverride = '') {
  const manifestPath = resolve(root, 'manifest.json');
  const packagePath = resolve(root, 'package.json');
  const versionsPath = resolve(root, 'versions.json');
  const changelogPath = resolve(root, 'CHANGELOG.md');

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  const versions = JSON.parse(readFileSync(versionsPath, 'utf8'));

  const errors = [];
  if (!SEMVER_RE.test(manifest.version || '')) {
    errors.push(`manifest.json 的 version（${manifest.version}）不符合 X.Y.Z 格式`);
  }
  if (pkg.version !== manifest.version) {
    errors.push(`package.json 版本（${pkg.version}）与 manifest.json（${manifest.version}）不一致`);
  }
  if (versions[manifest.version] !== manifest.minAppVersion) {
    errors.push(`versions.json 缺少 ${manifest.version}: ${manifest.minAppVersion} 映射`);
  }
  if (!existsSync(changelogPath)) {
    errors.push('仓库根目录缺少 CHANGELOG.md');
  } else {
    const markdown = readFileSync(changelogPath, 'utf8');
    const targetVersion = versionOverride || manifest.version;
    const result = validateReleaseSection(markdown, targetVersion, { allowHistorical: Boolean(versionOverride) });
    errors.push(...result.errors);
  }

  if (errors.length) {
    throw Error(`更新日志与版本元数据校验失败（规范见 docs/release-changelog.md）：\n- ${errors.join('\n- ')}`);
  }
  return { version: versionOverride || manifest.version };
}

function parseArgs(argv) {
  const parsed = { mode: 'check', version: '', out: '', repo: '', prevTag: '', root: rootDefault, allowHistorical: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') parsed.mode = 'check';
    else if (arg === '--extract') { parsed.mode = 'extract'; parsed.version = argv[++i] || ''; }
    else if (arg === '--version') parsed.version = argv[++i] || '';
    else if (arg === '--out') parsed.out = argv[++i] || '';
    else if (arg === '--repo') parsed.repo = argv[++i] || '';
    else if (arg === '--prev-tag') parsed.prevTag = argv[++i] || '';
    else if (arg === '--root') parsed.root = resolve(argv[++i] || rootDefault);
    else if (arg === '--allow-historical') parsed.allowHistorical = true;
    else throw Error(`未知参数：${arg}`);
  }
  return parsed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.mode === 'extract') {
      if (!args.version) throw Error('用法：node scripts/changelog.mjs --extract <version> [--out <file>] [--repo <owner/repo>] [--prev-tag <tag>]');
      const changelogPath = resolve(args.root, 'CHANGELOG.md');
      if (!existsSync(changelogPath)) throw Error('仓库根目录缺少 CHANGELOG.md');
      const markdown = readFileSync(changelogPath, 'utf8');
      const notes = extractReleaseNotes(markdown, args.version, { repo: args.repo, prevTag: args.prevTag, allowHistorical: args.allowHistorical });
      if (args.out) writeFileSync(resolve(args.out), notes, 'utf8');
      else process.stdout.write(notes);
    } else {
      const { version } = validateChangelogFile(args.root, args.version);
      console.log(`[changelog] 版本 ${version} 更新日志与元数据校验通过`);
    }
  } catch (error) {
    console.error(`[changelog] ${error.message}`);
    process.exitCode = 1;
  }
}
