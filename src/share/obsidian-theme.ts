import { alphaColor } from './effects';
import { sans, type Theme } from './art';

export type Rgba = readonly [number, number, number, number];
export type Rgb = readonly [number, number, number];

const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

export function parseCssColor(raw: string | null | undefined): Rgba | null {
 if (!raw) return null;
 const value = raw.trim().toLowerCase();
 if (!value || value === 'transparent' || value === 'none') return null;
 const hex = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
 if (hex) {
  const s = hex[1];
  if (s.length === 3 || s.length === 4) {
   const r = parseInt(s[0] + s[0], 16);
   const g = parseInt(s[1] + s[1], 16);
   const b = parseInt(s[2] + s[2], 16);
   const a = s.length === 4 ? parseInt(s[3] + s[3], 16) / 255 : 1;
   return [r, g, b, clampUnit(a)];
  }
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  const a = s.length === 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1;
  return [r, g, b, clampUnit(a)];
 }
 const rgbMatch = /^rgba?\(\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/.exec(value);
 if (rgbMatch) {
  const channel = (token: string) => token.endsWith('%') ? clampByte(parseFloat(token) * 2.55) : clampByte(parseFloat(token));
  const alpha = rgbMatch[4] ? (rgbMatch[4].endsWith('%') ? clampUnit(parseFloat(rgbMatch[4]) / 100) : clampUnit(parseFloat(rgbMatch[4]))) : 1;
  return [channel(rgbMatch[1]), channel(rgbMatch[2]), channel(rgbMatch[3]), alpha];
 }
 const srgbMatch = /^color\(\s*srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+%?))?\s*\)$/.exec(value);
 if (srgbMatch) {
  const alpha = srgbMatch[4] ? (srgbMatch[4].endsWith('%') ? clampUnit(parseFloat(srgbMatch[4]) / 100) : clampUnit(parseFloat(srgbMatch[4]))) : 1;
  return [clampByte(parseFloat(srgbMatch[1]) * 255), clampByte(parseFloat(srgbMatch[2]) * 255), clampByte(parseFloat(srgbMatch[3]) * 255), alpha];
 }
 return null;
}

export function rgbToHex([r, g, b]: Rgb): string {
 return '#' + [r, g, b].map(n => clampByte(n).toString(16).padStart(2, '0')).join('');
}

export function compositeRgb([r, g, b, a]: Rgba, bg: Rgb): Rgb {
 if (a >= 0.999) return [r, g, b];
 return [
  clampByte(r * a + bg[0] * (1 - a)),
  clampByte(g * a + bg[1] * (1 - a)),
  clampByte(b * a + bg[2] * (1 - a)),
 ];
}

export function mixRgb(a: Rgb, b: Rgb, ratio: number): Rgb {
 const t = clampUnit(ratio);
 return [
  clampByte(a[0] * (1 - t) + b[0] * t),
  clampByte(a[1] * (1 - t) + b[1] * t),
  clampByte(a[2] * (1 - t) + b[2] * t),
 ];
}

export function relativeLuminance([r, g, b]: Rgb): number {
 const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
 };
 return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
 const l1 = relativeLuminance(a);
 const l2 = relativeLuminance(b);
 return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function ensureContrast(fg: Rgb, bg: Rgb, minRatio: number, dark: boolean): Rgb {
 if (contrastRatio(fg, bg) >= minRatio) return fg;
 const target: Rgb = dark ? [245, 247, 250] : [18, 22, 28];
 for (let step = 1; step <= 10; step++) {
  const candidate = mixRgb(fg, target, step * 0.1);
  if (contrastRatio(candidate, bg) >= minRatio) return candidate;
 }
 return target;
}

export function sanitizeFontStack(raw: string | null | undefined, fallback = sans): string {
 if (!raw) return fallback;
 const parts = raw
  .split(',')
  .map(part => part.trim())
  .filter(part => part && !part.includes('var(') && part !== '??' && !/^inherit|initial|unset|revert$/i.test(part));
 if (!parts.length) return fallback;
 return parts.join(', ') + ', ' + fallback;
}

