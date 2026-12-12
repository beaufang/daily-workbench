# 工作台 Agent 草稿接口

Obsidian 内运行的插件或集成可以使用已经加载的 `daily-workbench` 实例的 `agentApi`。接口版本为 `1`。调用前检查工作台是否启用。针对外部工具，由相应 Obsidian 集成将草稿交给该接口。

## 查询摘要

```js
const api = app.plugins.plugins['daily-workbench']?.agentApi
const today = await api?.summary({ range: 'today' })
const day = await api?.summary({ range: 'day', date: '2026-11-29' })
```

`range` 支持 `today`、`week`、`month` 和 `day`，分别对应今天、近七天、近三十天和指定日期。返回 `from`、`to`、所选期间的记录摘要和已完成任务，以及当前未完成的聚焦任务。`incomplete` 表示部分允许来源读取失败。记录摘要包含日期、时间、简短文本及可用的原生来源引用。内容经过范围校验、格式清洗和敏感信息过滤。

## 审阅任务草稿

```js
await api.reviewTasks([
  {
    title: '核对发布回滚步骤',
    list: '工作',
    priority: 'high',
    due: '2026-11-30',
    source: '[[2026-11-29#09:20:03|2026-11-29 09:20]]',
    children: [
      { title: '验证恢复脚本', children: [{ title: '保存演练证据' }] },
    ],
  },
])
```

每批可传入 1 到 30 项。名称必填，优先级使用 `highest`、`high`、`medium`、`normal`、`low`、`lowest`，截止日使用 `YYYY-MM-DD`，任务结构最多三层。来源必须指向允许范围内可唯一定位的记录。用户可以选择保留项、编辑字段并确认写入。日记正本在审阅期间变化时，界面保留草稿，用户可更新写入位置后重试。一次确认生成一次组合撤销。

## 暂存记录草稿

```js
await api.stageRecord('今天完成演练，并记录恢复耗时。')
```

草稿进入记录框，实际提交由用户通过「记录」或 `Ctrl/Cmd + Enter` 完成。已有未提交内容时，用户选择替换、追加或另开长文预览。传入草稿中的一至三级 Markdown 标题降为四级，以保留日记的记录边界。
