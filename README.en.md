# Daily Workbench

**Capture notes, turn them into linked tasks, and review your week directly in your daily notes.**

Daily Workbench brings daily records and cross-day tasks into a single window: write on the left, plan on the right. Records, tasks, annotations, goals, and reviews are stored as plain Markdown in your own daily notes. There are no accounts and no backend — if you disable the plugin, everything stays readable, checkable, and traceable.

**Language:** [简体中文](https://github.com/beaufang/daily-workbench/blob/main/README.md) · English

[Features](#features) · [Installation](#installation) · [Watch Demo (1m 09s)][demo] · [Workflow Highlights](#workflow-highlights) · [Daily Note Format](#what-is-stored-in-your-daily-note) · [Network & Privacy](#network-clipboard-and-privacy)

[![Daily Workbench demo video](https://raw.githubusercontent.com/beaufang/daily-workbench/main/resouces/%E5%B0%81%E9%9D%A2%E6%B5%B7%E6%8A%A5.png)][demo]

[demo]: https://www.bilibili.com/video/BV1snywzkEsL

> **About the interface language:** Daily Workbench is Chinese-first. English currently covers the top bar, core actions, the settings page, and the shortcut panel. Most menus and dialogs are in Chinese.

## Why Daily Workbench

- **Notes and tasks stay together.** Any record becomes a task in one click, and the task keeps a link back to the record it came from.
- **Your data is plain Markdown.** Records, tasks, annotations, and goals live in your own files, so nothing is lost when you change devices or tools, or disable the plugin. Due dates, priorities, and recurrence rules use Tasks syntax, and the Tasks plugin can query them directly.
- **One chain from thought to review.** Record → task → long-term goal → daily wrap-up → weekly review → shareable image, all in one workbench.
- **Local-first.** No accounts, telemetry, or third-party backend. Network access covers pasted URL titles and remote images you choose to load for sharing. See [Network & Privacy](#network-clipboard-and-privacy).

## Features

### Capture: get the thought down

- **Dual-pane workbench.** Write timestamped records on the left and plan tasks on the right. Narrow windows switch to two tabs.
- **Live preview.** Bold, highlights, inline code, and links render as you type. Press `Enter` to continue a list and `Tab` / `Shift + Tab` to change the level.
- **Completion and attachments.** Type `[[` to complete notes, `#` for tags, and `@` for pinned notes. Paste or drop files to attach them.
- **Three places to write.** The composer in the workbench, the **Quick log** popup, and **Open log box in right sidebar**, which links each note to the note you are reading.
- **A dedicated writing tab.** Write long-form in a splittable tab that restores its draft after a restart, with in-place editing, continuous capture, and topic prefix locking.
- **Find and organize.** Filter by tag, linked note, date range, and star; browse a heatmap calendar; save up to eight filters.
- **Distill to notes.** Append records to a section of an existing note, or combine several records into a new note with backlinks to the source days.

### Annotate: note it where you read it

- **Annotate a selection.** Select a passage and run **Annotate selection to Workbench**, or right-click and choose **批注到工作台**. The quote, a source link, and your comment are saved to today's daily note. The original text is left untouched.
- **See it in place.** Annotated passages get a dashed underline and a badge. Hover to read your comment, click to jump back to the daily note.
- **Reply to records.** Add a comment to any record. Comments appear as a collapsed thread.
- **Revisit highlights.** After you set a review folder, **Review note highlights** samples `==highlighted==` passages, and you can use one as the quote for a new annotation.
- **Reading queue.** **待消化笔记** (notes to digest) lists notes by a frontmatter property. Mark them as read, or snooze them for a few days.

### Tasks: every task knows where it came from

- **One-click conversion.** Hover a record and click **快速转为任务** (quick convert to task), or drag the record into the task pane. The first line becomes the title, the full record is kept, and a source link is attached.
- **Quick syntax.** Type `#list !high @tomorrow >parent *`, with live completion and a preview of what will be written.
- **Three-level task trees.** Subtasks and sub-subtasks each have their own date, priority, and state. Promote, demote, or drag them into place.
- **Today Focus, Schedule, and board.** In-progress, due-today, overdue, and focused tasks in one place. Drag to reschedule, or group the board by state, list, priority, or schedule.
- **Five states and recurrence.** Todo, in progress, done, paused, and cancelled. Recurring tasks support daily, weekdays, weekly, monthly, yearly, and `when done`. Completing one occurrence creates the next.
- **Focus and progress.** Set a task as **正在专注** (focusing) to see the elapsed time of the current session in the top bar. **记一笔** (log a note) records progress, a problem, or a lesson against the task.
- **Keep tasks moving.** Get a soft reminder when too many tasks are in progress. **Triage stale tasks** walks you through tasks that have gone without a date.
- **Vault-wide tasks.** Optionally show checkbox tasks from other notes under **全部任务** (all tasks). Ticking them writes back to the original note.

### Long-term goals: bring big goals into each day

- **Goal notes.** Each goal is its own note with a three-level task tree, managed separately from daily tasks.
- **Check-ins.** Check in with one tap, back-fill, or undo, with a value and a short note. Pin your favorite goals to check in from the top of the task pane.
- **Metrics and trends.** Track a metric, such as minutes practiced, by week, by month, and over the last 90 days.
- **Periodic plans.** Set a weekly or monthly quota and see whether you are keeping pace.
- **Stage reviews.** Review a goal against its actual records. Append the review to the goal note, or turn conclusions into tasks.

### Reviews: close the day, look back on the week

- **Daily wrap-up.** See what got done and what to roll over. Convert records into tasks, or copy a daily summary.
- **Weekly review.** Weekly pulse, top topics, records worth distilling, a stale-task check, and goal effort. Synthesize them into a note, or copy a Markdown weekly report.
- **Review past records.** Random walk, this day in history, note highlights, and notes to digest.

### Share as image

- **Six styles.** 精装, 美术馆, 墨夜, 霜玫, 杏纱, 暮霭. Style names are shown in Chinese. 精装 can set short Chinese lines vertically.
- **Controllable layout.** 4:5, 3:4, and 1:1 ratios; three font sizes; an editable title and byline.
- **Full content.** Headings, quotes, lists, code, and tables are laid out in the image. Long text is paginated, tables repeat their header, and Mermaid diagrams are rendered locally.
- **Share the entire note on mobile.** Tap the button above the note, even with text selected. You can load remote images in the preview.
- **Several exports.** Save to attachments, copy, download a page, or share through the system share sheet.

### Automation and integration

- **Write from other tools.** Apps, scripts, or agents can append records or tasks to the same daily note by following the [external capture spec](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md). The workbench picks them up.
- **Agent draft API.** An agent running inside Obsidian can read a redacted summary, propose task drafts for you to confirm before anything is written, or stage text in the composer. See the [Agent API](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md).

### Everyday details

- **Follows your theme.** Uses your active Obsidian theme by default, with a built-in theme as an option. Popout windows stay in sync with the main window.
- **Safe on screen.** Press `Alt + P` to turn on record privacy mode. Records are blurred while tasks stay visible.
- **Sensitive files stay out.** You choose the excluded folders. `Private/`, encrypted, and credential files are never read.
- **Shortcuts at hand.** Press `?` in the workbench to list every shortcut.

## Installation

Requires **Obsidian 1.8.7 or later**. Desktop is the primary target. The plugin can be installed on mobile, where it uses a single-column layout; drag, double-click editing, and hover cards are unavailable there.

### Obsidian Community Plugins (recommended)

Open **Settings → Community plugins → Browse**, search for `Daily Workbench`, then click **Install** and **Enable**.

### BRAT (early releases)

Install and track test builds with [BRAT](https://github.com/TfTHacker/obsidian42-brat):

1. Open **Settings → Community plugins**, search for `BRAT`, then install and enable it.
2. Open **Settings → BRAT** and click **Add beta plugin**.
3. Paste the repository address below and confirm. Keep the default option to enable the plugin after installation.

   ```text
   https://github.com/beaufang/daily-workbench
   ```

> **Upgrading from the old plugin ID:** from `0.67.0` on, the plugin ID is `daily-workbench`. If `obsidian-home` is installed, back up your configuration and disable the old version first, so that two versions do not process your daily notes at the same time.

<details>
<summary>Migrating from 0.66.x or earlier (<code>obsidian-home</code>)</summary>

1. Close Obsidian and back up your vault's `.obsidian/` directory outside the vault. Reopen Obsidian and disable the old version. If BRAT tracks this repository, remove the old entry from the BRAT list first.
2. Install the new version as described above (`0.67.0` or later) without enabling it yet, then close Obsidian.
3. Copy `data.json`, `view-state.json`, and `history.json` from your backed-up `plugins/obsidian-home/` folder into `.obsidian/plugins/daily-workbench/`. If the new folder already has configuration, compare it first. Do not copy legacy plugin binaries.
4. Move the disabled old plugin folder out of the vault, reopen Obsidian, and enable Daily Workbench. Rebind your workbench hotkeys, reopen the workbench, and save your preferred workspace. External integrations must switch the plugin ID and command prefix to `daily-workbench`.

Daily notes, task IDs, and source backlinks require no changes.

</details>

### Write your first note

If you already use the core **Daily Notes** plugin or **Periodic Notes**, Daily Workbench automatically detects your daily note folder and filename format. You can also configure a custom folder, date format, and section headings in **Settings → General**.

Click the house icon in the left ribbon or run **Open Workbench**. Type a note in the left pane and press `Ctrl + Enter` (or `Cmd + Enter`) to save it into today's daily note. Click the date in the top bar to open that note.

![Dual-pane workbench view showing timestamped notes and reading annotations on the left and focused tasks on the right.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

*Screenshots come from a sample vault and use the built-in workbench theme. By default the workbench follows your active Obsidian theme. You can switch themes in **Settings → General**.*

Have your own daily note template? The default `## 记录` (records) and `## 工作台` (workbench) headings can be renamed. Enter the level-2 headings your template already has under **General**, and set up task lists under **Lists**.

## Workflow Highlights

The example below follows one release day through records, annotations, tasks, and reviews.

### Annotate a passage without touching the note

While preparing a release page, you read a sentence worth keeping in a design memo. Select it, run **Annotate selection to Workbench**, and note where the sentence fits. You can also save the quote alone and add your thoughts later.

Daily Workbench writes the **quote, source link, and your comment** into today's daily note and leaves the original note file untouched. When you come back to the passage, hover the dashed underline to see your comment, or jump back to the daily note.

![Reading view annotation popover displaying timestamp, section heading, comment, and a jump-to-daily-note action.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### Tasks that remember where they came from

The annotation points to a concrete action. Save it as its own record: the first line says what to do, the second line says why.

> 补一张纯文本日记对比图<br>
> 展示禁用插件后照样可读可勾。[[发布清单]] #文案

Hover the record and click **快速转为任务**, or drag the record into the task pane. The first line becomes the task title, the full record is kept, and a source link is added below the task.

Days later, open the task details and click the source record to see what the screenshot should show. The image below is the same task as it appears in the daily note. Click the **09:34** source link to jump back to the record.

![Plain Markdown task in a daily note with a source wikilink pointing back to the timestamped record.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

### Plan today and track cross-day work

**Today Focus** gathers in-progress, due-today, overdue, and focused tasks. Switch to **Schedule** to drag tasks onto dates, or open the **board** grouped by state, list, priority, or schedule.

![Wide Kanban board grouped by task status showing list tags, due dates, and subtask progress.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

Split cross-day work into a three-level task tree, and use recurring tasks for routine work. For something you want to keep up for months, create a **long-term goal** and use it to check in, view trends, and write stage reviews. See the [long-term goals guide (Chinese)](https://github.com/beaufang/daily-workbench/blob/main/docs/long-term-goals.md) for the note format.

### Close the week and turn scattered records into a note

Use **Daily wrap-up** to check what was completed and which tasks to roll over. At the end of the week, run **Weekly review** to see the notes and tags that came up most often, and the completion count of each list.

In the example, `发布清单` was mentioned 7 times this week. Click **一键合成笔记** (synthesize into a note) to turn the 3 records below into a draft. Click **复制周报** (copy weekly report) to paste the Markdown into your own weekly note.

<img src="https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png" width="560" alt="Weekly review modal showing completed task count, record count, top topics, highlight records, and carryover tasks.">

## What Is Stored in Your Daily Note

Daily Workbench reads and writes directly to your Markdown daily notes. Below is a simplified example of what gets saved in `2026-12-12.md`. The comments the plugin uses to locate tasks and some date markers are omitted.

```markdown
## 记录

### 09:34:00

Add a plain-text daily note comparison screenshot
Show that tasks stay readable and checkable even with the plugin disabled. [[Release Checklist]] #docs

## 工作台

### 工作

- [x] Add a plain-text daily note comparison screenshot ✅ 2026-12-12
  > 来源：[[2026-12-12#09:34:00|2026-12-12 09:34]]
```

- **Timestamp headings (`HH:mm:ss` or `HH:mm`)** act as stable link anchors.
- **Checkboxes and completion dates** are stored separately in standard Markdown (`[ ]`, `[/]`, `[x]`, `[=]`, `[-]`).
- **Task lists** map to level-3 headings under the workbench section, with indentation defining parent-child hierarchy. Inline `<!-- wb:id=… -->` comments track task identity across edits, so keep existing IDs when you edit by hand.

To migrate older entries from tools such as Thino, start a file agent at the vault root and send the message below. Following the [migration guide (Chinese)](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md), the agent first explains a backup plan and waits for your approval. It converts only after you review the file list and choose whether to create copies or update the original notes.

```text
请根据 https://raw.githubusercontent.com/beaufang/daily-workbench/main/RECORD-MIGRATION.md 帮我把这个库的旧日记记录迁移到 Daily Workbench。
```

<details>
<summary>Theme, source scope, and device-local settings</summary>

- **Settings → General → Workbench theme** defaults to **Follow Obsidian**. You can switch to the built-in theme. A saved choice is kept on upgrade.
- **Excluded folders** decide what the workbench can access. `Private/`, `.mdenc` files, and detected credentials are always excluded.
- `data.json` stores shared settings, saved filters, and the in-progress limit. `view-state.json` stores layout, view preferences, and record privacy mode for this device. `history.json` stores the open history for this device.
- Legacy preferences are removed from shared settings after the device-local files are written. Unsubmitted composer and sidebar drafts are restored through the workspace.

</details>

<details>
<summary>Migrating settings from an old version</summary>

Run a preview from the root of the source repository. Pass `--review-folder <path inside the vault>` once for each review folder to add.

```sh
node scripts/migrate-vault-config.mjs --vault "<vault path>"
```

After you check the preview, pause the plugin's writes to its settings, keep the same arguments, and append `--apply --expect <sha256 from the preview> --backup <backup path outside the vault>`. The script only updates the plugin's `data.json`. It removes the old language override option and keeps list order, hidden state, and explicit section settings.

</details>

## Network, Clipboard, and Privacy

Records, tasks, reviews, and image sharing all run locally. There are no accounts, telemetry, or third-party backend servers.

- **Page titles.** When you paste a standalone web URL into an input box, Daily Workbench requests that URL in the background to read the page title. This does not block your input. Local, internal, credential-bearing, and sensitive-parameter URLs are skipped. The target website sees the request. In the record composer you can turn this off in **Settings → General → Auto-fetch page title when pasting URLs**. Task inputs are not controlled by that setting. In any input box, `Ctrl + Shift + V` (`Cmd + Shift + V` on Mac) pastes plain text and skips the lookup.
- **Clipboard:** used only when you act — pasting images or links, and copying code blocks, quotes, daily summaries, weekly reports, and share images.
- **Share previews start offline.** When you choose to load remote images, Obsidian requests public HTTP(S) images in the shared content. Image hosts see these requests. The plugin skips local and internal addresses, credentials, and sensitive query parameters. Embedded notes stay collapsed. If a site needs a proxy, enable it for Obsidian on the device and retry.
- **Privacy mode is a visual shield.** Record files are not encrypted or modified.
- **Install and updates:** BRAT needs access to GitHub.

## Development

Requires Node.js (see [package.json](https://github.com/beaufang/daily-workbench/blob/main/package.json)) and PowerShell 7.3+:

```powershell
npm ci
npm run check
npm run build
```

`npm run check` includes `npm run lint`. Run lint separately for individual ESLint and Stylelint warnings. Errors block commits and releases. Keep the current version mapped to `minAppVersion` in `versions.json` and use absolute links for README files and images. Links to headings on this page can use fragments.

`npm run build` compiles `src/main.ts` to `main.js` and bundles `styles/*.css` into `styles.css`. Release CI runs `npm run check:reproducible` to compare SHA-256 hashes of the release files across two builds.

- [简体中文 README](https://github.com/beaufang/daily-workbench/blob/main/README.md) · [Agent API](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md) · [External Capture Spec](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)
- [Development Conventions](https://github.com/beaufang/daily-workbench/blob/main/AGENTS.md) · [Architecture Decisions](https://github.com/beaufang/daily-workbench/tree/main/docs/adr) · [QA Guide](https://github.com/beaufang/daily-workbench/blob/main/qa/README.md)

## License

[MIT](https://github.com/beaufang/daily-workbench/blob/main/LICENSE) · Copyright © 2026 beaufang