function pickWeight(raw: string | null | undefined): string {
 const num = Number.parseInt((raw ?? '').trim(), 10);
 if (Number.isFinite(num) && num >= 500 && num <= 800) return String(Math.round(num / 100) * 100);
 return '700';
}

function cssVarColor(style: CSSStyleDeclaration, names: readonly string[]): Rgba | null {
 for (const name of names) {
  const parsed = parseCssColor(style.getPropertyValue(name));
  if (parsed && parsed[3] > 0.02) return parsed;
 }
 return null;
}

function opaqueOrFallback(value: Rgba | null, bg: Rgb, fallback: Rgb): Rgb {
 if (!value || value[3] <= 0.02) return fallback;
 return compositeRgb(value, bg);
}

function formatRgba([r, g, b, a]: Rgba): string {
 const alpha = Math.round(clampUnit(a) * 1000) / 1000;
 return `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${alpha})`;
}

export function obsidianFallbackTheme(dark = false): Theme {
 const paperRgb: Rgb = dark ? [30, 30, 30] : [255, 255, 255];
 const altRgb: Rgb = dark ? [24, 24, 24] : [246, 247, 249];
 const inkRgb: Rgb = dark ? [220, 221, 222] : [31, 35, 40];
 const mutedRgb: Rgb = dark ? [154, 160, 166] : [101, 109, 118];
 const accentRgb: Rgb = dark ? [122, 162, 247] : [43, 125, 233];
 const codeBgRgb: Rgb = dark ? [39, 41, 46] : [243, 245, 248];
 const paper = rgbToHex(paperRgb);
 const paperAlt = rgbToHex(mixRgb(paperRgb, altRgb, 0.45));
 const ink = rgbToHex(inkRgb);
 const muted = rgbToHex(mutedRgb);
 const accent = rgbToHex(accentRgb);
 return {
  id: 'obsidian',
  name: 'Obsidian 主题',
  paper,
  ink,
  muted,
  accent,
  quoteInk: rgbToHex(mixRgb(inkRgb, mutedRgb, 0.22)),
  codeInk: ink,
  wash: alphaColor(ink, dark ? 0.065 : 0.042),
  markBg: alphaColor(accent, dark ? 0.26 : 0.16),
  codeBg: rgbToHex(codeBgRgb),
  rule: alphaColor(ink, dark ? 0.18 : 0.13),
  surfaceBorder: alphaColor(ink, dark ? 0.14 : 0.09),
  watermark: alphaColor(muted, dark ? 0.56 : 0.5),
  dark,
  texture: 'none',
  backdrop: { kind: 'linear', angle: 'vertical', stops: [[0, paper], [1, paperAlt]] },
  chrome: 'obsidian',
  markStyle: 'block',
  quoteStyle: 'bar',
  face: sans,
  display: sans,
  emphasis: sans,
  titleWeight: '700',
  aphorismWeight: '500',
  columns: 1,
  margin: 152,
  right: 152,
  top: 184,
  bottomPad: 184,
  baseTitleSize: 94,
  quoteInsetScale: 0.76,
  quoteLeadScale: 0,
  codeRadius: 14,
  imageRadius: 14,
  watermarkOffset: 34,
  dropCap: false,
  verticalAphorism: false,
  numberedHeadings: false,
  titleMarkLight: false,
  boldMark: false,
  centerAphorism: false,
  titleMarkAccent: true,
  bodyMarkAccent: false,
  metaSerif: false,
  aphorismFont: 'display',
 };
}

