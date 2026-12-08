# zn-ask-user-question

[![npm](https://img.shields.io/npm/v/zn-ask-user-question.svg)](https://www.npmjs.com/package/zn-ask-user-question)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

让模型先问，而不是猜。这个 pi 包提供一个工具 `ask_user_question`：一次最多
四个选择题，每个选项带说明和 Markdown 预览，每道题都可以自由输入，也可以
附加备注；Review 页还有一个覆盖整个问卷的全局备注。

它专为**手机上的 Pi Web** 设计：粗指针下所有点击目标至少 44px；文本输入框
使用 16px 字体（iOS 聚焦时不会放大）；点按选中后预览保持可见；不依赖悬停
或实体键盘。pi CLI 使用同一个问卷的 TUI 版本。

![手机上的 ask_user_question 卡片](https://raw.githubusercontent.com/zinc0x1E/zn-ask-user-question/main/docs/card-mobile.jpg)

## 安装

```sh
pi install npm:zn-ask-user-question
```

Pi Web：设置 › 插件，添加 `npm:zn-ask-user-question`，然后新建会话。想先看
一次效果：

```text
/ask-user-question-demo
```

该命令让 agent 规划一个小型 todo 应用，并先问三个问题：语言（带代码预览）、
存储方式、可选功能。

## 工具参数

```json
{
  "questions": [
    {
      "question": "服务应该使用哪个数据库？",
      "header": "数据库",
      "options": [
        {
          "label": "PostgreSQL",
          "description": "关系型，强一致",
          "preview": "## PostgreSQL\n\n- 托管备份\n- 一个连接串\n\n```bash\nDATABASE_URL=postgres://app:secret@db:5432/app\n```"
        },
        {
          "label": "SQLite",
          "description": "单文件，零配置",
          "preview": "**单文件。**\n\n```bash\nDATABASE_URL=file:./app.db\n```"
        }
      ]
    }
  ]
}
```

- 1 到 4 道题，每题 2 到 4 个选项。
- `header` 是标签页名称，最多 16 个字符。
- `label` 是选项文字，最多 60 个字符。
- `description` 说明选择它意味着什么，或有什么代价。
- `preview` 可选，Markdown：标题、列表、代码块、引用、行内代码、粗体、斜体、
  链接。宽卡片上显示在选项旁边，手机上显示在选项下方。点按选中后仍然可见。
- `multiSelect` 允许选择多个选项。
- “Type something.”、“Next” 和 Review 标签页由 UI 添加。模型不能把
  `Other`、`Type something.`、`Next` 用作选项标签。

多道题时，卡片会多一个 **Review** 标签页：列出所有答案和备注，标出未答
题目，并允许跳回修改。允许只答一部分；模型会看到哪些题没有回答。

## 备注

每道题都有一个可选的 **Note** 按钮。备注会附在该答案上，以
`user notes: …` 的形式交给模型。Review 页还有一个覆盖整个问卷的备注，以
`global note: …` 的形式交给模型。

备注不会让空答案变成已答。只有备注也可以随部分提交一起发送；只有全局备注
也可以提交问卷。

## 操作

| | 触屏 | 键盘 |
|---|---|---|
| 选择选项 | 点按 | `1`–`9`，或 ↑↓ 加 Enter |
| 多选开关 | 点按 | Space 或 Enter |
| 自定义答案 | 点输入框后输入 | 最后一个数字，输入，Enter |
| 备注 | Note 按钮 | `n` |
| 下一题 | Next | → 或 Tab |
| 返回 | Back | ← 或 Shift+Tab |
| 查看答案 | Review 标签 | →/Tab 到 Review |
| 提交 | Submit | 在 Review 上按 Enter |
| 取消 | Cancel | Esc |

单选时点按选项**不会**自动跳到下一题。这是刻意的：手机上自动跳转会隐藏
预览，来不及看。先选，再看，然后按 Next。

TUI 中，`Shift+Enter` 在自定义答案或备注中换行，`Ctrl+U` 清空自定义答案，
`Ctrl+G` 打开 Pi 的编辑器，`Ctrl+]` 把问卷折叠成一行。`Ctrl+]` 和 `n` 都
可以配置。

## 答案结构

每道题的答案是 `{ selected: string[], other?: string, notes?: string }`。
`selected` 是选项标签，`other` 是用户自己输入的文字，`notes` 是可选的备注。
多选题可以同时包含选项和自由文本。

工具结果会把答案作为文本交给模型，同时在 `details` 中保留结构化数据：

```json
{
  "questions": ["…"],
  "answers": [
    {
      "questionIndex": 0,
      "question": "使用哪个数据库？",
      "kind": "option",
      "answer": "PostgreSQL",
      "selected": ["PostgreSQL"],
      "preview": "…"
    },
    {
      "questionIndex": 1,
      "question": "需要哪些附加功能？",
      "kind": "multi",
      "answer": "and dark mode",
      "selected": ["Search", "Export"],
      "other": "and dark mode",
      "notes": "审计日志之后再上线"
    }
  ],
  "cancelled": false,
  "globalNote": "周五上线",
  "unanswered": []
}
```

`kind` 是 `option`、`custom`、`multi` 或 `blank`。取消时 `answers` 为
`null`，文本为 `The user declined to answer the questions.`。如果答案包含
题目中不存在的选项、单选题选了多个选项，或单选题同时选了选项和自由文本，
也按取消处理。浏览器传来的答案会在扩展里再校验一次。

## 事件

另一个程序可以直接回答或取消打开的问卷，不需要模拟按键。所有 payload 都是
JSON-safe。

```ts
import {
  ASK_USER_ANSWER_EVENT,
  ASK_USER_ANSWER_RESULT_EVENT,
  ASK_USER_PROMPT_EVENT,
} from "zn-ask-user-question/events";

