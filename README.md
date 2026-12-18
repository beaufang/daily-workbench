# Daily Workbench

**Capture notes, turn them into linked tasks, and review your week directly in your daily notes.**

Daily Workbench brings your daily journal entries and cross-day tasks together in a single dual-pane workspace. Every note, task, recurrence rule, and source backlink is stored directly in your plain Markdown daily notes—so everything remains readable, checkable, and traceable even if you disable the plugin.

**Language:** English · [简体中文](https://github.com/beaufang/daily-workbench/blob/main/README.zh-CN.md)

[Installation](#installation) · [Watch Demo (1m 09s)][demo] · [Workflow Highlights](#workflow-highlights) · [Daily Note Format](#what-is-stored-in-your-daily-note) · [Privacy & Network](#network-clipboard-and-privacy)

[![Daily Workbench demo video](https://raw.githubusercontent.com/beaufang/daily-workbench/main/resouces/%E5%B0%81%E9%9D%A2%E6%B5%B7%E6%8A%A5.png)][demo]

[demo]: https://www.bilibili.com/video/BV1snywzkEsL

## Installation

Requires **Obsidian Desktop 1.8.7 or later**.

- **Obsidian Community Plugins (recommended):** Open **Settings → Community plugins → Browse**, search for `Daily Workbench`, then click **Install** and **Enable**.
- **BRAT (early releases):** Add `https://github.com/beaufang/daily-workbench` in [BRAT](https://github.com/TfTHacker/obsidian42-brat).

<details>
<summary>Migrating from 0.66.x or earlier (<code>obsidian-home</code>)</summary>

Starting with `0.67.0`, the plugin ID changed from `obsidian-home` to `daily-workbench`.

1. Back up your vault's `.obsidian/` directory outside the vault, disable the legacy `obsidian-home` plugin, and remove its old BRAT entry if tracked.
2. Install `daily-workbench` (`0.67.0+`) without enabling it yet, then close Obsidian.
3. Copy `data.json`, `view-state.json`, and `history.json` from your backed-up `plugins/obsidian-home/` folder into `.obsidian/plugins/daily-workbench/`. Do not copy legacy plugin binaries.
4. Move the disabled legacy folder out of `.obsidian/plugins/`, reopen Obsidian, enable Daily Workbench, and rebind any custom hotkeys. Daily notes, task IDs, and backlinks require no changes.

</details>

### Write your first note

If you already use the core **Daily Notes** plugin or **Periodic Notes**, Daily Workbench automatically detects your daily note folder and filename format. You can also configure a custom folder, date format, and section headings in **Settings → Daily Workbench**.

Click the house icon in the left ribbon or run the command **Open Workbench** (`打开工作台`). Type a note in the left pane and press `Ctrl + Enter` (or `Cmd + Enter`) to save it into today's daily note.

![Dual-pane workbench view showing timestamped notes and reading annotations on the left and focused tasks on the right.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/overview.png)

*Screenshots use the Minimal light theme in a sample vault. Daily Workbench follows your active Obsidian theme by default. You can switch to the built-in theme in settings.*

## Workflow Highlights

### Non-invasive reading annotations

Select any passage in a vault note and run the annotate command. Daily Workbench writes the **quote, source link, and your comment** into today's daily note while leaving the original note file completely untouched. When you revisit the note, hover the subtle dashed underline to inspect your annotation or jump back to the daily note.

![Reading view annotation popover displaying timestamp, section heading, comment, and a jump-to-daily-note action.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/annotation.png)

### Tasks that remember where they came from

Hover any daily record and click to convert it into a task—or drag it directly into the task pane. The first line becomes the task title while a source link points back to the exact timestamped entry in your daily note.

![Plain Markdown task in a daily note with a source wikilink pointing back to the timestamped record.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/source.png)

### Plan today and track cross-day work

**Today Focus** gathers in-progress, due-today, overdue, and focused tasks. Switch to **Schedule** to drag tasks onto dates, or open the **Kanban board** grouped by status, list, priority, or schedule.

![Wide Kanban board grouped by task status showing list tags, due dates, and subtask progress.](https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/board.png)

- **Nested subtasks:** Up to three levels deep, each with independent due dates, priorities, and completion states.
- **Focus timer:** Start a focus session on any task to track time, log progress entries, or complete it from the top bar.
- **Recurring tasks:** Supports common Tasks recurrence syntax such as `🔁 every week` and `when done`, with undo support.
- **Long-term goals:** Maintain dedicated goal notes and goal task trees separate from daily note tasks ([details](https://github.com/beaufang/daily-workbench/blob/main/docs/long-term-goals.md)).

### Daily wrap-up and weekly review

Use **Daily Review** to review completed tasks and roll over unfinished work. At the end of the week, run **Weekly Review** to inspect frequently mentioned notes, tags, and per-list completion metrics, synthesize selected records into a draft note, or copy a Markdown weekly report.

<img src="https://raw.githubusercontent.com/beaufang/daily-workbench/main/docs/screenshots/weekly.png" width="560" alt="Weekly review modal showing completed task count, record count, top topics, highlight records, and carryover tasks.">

## What Is Stored in Your Daily Note

Daily Workbench reads and writes directly to your Markdown daily notes. Below is a simplified example of what gets saved in `2026-12-12.md`:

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
- **Checkboxes and completion dates** are stored in standard Markdown and Tasks-compatible format (`[ ]`, `[/]`, `[x]`, `[=]`, `[-]`).
- **Task lists** map to level-3 headings under the workbench section, with indentation defining parent-child hierarchy. Inline `<!-- wb:id=… -->` comments track task identity across edits.

To migrate older entries, start a file agent at the vault root and ask it to follow the [migration guide (Chinese)](https://github.com/beaufang/daily-workbench/blob/main/RECORD-MIGRATION.md). First approve the backup plan. Then review the file list and choose whether to create copies or update the original notes.

## Additional Features

- **Focused writing tab & sidebar capture:** Open a dedicated writing tab (with live preview, attachments, and continuous/stream capture modes) or dock a quick capture box in the right sidebar that links to the active note and displays related history.
- **Distill to notes:** Append selected records to an existing note/heading or synthesize multiple records into a new note with source backlinks.
- **Highlight & vault review:** Sample `==highlights==` or notes from configured review folders and jump straight back to the source passage.
- **Privacy mode (`Alt + P`):** Blur daily records during screen sharing while keeping tasks visible; source files are never modified or encrypted.
- **Vault-wide task aggregation:** Optionally surface unchecked Markdown tasks from other allowed vault folders without inserting IDs into those notes.
- **Excluded folders & built-in safeguards:** Respects user-configured excluded folders and always excludes `Private/`, `.mdenc`, and detected credential files.

## Network, Clipboard, and Privacy

- **Local-first by default:** Daily notes, tasks, annotations, and reviews run entirely locally with no accounts, no telemetry, and no third-party backend servers.
- **Optional URL title lookup:** When you paste a standalone `http://` or `https://` URL into the note composer or a link-title input, Daily Workbench fetches public URLs in the background via Obsidian's `requestUrl` API without blocking submission solely to extract the page `<title>`, automatically skipping local, private, or sensitive-parameter URLs. You can disable this completely in **Settings → General → Auto-fetch page title when pasting URLs**, or use `Ctrl/Cmd + Shift + V` to paste plain text.
- **Clipboard access:** Used only on explicit user actions—pasting images/URLs into records and copying code blocks or Markdown weekly review summaries to the clipboard.
- **Local plugin state:** Shared preferences live in `data.json`, while device-specific layout state (`view-state.json`) and open history (`history.json`) are stored locally in the plugin folder under your vault's config directory.

## Development

Requires Node.js (see [package.json](https://github.com/beaufang/daily-workbench/blob/main/package.json)) and PowerShell 7.3+:

```powershell
npm ci
npm run check
npm run build
```

`npm run check` includes `npm run lint`. Run lint separately for individual ESLint and Stylelint warnings. Errors block commits and releases. Keep the current version mapped to `minAppVersion` in `versions.json` and use absolute links for README files and images. Links to headings on this page can use fragments.

`npm run build` compiles `src/main.ts` to `main.js` and bundles `styles/*.css` into `styles.css`. Release CI runs `npm run check:reproducible` to compare SHA-256 hashes of the release files across two builds.

- [Chinese Documentation](https://github.com/beaufang/daily-workbench/blob/main/README.zh-CN.md) · [Agent API](https://github.com/beaufang/daily-workbench/blob/main/AGENT-API.md) · [External Capture Spec](https://github.com/beaufang/daily-workbench/blob/main/EXTERNAL-CAPTURE.md)
- [Development Conventions](https://github.com/beaufang/daily-workbench/blob/main/AGENTS.md) · [Architecture Decisions](https://github.com/beaufang/daily-workbench/tree/main/docs/adr) · [QA Guide](https://github.com/beaufang/daily-workbench/blob/main/qa/README.md)

## License

[MIT](https://github.com/beaufang/daily-workbench/blob/main/LICENSE) · Copyright © 2026 beaufang