export function resolveObsidianShareTheme(doc?: Document | null): Theme {
 const win = doc?.defaultView;
 const body = doc?.body;
 if (!doc || !win || !body) return obsidianFallbackTheme(false);
 const bodyStyle = win.getComputedStyle(body);
 const hasDarkClass = body.classList.contains('theme-dark');
 const hasLightClass = body.classList.contains('theme-light');

 let probeBg: Rgba | null = null;
 let probeInk: Rgba | null = null;
 let probeMuted: Rgba | null = null;
 let probeTextAccent: Rgba | null = null;
 let probeInterAccent: Rgba | null = null;
 let probeBorder: Rgba | null = null;
 let probeSecondary: Rgba | null = null;
 let probeQuoteInk: Rgba | null = null;
 let probeQuoteBg: Rgba | null = null;
 let probeQuoteBorder: Rgba | null = null;
 let probeCodeInk: Rgba | null = null;
 let probeCodeBg: Rgba | null = null;
 let probeMarkBg: Rgba | null = null;
 let probeAltBg: Rgba | null = null;
 let probeFont = '';
 let probeWeight = '';

 const create = (win as Window & { createEl?: typeof createEl }).createEl;
 if (typeof create === 'function') {
  const probe = create('div', { cls: 'markdown-rendered wb-share-theme-probe' });
  const quoteEl = create('div', { cls: 'wb-share-probe-quote' });
  const codeEl = create('div', { cls: 'wb-share-probe-code' });
  const markEl = create('div', { cls: 'wb-share-probe-mark' });
  probe.append(quoteEl, codeEl, markEl);
  body.append(probe);
  try {
   const ps = win.getComputedStyle(probe);
   const qs = win.getComputedStyle(quoteEl);
   const cs = win.getComputedStyle(codeEl);
   const ms = win.getComputedStyle(markEl);
   probeBg = parseCssColor(ps.backgroundColor);
   probeInk = parseCssColor(ps.color);
   probeMuted = parseCssColor(ps.borderTopColor);
   probeTextAccent = parseCssColor(ps.borderRightColor);
   probeInterAccent = parseCssColor(ps.borderBottomColor);
   probeBorder = parseCssColor(ps.borderLeftColor);
   probeSecondary = parseCssColor(ps.outlineColor);
   probeQuoteInk = parseCssColor(qs.color);
   probeQuoteBg = parseCssColor(qs.backgroundColor);
   probeQuoteBorder = parseCssColor(qs.borderLeftColor);
   probeCodeInk = parseCssColor(cs.color);
   probeCodeBg = parseCssColor(cs.backgroundColor);
   probeMarkBg = parseCssColor(ms.backgroundColor);
   probeAltBg = parseCssColor(ms.color);
   probeFont = ps.fontFamily;
   probeWeight = ps.fontWeight;
  } finally {
   probe.remove();
  }
 }

 const rawBg = probeBg ?? cssVarColor(bodyStyle, ['--background-primary']);
 const guessedDark = hasDarkClass || (!hasLightClass && !!rawBg && rawBg[3] > 0.2 && relativeLuminance(compositeRgb(rawBg, [255, 255, 255])) < 0.35);
 const fallback = obsidianFallbackTheme(guessedDark);
 const fallbackPaper = parseCssColor(fallback.paper)!;
 const paperBase: Rgb = [fallbackPaper[0], fallbackPaper[1], fallbackPaper[2]];
 const paperRgb = opaqueOrFallback(rawBg, paperBase, paperBase);
 const dark = hasDarkClass ? true : hasLightClass ? false : relativeLuminance(paperRgb) < 0.35;

 const rawSecondary = cssVarColor(bodyStyle, ['--background-secondary']) ?? probeSecondary;
 const rawAlt = cssVarColor(bodyStyle, ['--background-primary-alt']) ?? probeAltBg ?? rawSecondary;
 const secondaryRgb = opaqueOrFallback(rawSecondary, paperRgb, mixRgb(paperRgb, dark ? [18, 18, 18] : [238, 241, 246], 0.5));
 const altRgb = opaqueOrFallback(rawAlt, paperRgb, secondaryRgb);
 const paperBottomRgb = contrastRatio(paperRgb, altRgb) > 1.03 ? mixRgb(paperRgb, altRgb, 0.35) : mixRgb(paperRgb, dark ? [0, 0, 0] : [235, 240, 247], 0.04);

 const rawInk = cssVarColor(bodyStyle, ['--text-normal']) ?? probeInk;
 const inkFallback: Rgb = dark ? [220, 221, 222] : [31, 35, 40];
 const inkRgb = ensureContrast(opaqueOrFallback(rawInk, paperRgb, inkFallback), paperRgb, 4.5, dark);

 const rawMuted = cssVarColor(bodyStyle, ['--text-muted']) ?? probeMuted;
 const mutedFallback = mixRgb(inkRgb, paperRgb, 0.42);
 const mutedRgb = ensureContrast(opaqueOrFallback(rawMuted, paperRgb, mutedFallback), paperRgb, 2.8, dark);

 const accentCandidates = [
  cssVarColor(bodyStyle, ['--interactive-accent']),
  probeInterAccent,
  cssVarColor(bodyStyle, ['--text-accent', '--color-accent']),
  probeTextAccent,
  probeQuoteBorder,
 ].filter((item): item is Rgba => !!item && item[3] > 0.05);
 const chosenAccentRaw = accentCandidates.find(item => contrastRatio(compositeRgb(item, paperRgb), paperRgb) >= 2.6) ?? accentCandidates[0] ?? null;
 const accentFallback: Rgb = dark ? [122, 162, 247] : [43, 125, 233];
 const accentRgb = ensureContrast(opaqueOrFallback(chosenAccentRaw, paperRgb, accentFallback), paperRgb, 2.8, dark);

 const rawQuoteInk = cssVarColor(bodyStyle, ['--blockquote-color']) ?? probeQuoteInk;
 const quoteInkRgb = ensureContrast(opaqueOrFallback(rawQuoteInk, paperRgb, mixRgb(inkRgb, mutedRgb, 0.22)), paperRgb, 3.6, dark);

 const rawCodeBg = cssVarColor(bodyStyle, ['--code-background']) ?? probeCodeBg ?? rawSecondary;
 let codeBgRgb = opaqueOrFallback(rawCodeBg, paperRgb, secondaryRgb);
 if (contrastRatio(codeBgRgb, paperRgb) < 1.07) {
  codeBgRgb = mixRgb(paperRgb, inkRgb, dark ? 0.08 : 0.05);
 }

 const rawCodeInk = cssVarColor(bodyStyle, ['--code-normal']) ?? probeCodeInk;
 const codeInkRgb = ensureContrast(opaqueOrFallback(rawCodeInk, codeBgRgb, inkRgb), codeBgRgb, 4.2, dark);

 const paper = rgbToHex(paperRgb);
 const ink = rgbToHex(inkRgb);
 const muted = rgbToHex(mutedRgb);
 const accent = rgbToHex(accentRgb);

 const rawQuoteBg = cssVarColor(bodyStyle, ['--blockquote-background-color']) ?? probeQuoteBg;
 const wash = rawQuoteBg && rawQuoteBg[3] > 0.03
  ? formatRgba(rawQuoteBg)
  : contrastRatio(secondaryRgb, paperRgb) >= 1.06
   ? alphaColor(rgbToHex(secondaryRgb), dark ? 0.72 : 0.85)
   : alphaColor(ink, dark ? 0.065 : 0.042);

 const rawMarkBg = cssVarColor(bodyStyle, ['--text-highlight-bg']) ?? probeMarkBg;
 const markBg = rawMarkBg && rawMarkBg[3] > 0.05
  ? formatRgba(rawMarkBg)
  : alphaColor(accent, dark ? 0.26 : 0.16);

 const rawBorder = cssVarColor(bodyStyle, ['--background-modifier-border']) ?? probeBorder;
 const borderRgb = rawBorder && rawBorder[3] > 0.04 ? compositeRgb(rawBorder, paperRgb) : null;
 const rule = borderRgb && contrastRatio(borderRgb, paperRgb) >= 1.12
  ? rgbToHex(borderRgb)
  : alphaColor(ink, dark ? 0.18 : 0.13);
 const surfaceBorder = borderRgb && contrastRatio(borderRgb, paperRgb) >= 1.08
  ? alphaColor(rgbToHex(borderRgb), dark ? 0.75 : 0.85)
  : alphaColor(ink, dark ? 0.14 : 0.09);

 const fontVar = bodyStyle.getPropertyValue('--font-text-theme').trim()
  || bodyStyle.getPropertyValue('--font-text').trim()
  || bodyStyle.getPropertyValue('--font-interface-theme').trim()
  || bodyStyle.getPropertyValue('--font-interface').trim()
  || probeFont;
 const face = sanitizeFontStack(fontVar, sans);
 const titleWeight = pickWeight(bodyStyle.getPropertyValue('--h1-weight') || probeWeight);

 return {
  ...fallback,
  paper,
  ink,
  muted,
  accent,
  quoteInk: rgbToHex(quoteInkRgb),
  codeInk: rgbToHex(codeInkRgb),
  wash,
  markBg,
  codeBg: rgbToHex(codeBgRgb),
  rule,
  surfaceBorder,
  watermark: alphaColor(muted, dark ? 0.56 : 0.5),
  dark,
  backdrop: { kind: 'linear', angle: 'vertical', stops: [[0, paper], [1, rgbToHex(paperBottomRgb)]] },
  face,
  display: face,
  emphasis: face,
  titleWeight,
 };
}

