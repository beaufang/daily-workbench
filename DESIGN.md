---
name: Daily Workbench 工作台
description: Obsidian 内的本地日记、记录与任务工作台
colors:
  paper: "#f6f5f0"
  card: "#ffffff"
  ink: "#242a22"
  muted: "#576253"
  faint: "#616b5d"
  line: "#e6e7df"
  line-subtle: "#eeefe8"
  control-line: "#828d78"
  soft: "#eceee6"
  grip: "#d1d6c8"
  axis: "#dfe2d6"
  accent: "#4a653c"
  accent-hover: "#3b522f"
  accent-ink: "#ffffff"
  wash: "#eaf0e4"
  hover: "#f0f2eb"
  alert: "#b53830"
  alert-bg: "#fbeceb"
  warn: "#966008"
  warn-bg: "#fdf4e3"
  star: "#9a6309"
  soon: "#565e55"
  heat-1: "#dfe8d6"
  heat-2: "#b7cca5"
  heat-3: "#5d7d4b"
  heat-4: "#4a653c"
  toast-bg: "#242a22"
  toast-ink: "#f6f5f0"
  toast-accent: "#a2c08d"
  toast-err-bg: "#9e2a23"
  toast-err-ink: "#ffffff"
  dark-wash: "#283324"
  detail-shadow-ink: "rgba(0,0,0,.32)"
  popup-shadow-ink: "rgba(0,0,0,.35)"
  longform-shadow-ink: "rgba(0,0,0,.42)"
typography:
  workbench:
    fontFamily: "\"Inter\",\"Segoe UI Variable\",-apple-system,\"PingFang SC\",\"HarmonyOS Sans SC\",\"MiSans\",\"Microsoft YaHei UI\",var(--font-interface,system-ui),sans-serif"
    lineHeight: 1.6
  modal-title:
    fontFamily: "\"Inter\",\"Segoe UI Variable\",-apple-system,\"PingFang SC\",\"HarmonyOS Sans SC\",\"Microsoft YaHei UI\",var(--font-interface,system-ui),sans-serif"
    fontSize: "16px"
    fontWeight: 650
    letterSpacing: "0.01em"
  compact-hint:
    fontSize: "11px"
  metadata:
    fontSize: "11px"
  control-label:
    fontSize: "12px"
  form-label:
    fontSize: "13.5px"
  record-text:
    fontSize: "13.5px"
    lineHeight: 1.72
  task-title:
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.55
  capture-body:
    fontSize: "14px"
    lineHeight: 1.7
  longform-body:
    fontSize: "15px"
    lineHeight: 1.9
rounded:
  grip: "2px"
  compact: "4px"
  control: "6px"
  segment: "8px"
  track: "9px"
  popup: "10px"
  card: "12px"
  large: "14px"
  pill: "999px"
components:
  primary-button:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.segment}"
  search-field:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.segment}"
    height: "30px"
  longform-editor:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.longform-body}"
    rounded: "{rounded.popup}"
---

# Daily Workbench 工作台

## Overview

工作台把记录和任务放在同一个 Obsidian 视图中。日记是业务数据的正本。界面用纸面、细线和低饱和绿区分阅读内容、操作和当前状态。样式数值以 [`styles/`](styles/) 中的 CSS 为准，`styles.css` 由构建合并生成。

## Colors

内置主题的浅色用暖白 `paper` 作底，深色由 Obsidian 的 `.theme-dark` 切换。`card` 用于输入、卡片和浮层，`ink` 用于正文，`muted` 和 `faint` 用于辅助信息。普通边界用 `line` 或 `line-subtle`，需要容易识别的控件边界用 `control-line`。

默认选择「跟随 Obsidian」，工作台的背景、正文、强调色和浮层从宿主主题变量取值。设置页使用宿主控件的原生强调色。

界面与用户 Markdown 是两条边界。界面标签、数值与标题用工作台自己的类（如 `label`、`kpi-value`）从 `ink`、`accent` 等令牌取色，不借 `strong`、`em` 这类会被主题上色的语义元素撑字重，第三方主题的全局加粗色或标题色不会染进界面。记录、批注、任务标题与复盘预览里的 `**加粗**`、`*斜体*`、`==高亮==` 则始终跟随库级 `--bold-color`、`--bold-weight`、`--italic-color`、`--text-highlight-bg`，与阅读视图一致；工作台只决定容器的基础字色，不遮蔽这些变量。「跟随 Obsidian」只切换界面调色板，不改变这条规则。

`accent`、`accent-hover` 和 `accent-ink` 管理主要操作。`wash` 对应选中或关联内容，`hover` 对应悬停。`alert` 和 `warn` 分别用于错误或危险操作、警告或临期提示。颜色要和图标、状态或文字一起表达含义。

| 角色 | 浅色 | 深色 |
| --- | --- | --- |
| `--wb-paper` | `#f6f5f0` | `#191c18` |
| `--wb-card` | `#ffffff` | `#222620` |
| `--wb-ink` | `#242a22` | `#e6e8e1` |
| `--wb-muted` | `#576253` | `#a4ad9f` |
| `--wb-faint` | `#616b5d` | `#8d9789` |
| `--wb-line` | `#e6e7df` | `#2e342c` |
| `--wb-control-line` | `#828d78` | `#8d9983` |
| `--wb-accent` | `#4a653c` | `#a2c08d` |
| `--wb-wash` | `#eaf0e4` | `#283324` |
| `--wb-alert` | `#b53830` | `#e28b83` |
| `--wb-warn` | `#966008` | `#e2b155` |
| `--wb-toast-err-bg` | `#9e2a23` | `#6e2420` |

