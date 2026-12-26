# Daily Workbench

**Turn scattered thoughts, reading notes, tasks, and goals into one continuous daily flow — directly inside plain Markdown.**

Thoughts live in scratchpads, tasks pile up in todo apps, and reading highlights get lost in silos — even though they all belong to the same day.

Daily Workbench brings **live-preview capture, non-intrusive reading annotations, linked tasks, long-term goals, weekly reviews, and illustrated share-images** into a single Obsidian workspace that naturally inherits your active Obsidian theme (such as Things or Minimal) across desktop and mobile. Everything is written as plain Markdown in your own daily notes. **No accounts, no cloud lock-in — disable the plugin anytime and every note, task, and backlink stays readable and checkable.**

**Language:** [简体中文](https://github.com/beaufang/daily-workbench/blob/main/README.md) · English

[Highlights](#why-daily-workbench) · [Desktop & Mobile](#desktop-and-mobile-in-your-pocket) · [Share as Image](#turn-thoughts-into-editorial-share-images) · [Installation](#installation) · [Plain Markdown](#what-is-stored-in-your-daily-note) · [Privacy](#network-clipboard-and-privacy)

![Daily Workbench hero cover showing Things-themed desktop dual-pane, Android mobile experience, and illustrated share-as-image cards](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/hero-cover.png)

> ▶ **[Watch Demo Video (Bilibili)][demo]** · ⚡ **[Quick Install](#installation)** · 🌐 **[简体中文 README](https://github.com/beaufang/daily-workbench/blob/main/README.md)**

[demo]: https://www.bilibili.com/video/BV1LAS5z3EiW

> **About the interface language:** Daily Workbench is Chinese-first. English currently covers the top bar, core actions, settings, and shortcuts. Screenshots below are captured using the community **Things** theme with Daily Workbench's default **Follow Obsidian** setting.

---

## Why Daily Workbench

| Everyday friction | How Daily Workbench solves it |
| --- | --- |
| **Quick thoughts never turn into action** | Write on the left, convert to a task on the right in one click (or drag across) — every task keeps a permanent backlink to the original record. |
| **Annotations clutter your source notes** | Select any passage to annotate: the quote, heading link, and thought go straight into today's daily note while **the original note stays untouched**. |
| **Proprietary apps trap your data** | Everything — records, Tasks-compatible checkboxes, check-ins, and reviews — is stored in plain Markdown files you own forever. |
| **Plugins clash with your setup** | Follows your active Obsidian theme and light/dark mode by default, looking native on both desktop and mobile. |

---

## One Flow From Thought to Review

### 1. Dual-pane workbench that inherits your Obsidian theme

Capture timestamped notes on the left with **live Markdown preview** (bold, highlights, inline code, wikilinks, checkboxes) and plan today's focused tasks and pinned goals on the right. Press `Alt + P` to blur records while keeping tasks visible during screen sharing.

![Dual-pane workbench in Things light theme showing live-preview records and reading annotations on the left, pinned goal check-ins and three-level tasks on the right.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

<details>
<summary>View Dark Mode (Things Dark)</summary>

![Dual-pane workbench in Things dark theme automatically inheriting Obsidian dark mode.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview-dark.png)

</details>

### 2. Non-intrusive reading annotations

Highlight a sentence in any note and run **Annotate selection to Workbench**. Daily Workbench saves the quote, section backlink, and your reflection to today's daily note without modifying a single byte of the source article. Revisit the article anytime to see a subtle dashed underline and hover popover with a direct jump back to the workbench.

![Hover annotation card under a dashed underline in an article showing timestamp, section heading, comment, and jump-to-workbench link.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### 3. Instant record-to-task, 3-level trees & Kanban board

Turn any record into a linked task in one click, or enter tasks with `#list !high @tomorrow >parent *` quick syntax. Organize work across three levels of subtasks, focus on one task at a time, or switch to the wide Kanban board grouped by status, list, priority, or schedule.

![Wide Kanban board in Things theme grouped by task status with list pills, priorities, due dates, and subtask progress.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

### 4. Long-term goals & daily check-ins

Keep multi-month goals as dedicated goal notes with their own three-level task trees. Pin top goals to check in with one click right above your daily tasks, inspect 7-day rhythms and 90-day metric bar charts, backfill missed days on a calendar, and write evidence-backed stage reviews.

![Long-term goal statistics view in Things theme displaying check-in days, metric totals, bar chart trends, weekly plan progress, and stage reviews.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/goals.png)

### Desktop and Mobile, in your pocket

Step away from your desk without breaking flow. On mobile, top tabs keep **Log / Tasks / Goals** one tap away, the single-line composer expands smoothly above the keyboard, a bottom-sheet **Features** drawer puts every workflow under your thumb, and you can export any full note as a shareable image right from the top of the note.

![Four mobile screenshots on Android Obsidian with Things theme showing quick capture, the bottom Features drawer, three-level tasks, and one-tap mobile Share as Image.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/mobile-showcase.png)

### Turn thoughts into editorial share-images

Export any record, selection, full note, **period/goal battle card**, **reading annotation deck**, or **record collection** into crisp 1600 px PNG cards offline. Choose from **six curated illustration & editorial styles** (精装, 美术馆, 墨夜, 霜玫, 杏纱, 暮霭) with 4:5, 3:4, or 1:1 framing. Headings, quotes, code blocks, **Markdown tables, and Mermaid diagrams** render locally with automatic pagination.

![Gallery of all six Share as Image styles rendering headings, blockquotes, Mermaid flowcharts, and Markdown tables locally.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/share-showcase.png)

### 7. Daily wrap-up & periodic reviews (Week / Month / Year)

Close each day with **Daily wrap-up**, and switch across **any Week, Month, or Year** to inspect heatmaps, monthly rhythm bars, quarterly topic evolution, goal quotas, and achieved milestones — then synthesize highlights into a new note, copy Markdown, or safely append to your periodic notes with undo.

![Weekly review modal summarizing completed tasks, record pulse, top topics, goal effort, and highlight records with one-click note synthesis.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png)

---

## What Is Stored in Your Daily Note

Everything lives in plain Markdown in your daily notes — readable, checkable, and queryable by the Tasks plugin even if Daily Workbench is disabled:

![Plain Markdown daily note source (2026-12-25.md) displaying timestamp headings, reading annotation quotes, wikilinks, tags, and standard Tasks checkboxes.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

```markdown
## 记录

### 09:45:00

Add a local Markdown workflow comparison diagram
Illustrate capture → annotate → task → review for chapter two. [[Writing as Slow Thinking]] #writing

## 工作台

### 创作

- [x] Add a local Markdown workflow comparison diagram ✅ 2026-12-25
  > 来源：[[2026-12-25#09:45:00|2026-12-25 09:45]]
```

- **Timestamp headings (`HH:mm:ss` or `HH:mm`)** act as durable link anchors.
- **Tasks-compatible Markdown** (`[ ]`, `[/]`, `[x]`, `[=]`, `[-]`, due dates, priorities, recurrence) works seamlessly with the community Tasks plugin.
- **Migrating from Thino or older daily formats:** follow the [migration guide (Chinese)](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md) for a backup-first guided conversion.

---

## Full Feature List

<details>
<summary>Expand all features across 8 modules</summary>

- **Capture:** dual-pane workbench, live Markdown preview, `[[` / `#` / `@` completion, drag-and-drop attachments, quick-log popup, auto-linked reading sidebar composer, splittable dedicated writing tab, heatmap calendar, saved filters, and one-click distill to notes.
- **Annotate & Revisit:** non-intrusive offshore reading annotations with optional intent markers (quote / question / disagree / action), dashed underlines, hover preview cards, adjustable selection ranges, sidebar digest status bar, one-click Reading Synthesis, threaded record comments, random walk, this day in history, `==highlight==` sampler, and frontmatter-driven reading queue.
- **Tasks:** one-click / drag conversion with source backlinks, `#list !high @tomorrow >parent *` quick syntax, three-level task trees, five states, recurring tasks, single-slot focus timer, progress logging, stale-task triage, Kanban board, and optional vault-wide checkbox aggregation.
- **Long-term goals:** dedicated goal notes, pinned quick check-in bar, calendar backfill, metric trends (week / month / 90 days), weekly/monthly plans, and evidence-backed stage reviews.
- **Reviews & Share as Image:** daily wrap-up, weekly review with one-click note synthesis, and six local 1600 px PNG share styles with table & Mermaid rendering.
- **Navigation, Privacy & Integration:** unified `Ctrl / Cmd + K` Features menu with per-device pinned shortcuts, `Alt + P` record privacy blur, `Private/` & `.mdenc` exclusion, official `obsidian://daily-workbench` URI protocol (Shortcuts, Raycast / uTools, browser bookmarklet — see [external capture spec](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)), and [Agent draft API](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md).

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

> **Quick start:** Core **Daily Notes** and **Periodic Notes** folders and formats are detected automatically. Click the house icon in the ribbon (or run **Open Workbench**), type a note, and press `Ctrl / Cmd + Enter`. Custom daily templates are supported under **Settings → General**.

<details>
<summary>Upgrading from <code>0.66.x</code> (<code>obsidian-home</code>)</summary>

From `0.67.0` on, the plugin ID is `daily-workbench`. Back up `.obsidian/`, disable `obsidian-home`, install `Daily Workbench`, and copy `data.json`, `view-state.json`, and `history.json` into `.obsidian/plugins/daily-workbench/`. Daily notes, task IDs, and source backlinks require no changes.

</details>

---

## Network, Clipboard, and Privacy

Records, tasks, annotations, goals, reviews, and image sharing all run locally. **No accounts, no telemetry, no third-party backend.**

- **Page titles:** pasting a standalone public HTTP(S) URL fetches its title in the background (local, private-network, credential-bearing, and sensitive-parameter URLs are skipped). Toggle off for records in **Settings → General**, or use `Ctrl / Cmd + Shift + V` for plain text.
- **Clipboard:** accessed only when you paste images/links or copy code blocks, summaries, reports, or share images.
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