export function workbenchShareTheme(dark = false): Theme {
 const paper = dark ? '#191c18' : '#f6f5f0';
 const paperAlt = dark ? '#222620' : '#eceee6';
 const ink = dark ? '#e6e8e1' : '#242a22';
 const muted = dark ? '#a4ad9f' : '#576253';
 const accent = dark ? '#a2c08d' : '#4a653c';
 const quoteInk = dark ? '#d2d8cc' : '#394635';
 const codeBg = dark ? '#292f27' : '#eceee6';
 const wash = dark ? '#283324' : '#eaf0e4';
 const rule = dark ? '#2e342c' : '#e6e7df';
 return {
  id: 'workbench',
  name: '工作台主题',
  paper,
  ink,
  muted,
  accent,
  quoteInk,
  codeInk: ink,
  wash,
  markBg: alphaColor(accent, dark ? 0.24 : 0.16),
  codeBg,
  rule,
  surfaceBorder: dark ? '#3e473b' : '#dfe2d6',
  watermark: alphaColor(muted, dark ? 0.56 : 0.5),
  dark,
  texture: 'paper',
  backdrop: { kind: 'linear', angle: 'vertical', stops: [[0, paper], [1, paperAlt]] },
  chrome: 'workbench',
  markStyle: 'block',
  quoteStyle: 'bar',
  face: sans,
  display: sans,
  emphasis: sans,
  titleWeight: '700',
  aphorismWeight: '500',
  columns: 1,
  margin: 152,
  right: 152,
  top: 184,
  bottomPad: 184,
  baseTitleSize: 94,
  quoteInsetScale: 0.76,
  quoteLeadScale: 0,
  codeRadius: 14,
  imageRadius: 14,
  watermarkOffset: 34,
  dropCap: false,
  verticalAphorism: false,
  numberedHeadings: false,
  titleMarkLight: false,
  boldMark: false,
  centerAphorism: false,
  titleMarkAccent: true,
  bodyMarkAccent: false,
  metaSerif: false,
  aphorismFont: 'display',
 };
}

export function resolveWorkbenchShareTheme(doc?: Document | null): Theme {
 const dark = !!doc?.body?.classList.contains('theme-dark');
 return workbenchShareTheme(dark);
}

export function resolveDynamicShareThemes(doc?: Document | null): readonly [Theme, Theme] {
 return [resolveObsidianShareTheme(doc), resolveWorkbenchShareTheme(doc)];
}

export function themeRenderKey(theme: Theme): string {
 if (theme.id === 'obsidian') return [theme.id, theme.dark ? '1' : '0', theme.paper, theme.ink, theme.accent, theme.codeBg, theme.wash].join('|');
 if (theme.id === 'workbench') return theme.id + ':' + (theme.dark ? 'dark' : 'light');
 return theme.id;
}