pi.events.on(ASK_USER_PROMPT_EVENT, ({ toolCallId, questions }) => {
  pi.events.emit(ASK_USER_ANSWER_EVENT, {
    toolCallId,
    requestId: "r1",
    answers: [
      { questionIndex: 0, optionIndexes: [1], notes: "用 17" },
      { questionIndex: 1, optionIndexes: [0, 2], text: "and dark mode" },
    ],
    globalNote: "周五上线",
  });
});

pi.events.on(ASK_USER_ANSWER_RESULT_EVENT, ({ ok, code, reason, requestId }) => {
  // ok: true，或 code: not_found | invalid_payload | invalid_answer
});
```

- `zn:ask-user:prompt`：校验通过后、对话框打开前触发。
- `zn:ask-user:blocked`：等待期间触发，payload 为 `{ active, toolCallId, label }`；
  `herdr:blocked` 为 Herdr 的 Pi 集成提供同样的信号。
- `zn:ask-user:answer`：回答或取消一个问卷。每道题必须恰好回答一次；
  索引从 0 开始且不能重复；自定义文本不能为空。第一个答案生效。
- `zn:ask-user:answer-result`：每次尝试返回一个结果。

完整 payload 见 [docs/events.md](docs/events.md)。

## 配置

可选。扩展注册时读取一次，从不写入：

```text
$XDG_CONFIG_HOME/zn-ask-user-question/config.json
# 或 ~/.config/zn-ask-user-question/config.json
```

```json
{
  "collapseKey": "alt+o",
  "notesKey": "n",
  "guidance": {
    "description": "只要需求不明确，就用结构化问题问用户。",
    "promptSnippet": "拿不准时先问我",
    "promptGuidelines": [
      "把所有澄清问题合并成一次 ask_user_question 调用。"
    ]
  }
}
```

| 设置 | 默认值 | 作用 |
|---|---|---|
| `collapseKey` | `"ctrl+]"` | 把 TUI 问卷折叠成一行。`"off"` 关闭。 |
| `notesKey` | `"n"` | 在 TUI 中打开备注编辑器。可以是单个字符，或 `"ctrl+n"` 这类键名。 |
| `guidance.*` | 内置 | 替换工具描述、提示片段或使用规则。 |

JSON 格式错误会警告并回退到默认值；单个值不合法会静默回退。详见
[docs/configuration.md](docs/configuration.md)。

## 实现

扩展注册工具，并按 Pi Web 的
[ADR 0008](https://github.com/agegr/pi-web/blob/main/docs/adr/0008-web-plugins.md)
约定发出两条消息：

```ts
pi.events.emit("pi-web/v1/claim-ui", { toolCallId });
pi.events.emit("pi-web/v1/tool-card", {
  tool: "ask_user_question",
  entry: "./web/ask-user-question.ts",
});
```

pi CLI 忽略这两条消息，绘制 `questionnaire.ts`。Pi Web 改为绘制自包含的
`web/ask-user-question.ts` 卡片；卡片加载失败时回退到 TUI 面板。在 RPC/ACP
宿主中，扩展走宿主自己的 select/input 对话框。非交互运行时，工具会在回合
开始前从模型的工具列表中移除。

卡片使用 Pi Web 的主题变量（`--bg`、`--text`、`--accent` 等），跟随应用的
明暗主题，并遵守 `prefers-reduced-motion`。

## 兼容性

- 支持扩展工具和 `ctx.ui.custom` 的 pi。
- 支持 Web 插件（ADR 0008）的 Pi Web。包使用 `pi-web/v1` 通道。
- Node.js 22.19 或更新版本（与 Pi Web 要求一致）。

本包注册的工具名是 `ask_user_question`。不要和其他注册同名工具的包一起
安装（例如 `@juicesharp/rpiv-ask-user-question`）：后注册的会覆盖先注册的。
只保留一个。

## 开发

```sh
npm install
npm test
npx tsc -p tsconfig.json
npm pack --dry-run
```

仓库测试覆盖校验、答案规范化、文本格式化、外部答案、配置，以及卡片模块的
语法。卡片还在无头 Chromium 的触屏手机视口（390×844）中验证过：点按、
Markdown 预览、备注、全局备注、Review、Submit 和结果摘要。

## 许可证

MIT © 2026 zinc0x1E
