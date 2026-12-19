import { Parser } from 'htmlparser2';
import { marked } from 'marked';

export function metadataErrors(manifest, versions, pkg, lock) {
  const { version, minAppVersion } = manifest;
  const errors = [];
  const valid = value => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);
  if (!valid(version) || [pkg.version, lock.version, lock.packages?.['']?.version].some(v => v !== version)) {
    errors.push('manifest.json, package.json and package-lock.json must declare the same release version.');
  }
  if (!valid(minAppVersion) || versions[version] !== minAppVersion) {
    errors.push(`versions.json must map ${version} to manifest.minAppVersion (${minAppVersion}).`);
  }
  return errors;
}

export function checkReadme(markdown, file = 'README.md') {
  const errors = [];
  let codeDepth = 0;
  const html = new Parser({
    onopentag(tag, attrs) {
      if (tag === 'code' || tag === 'pre') codeDepth++;
      if (codeDepth) return;
      const url = tag === 'a' ? attrs.href : tag === 'img' ? attrs.src : undefined;
      if (url === undefined) return;
      const target = url.trim();
      if (tag === 'a' && /^(#|mailto:|tel:)/i.test(target)) return;
      if (!/^https?:\/\//i.test(target) || !URL.canParse(target)) {
        errors.push(`${file}: use an absolute URL for <${tag}> (${url})`);
      }
    },
    onclosetag(tag) {
      if (tag === 'code' || tag === 'pre') codeDepth--;
    },
  });
  html.end(marked.parse(markdown, { async: false }));
  const linked = /\]\([^)\s]*README\.en\.md|^\[[^\]]+\]:\s*\S*README\.en\.md/m.test(markdown);
  const warnings = file === 'README.md' && !linked
    ? ['README.md: link README.en.md near the top so the English README stays reachable.']
    : [];
  return { errors, warnings };
}
