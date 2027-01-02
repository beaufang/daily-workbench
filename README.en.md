# Daily Workbench

**Close every day into a complete year — directly inside plain local Markdown.**

Thoughts scatter across scratchpads, tasks pile up in separate todo apps, reading highlights stay trapped in silos, and at year-end you wait on cloud wrap-ups to remember what you actually did.

Daily Workbench 1.0 brings **live-preview capture, non-intrusive 4-kind reading annotations, dual-date 3-level task trees, an immersive focus canvas with silent duration tracking, projected long-term goals, Daily/Weekly/Monthly/Yearly reviews, 8-style offline Share as Image, and an official URI capture protocol** into a single Obsidian workspace that naturally inherits your active Obsidian theme (such as Things or Minimal) across desktop and mobile. Everything is stored as standard Markdown in your own daily notes. **No accounts, no cloud lock-in — disable the plugin anytime and every note, task, and backlink stays readable and checkable.**

**Language:** [简体中文](https://github.com/beaufang/daily-workbench/blob/main/README.md) · English

[Highlights](#why-daily-workbench) · [Focus & Tasks](#3-batch-3-level-task-trees-immersive-focus-canvas--kanban) · [Yearly Review](#5-daily-wrap-up--full-periodic-reviews-week--month--year) · [Share as Image](#6-offline-share-as-image-obsidian-theme--workbench-theme--6-curated-styles) · [Installation](#installation) · [Plain Markdown](#what-is-stored-in-your-daily-note)

![Daily Workbench 1.0 hero cover showcasing the 52-week yearly review heatmap, immersive focus canvas, 4-kind reading annotation cards, and batch 3-level task trees](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/hero-cover.png)

> ▶ **[Watch Demo Video (Bilibili)][demo]** · ⚡ **[Quick Install](#installation)** · 🌐 **[简体中文 README](https://github.com/beaufang/daily-workbench/blob/main/README.md)**

[demo]: https://www.bilibili.com/video/BV1LAS5z3EiW

> **About the interface language:** Daily Workbench is Chinese-first. English covers the top bar, core actions, settings, and shortcuts. Screenshots below are captured using the community **Things** theme with Daily Workbench's default **Follow Obsidian** setting.

---

## Why Daily Workbench

| Everyday friction | How Daily Workbench 1.0 solves it |
| --- | --- |
| **Quick thoughts never turn into action** | Write on the left, convert to a task on the right in one click (or drag across) — every task keeps a permanent backlink to the original record. |
| **Deferring a task corrupts the real deadline** | Separate **scheduled date (`⏳`)** from **due date (`📅`)**, and paste indented outlines to create **3-level task trees** in one atomic undoable batch. |
| **Annotations clutter your source notes** | Select any passage to annotate with 4 intent markers (**Quote / Question / Disagree / Action**): **the source note stays byte-for-byte untouched**, then mark digested, synthesize by H1–H3 headings, or export an annotation card deck. |
| **Timers spam your daily log** | Enter the single-task **immersive focus canvas**; focused minutes settle silently onto the task itself without cluttering your daily log, then roll up cleanly in reviews. |
| **Proprietary apps trap your year** | Everything — records, Tasks-compatible checkboxes, check-ins, and reviews — stays in plain Markdown, powering a local **52-week yearly heatmap** with zero cloud lock-in. |

---

## One Continuous Loop From Today to the Full Year

### 1. Dual-pane workbench that inherits your Obsidian theme

Capture timestamped notes on the left with **live Markdown preview** (bold, italic, highlights, inline code, wikilinks, and checkboxes inheriting your theme colors) and work through today's focused tasks and projected long-term goal steps on the right. Press `Alt + P` to blur records while keeping tasks and goals visible during screen sharing.

![Dual-pane workbench in Things light theme showing live-preview records and 4-kind reading annotations on the left, dual-date tasks and projected goals on the right.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

<details>
<summary>View Dark Mode (Things Dark)</summary>

![Dual-pane workbench in Things dark theme automatically inheriting Obsidian dark mode.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview-dark.png)

</details>

### 2. Non-intrusive 4-kind reading annotations & synthesis loop

Highlight a passage in any note and run **Annotate selection to Workbench** with optional intent markers (**Quote / Question / Disagree / Action**). Daily Workbench saves the quote, section backlink, and your reflection to today's daily note without modifying a single byte of the source note. Revisit the article to see subtle dashed underlines and hover cards; mark the note digested from the reading sidebar, synthesize all annotations by original H1–H3 headings into a study note, or export a multi-page annotation image deck.

![Reading mode showing dashed annotation underlines, hover popover card, and the reading companion sidebar with digest status and one-click synthesis.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### 3. Batch 3-level task trees, immersive focus canvas & Kanban

- **Batch-add 3-level task trees:** Paste a multi-line indented outline in the Batch Add modal to preview up to 3 levels of tasks with shared defaults and per-line syntax (`#list !high @tomorrow @scheduled-today *`), written in one atomic undoable operation.
- **Immersive focus canvas & silent duration settlement:** Focus on a single task in a distraction-free canvas with in-place subtask checkboxes and a persistent desktop status bar pill; finished sessions settle silently onto the task instead of spamming your daily log.
- **Dual-format copy, native `#tags` & time-filtered Kanban:** Copy single or multi-selected tasks as clean plain text or relative-indented Markdown, filter by native `#tags`, and switch to the Kanban board with 30/90/180-day time range filters.

![Batch Add Tasks modal parsing an indented multi-line outline into a live 3-level task tree preview with priority, tag, and date badges.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/batch-add.png)

![Immersive focus canvas in dark mode featuring a large countdown timer, in-place subtask checkoffs, progress capture, and the status bar focus pill.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/focus-immersive.png)

<details>
<summary>View Wide Kanban Board</summary>

![Wide Kanban board in Things theme grouped by task status with list pills, priorities, due dates, subtask progress, and time-range filtering.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

</details>

### 4. Long-term goals, daily check-ins & automatic projection

Keep multi-month goals as dedicated Markdown goal notes with their own three-level task trees. Active goal steps with focus or schedule dates **project directly into Today Focus, Scheduled, and Daily Wrap-up** — checking them off writes straight back to the goal note without creating duplicates. Inspect 7-day rhythms, 90-day metric trends, calendar backfill, and evidence-backed stage reviews.

![Long-term goal statistics view in Things theme displaying check-in days, metric totals, bar chart trends, weekly plan progress, and stage reviews.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/goals.png)

### 5. Daily wrap-up & full periodic reviews (Week / Month / Year)

Close each day with **Daily wrap-up**, and switch across **any Week, Month, or Year** to inspect your local **52-week heatmap, 12-month cadence bars, quarterly topic evolution, focus-time breakdown, goal quotas, and achieved milestones** — then synthesize highlights into a new note, copy Markdown, safely append to your periodic notes with undo, or export a visual review card.

![Yearly review modal displaying annual metrics, 283h focus breakdown, top topics, 52-week activity heatmap, and one-click Write to Periodic Note.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/yearly.png)

<details>
<summary>View Weekly Review</summary>

![Weekly review modal summarizing completed tasks, focus breakdown, top topics, goal effort, and highlight records with one-click note synthesis.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png)

</details>

### 6. Offline Share as Image: Obsidian Theme × Workbench Theme × 6 Curated Styles

Export any record, selection, full note, **period/goal battle card**, **reading annotation deck**, or **record collection** into crisp 1600 px PNG cards offline.

Daily Workbench 1.0 pairs two live dynamic styles at the top of the picker — **Obsidian Theme** (automatically syncing with your active Obsidian light/dark palette and typography) and **Workbench Theme** (the built-in warm paper-ink aesthetic) — alongside **six curated editorial styles** (精装, 美术馆, 墨夜, 霜玫, 杏纱, 暮霭) in 4:5, 3:4, or 1:1 framing. Headings, blockquotes, code blocks, **Markdown tables, Mermaid diagrams, and yearly heatmaps** render locally with automatic pagination.

![Gallery of 8 offline Share as Image outputs: Obsidian Light, Obsidian Dark, Workbench Paper, and curated styles rendering Mermaid diagrams, Markdown tables, heatmaps, and annotation decks.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/share-showcase.png)

### 7. Mobile companion & official URI protocol capture

- **Mobile experience:** Inherits your Obsidian theme with top **Log / Tasks / Goals** tabs, a keyboard-friendly single-line composer, a bottom-sheet **Features** drawer, and mobile full-note Share as Image.
- **Official `obsidian://daily-workbench` URI protocol:** Capture records, dual-date tasks, goal check-ins, or web annotations silently (`silent=1`) from iOS Shortcuts, Raycast / uTools, or browser bookmarklets — see the [external capture spec](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md).

<details>
<summary>View Mobile Showcase (Android Obsidian + Things Theme)</summary>

![Four mobile screenshots on Android Obsidian with Things theme showing quick capture, the bottom Features drawer, three-level tasks, and one-tap mobile Share as Image.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/mobile-showcase.png)

</details>

---

## What Is Stored in Your Daily Note

Everything lives in plain Markdown in your daily notes — readable, checkable, and queryable by the Tasks plugin even if Daily Workbench is disabled:

![Plain Markdown daily note source (2027-01-02.md) displaying timestamp headings, 4-kind reading annotation quotes, wikilinks, and tags.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

```markdown
## 记录

### 09:20:00

[[深度工作的边界#二、工具应当退后一步]]
> 真正顺手的工具，应该站在原生文件这一边，而不是把你的思考锁进专有数据库。

A closing thought for 1.0 — great tools reduce friction and leave you free to walk away. #reading #quote
<!-- wb:quote kind="quote" -->

## 工作台

### 创作

- [ ] Finish 2027 personal workflow essay ⏳ 2027-01-02 📅 2027-01-05 ⏫
  > 来源：[[2027-01-02#09:20:00|2027-01-02 09:20]]
```

- **Timestamp headings (`HH:mm:ss` or `HH:mm`)** act as durable link anchors.
- **Tasks-compatible Markdown** (`[ ]`, `[/]`, `[x]`, `[=]`, `[-]`, `⏳` scheduled dates, `📅` due dates, priorities, recurrence) works seamlessly with the community Tasks plugin.
- **Migrating from Thino or older daily formats:** follow the [migration guide (Chinese)](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md) for a backup-first guided conversion.

---

## Full Feature List

<details>
<summary>Expand all features across 8 modules</summary>

- **Capture:** dual-pane workbench, live Markdown preview inheriting theme colors, `[[` / `#` / `@` completion, drag-and-drop attachments, quick-log popup, auto-linked reading sidebar composer, splittable dedicated writing tab, heatmap calendar, saved filters, and one-click distill to notes.
- **Annotate & Revisit:** non-intrusive offshore reading annotations with 4 intent markers (quote / question / disagree / action), dashed underlines, hover preview cards, adjustable selection ranges, sidebar digest status bar, one-click Reading Synthesis by H1–H3 headings, annotation image decks, threaded record comments, random walk, this day in history, `==highlight==` sampler, and frontmatter-driven reading queue.
- **Tasks & Focus:** batch-add 3-level task trees from indented outlines, dual scheduled (`⏳`) vs due (`📅`) dates, one-click / drag conversion with source backlinks, dual-format copy (plain text / Markdown), native `#tag` filter & management, single-slot focus timer with immersive canvas & silent duration settlement, stale-task triage, time-filtered Kanban board, and optional vault-wide checkbox aggregation.
- **Long-term goals:** dedicated goal notes, automatic projection of active goal tasks into daily views, pinned quick check-in bar, calendar backfill, metric trends (week / month / 90 days), weekly/monthly plans, evidence-backed stage reviews, and goal battle cards.
- **Reviews & Share as Image:** daily wrap-up and full Week / Month / Year reviews (52-week heatmap, 12-month cadence, quarterly topic evolution, focus breakdown, safe append to periodic notes), plus 8 local 1600 px PNG share styles (Obsidian Theme, Workbench Theme, and 6 curated styles) with table & Mermaid rendering.
- **Navigation, Onboarding, Privacy & Integration:** unified `Ctrl / Cmd + K` Features menu, categorized settings with cross-tab instant search, built-in 3-minute onboarding sandbox with safe one-click cleanup, `Alt + P` record privacy blur, `Private/` & `.mdenc` exclusion, official `obsidian://daily-workbench` URI protocol (see [external capture spec](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)), and [Agent draft API](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md).

</details>

---

## Installation

Requires **Obsidian 1.8.7 or later** (desktop and mobile).

### Obsidian Community Plugins (recommended)

Open **Settings → Community plugins → Browse**, search for `Daily Workbench`, then click **Install** and **Enable**.

### BRAT (early releases)

1. Install and enable [BRAT](https://github.com/TfTHacker/obsidian42-brat) from Community plugins.
2. Open **Settings → BRAT → Add beta plugin** and paste:

   ```text
   https://github.com/beaufang/daily-workbench
   ```

> **3-minute quick start:** Core **Daily Notes** and **Periodic Notes** folders and formats are detected automatically. Click the house icon in the ribbon (or run **Open Workbench**), try the built-in temporary sample sandbox to explore annotations, goals, and Share as Image, and clean it up in one click when done.

<details>
<summary>Upgrading from <code>0.66.x</code> (<code>obsidian-home</code>)</summary>

From `0.67.0` on, the plugin ID is `daily-workbench`. Back up `.obsidian/`, disable `obsidian-home`, install `Daily Workbench`, and copy `data.json`, `view-state.json`, and `history.json` into `.obsidian/plugins/daily-workbench/`. Daily notes, task IDs, and source backlinks require no changes.

</details>

---

## Network, Clipboard, and Privacy

Records, tasks, annotations, goals, reviews, and image sharing all run locally. **No accounts, no telemetry, no third-party backend.**

- **Page titles:** pasting a standalone public HTTP(S) URL fetches its title in the background (local, private-network, credential-bearing, and sensitive-parameter URLs are skipped). Toggle off for records in **Settings → Records & Review**, or use `Ctrl / Cmd + Shift + V` for plain text.
- **Clipboard:** accessed only when you paste images/links or copy code blocks, tasks, summaries, reports, or share images.
- **Share previews start offline:** remote HTTP(S) images are fetched only when you explicitly click **Load remote images**.
- **Privacy mode is a visual shield:** source files are never encrypted or modified.
- **Install & updates:** BRAT requires GitHub access.

## Development

Requires Node.js (see [package.json](https://github.com/beaufang/daily-workbench/blob/main/package.json)) and PowerShell 7.3+:

```powershell
npm ci
npm run check
npm run build
```

`npm run check` runs TypeScript, ESLint, Stylelint, README link validation, comment & changelog guards, and Vitest. Keep `versions.json` aligned with `manifest.json` and use absolute URLs in README files.

## License

[MIT](https://github.com/beaufang/daily-workbench/blob/main/LICENSE) · Copyright © 2026 beaufang
