# Contributing to Daily Workbench

Thank you for your interest in contributing to Daily Workbench!

## Development Setup

Requirements:

- Node.js (`^20.19.0`, `^22.12.0`, or `>=24.0.0`, see `package.json`)
- PowerShell 7.3+ (for repository checks and QA scripts)

Install dependencies and run checks:

```powershell
npm ci
npm run build
npm run check
```

`npm run build` type-checks `src/main.ts`, bundles `main.js`, and regenerates `styles.css` from `styles/*.css`.
`npm run check` runs the Vitest test suite, bundle consistency checks, and source/script checks.

## Code Guidelines

- Keep plain Markdown daily notes as the single source of truth; changes should not introduce opaque data formats that break readability when the plugin is disabled.
- Follow the Obsidian Plugin Guidelines: prefer Obsidian DOM helpers (`createEl` / `createDiv` / `createSpan` / `createFragment`), use `.instanceOf(...)` for cross-window DOM checks, avoid static inline styles and deprecated APIs, and keep `styles.css` synchronized via `npm run build`.
- Stylelint warns when `styles/*.css` uses a CSS feature that Obsidian's automated plugin review reports as unsupported or partially supported. It runs the same `doiuse` engine as the review against Chromium 126 (Electron 31, as shipped with Obsidian 1.7.4, the oldest version the review reports for this plugin); the baseline is set in `stylelint.config.mjs` and is deliberately older than `minAppVersion`. Replace new occurrences with an equivalent supported declaration instead of suppressing the rule. The warning never fails `npm run check`.
- Ensure `manifest.json`, `versions.json`, `package.json`, and `package-lock.json` stay aligned when bumping versions, and update `CHANGELOG.md` in user-facing Simplified Chinese per `docs/release-changelog.md` (enforced by `npm run check` and CI release).
- Run `npm run build` and `npm run check` before opening a pull request.

## Reporting Issues

When filing a bug report, please include:

- Your Obsidian version and operating system
- Daily Workbench version
- Steps to reproduce and any relevant console errors (without sharing private vault content)