## Typography

内置主题（包括长文编辑区）优先使用 `Inter`，随后是 `Segoe UI Variable`、`-apple-system`、`PingFang SC`、`HarmonyOS Sans SC`、`MiSans`、`Microsoft YaHei UI`、`var(--font-interface,system-ui)` 和 `sans-serif`。模态标题和 `.wb-modal` 使用相同的顺序，跳过 `MiSans`。安装环境和字形覆盖决定实际字体。选择「跟随 Obsidian」时使用宿主的 `--font-interface`。

| 用途 | 字号 | 行高或字重 |
| --- | --- | --- |
| 工作台辅助信息 | 常用 11–12px | 紧凑提示用 11px |
| 模态表单文字 | 13.5px | — |
| 记录正文 | 13.5px | 行高 1.72 |
| 任务标题 | 14px | 行高 1.55，字重 500 |
| 闪记输入 | 14px | 行高 1.7 |
| 长文编辑正文 | 15px | 行高 1.9 |
| 模态标题 | 16px | 字重 650，字距 0.01em |

主界面字号为 11、12、13.5、14、16px。长文正文保留 15px。紧凑按钮、工具栏控件和弹窗表单分别使用 24、30 和 34px，手机单独扩大触控范围。

## Layout

顶栏高 46px。日期及日记入口在左，宽屏的工作区视图切换居中，收口与功能菜单等操作在右。宽屏默认双栏，记录栏从 42% 起，可拖动分隔柄调整。记录内容在双栏限宽 680px，在独占视图限宽 740px。

工作台容器宽度在 921–1080px 区间内以图标与紧凑数字保留今日脉搏；到 920px 及以下切换为单栏，用「记录」「任务」页签切换并隐藏今日脉搏。到 600px 时收起部分顶栏操作的文字，保留图标和可访问名称。任务面板在 860px 和 520px 分别调整自己的布局，依据面板宽度适配分屏。

## Elevation & Depth

常规状态由背景和边线建立层次。`--wb-shadow-sm` 用于轻量控件和激活页签，`--wb-shadow-md` 用于弹出控件，`--wb-shadow-float` 用于浮层。深色主题有独立的阴影值。键盘焦点使用描边或可见的强调色轮廓。CSS 为动效与过渡提供统一的 `prefers-reduced-motion` 降级样式，并为触屏设备保留操作可见性。

## Shapes

常规控件半径 6px，分段控件和小按钮常用 8px，弹出面板常用 10px。工具栏按钮用 7px。卡片和较大容器分别有 12px 与 14px token。抓柄与小色块用 2px，小型标签和复选框可用 4px。顶部视图切换轨道和部分计数用 9px，另有 999px 胶囊半径。

## Components

- **日期与视图切换**。点击日期打开今日日记，旁边的下拉入口打开日期选择器。今日脉搏用三个可聚焦的小胶囊，激活时显示强调色和按下状态。顶部窄屏页签（「记录」「任务」及手机顶栏固定「目标」）的选中项使用强调色文字、淡色底和 3px 底部指示线；轨道内的圆角分段控件使用强调色文字、淡色底与柔和细描边，不再叠加底部下划线。未选中项底色透明，悬停只作轻微提示。键盘焦点描边独立于选中态。
- **记录与编辑**。闪记工具栏包含编辑动作、保存反馈和提交按钮。长文编辑使用独立模态和宽松行距。记录面板呈现时间、内容和相应操作。
- **任务与详情**。任务视图切换、搜索和筛选位于面板工具栏。任务标题悬停时在行尾渐显同底色操作区，操作区融入行背景不遮挡标题。完成与放弃使用淡色和删除线。打开详情时，关联任务行用浅底和 3px 强调色内侧标记，与仅选中的任务行区分。
- **关联内容与审阅**。任务详情中的记录引用使用紧凑的时间和摘要。今日收口、历史回顾和 Agent 审阅使用原生模态，操作可换行，保留局部状态和键盘焦点。笔记高亮沿用回顾的模式切换和卡片布局。段首彩色圆点转为摘录的同色浅衬底，正文使用主题文字色。点击卡片或激活笔记名可打开对应原文行。
- **悬停提示**。按钮、日期和快捷操作统一使用 Obsidian 原生工具提示。图标控件提供可访问名称，链接预览沿用来源卡片。
- **控件与反馈**。主要操作用强调色实底。轻量操作用文字或图标。筛选与状态同时提供标签或可访问名称，保存和失败通过局部状态或提示反馈。

## Do's and Don'ts

- 在插件样式分片中改样式，使用现有 `--wb-*` 变量和 Obsidian 主题机制。相关规则见 [插件说明](README.md)。
- 为键盘焦点、打开状态和错误保留可见反馈。图标按钮保留可访问名称，浅色和深色都应可读。
- 新控件复用已有字体栈和常用尺寸。避免新增仅为装饰的强调色、阴影和状态标记。
