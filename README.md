# zn-ask-user-question

[![npm](https://img.shields.io/npm/v/zn-ask-user-question.svg)](https://www.npmjs.com/package/zn-ask-user-question)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Let the model ask instead of guess. This pi package adds one tool,
`ask_user_question`: up to four multiple-choice questions in one call, typed
options with descriptions, Markdown previews, an always-available free-form
answer, per-question notes, and a global note on the review tab.

It is built for **Pi Web on a touch screen**. Every target is at least 44px on
a coarse pointer, text fields use a 16px font (iOS does not zoom on focus), a
tap selects and keeps the preview visible, and nothing needs hover or a
hardware keyboard. The pi CLI gets the same questionnaire as a TUI component.

![The ask_user_question card on a phone](https://raw.githubusercontent.com/zinc0x1E/zn-ask-user-question/main/docs/card-mobile.jpg)

## Install

```sh
pi install npm:zn-ask-user-question
```

In Pi Web: Settings › Plugins, add `npm:zn-ask-user-question`, then start a new
session. To see it once:

```text
/ask-user-question-demo
```

The command asks the agent to plan a small todo app and to ask three questions
first: language (with code previews), storage, and optional features.

## The tool

```json
{
  "questions": [
    {
      "question": "Which database should the service use?",
      "header": "Database",
      "options": [
        {
          "label": "PostgreSQL",
          "description": "Relational, strong consistency",
          "preview": "## PostgreSQL\n\n- managed backups\n- one connection string\n\n```bash\nDATABASE_URL=postgres://app:secret@db:5432/app\n```"
        },
        {
          "label": "SQLite",
          "description": "One file, zero setup",
          "preview": "**One file.**\n\n```bash\nDATABASE_URL=file:./app.db\n```"
        }
      ]
    }
  ]
}
```

- 1 to 4 questions, each with 2 to 4 options.
- `header` is the tab label, at most 16 characters.
- `label` is the choice, at most 60 characters.
- `description` says what the choice means or costs.
- `preview` is optional Markdown: headings, lists, code fences, quotes, inline
  code, bold, italic, and links. It appears beside the options on a wide card
  and below them on a phone. It stays visible after a tap.
- `multiSelect` lets the person pick several options.
- "Type something.", "Next", and the Review tab are added by the UI. The model
  must not author `Other`, `Type something.`, or `Next` as labels.

The card adds a **Review** tab when there is more than one question. It lists
every answer and note, marks blank questions, and lets the person jump back to
edit one before submitting. Partial answers are allowed; the model is told
which questions were left blank.

## Notes

Every question has an optional **Note** button. The note is attached to that
answer and reaches the model as `user notes: …`. The Review tab also has one
note for the whole questionnaire, which reaches the model as `global note: …`.

Notes never make a blank answer count as answered. A note alone can accompany a
partial submission, and a global note alone can submit the questionnaire.

## What the person can do

| | Touch | Keyboard |
|---|---|---|
| Pick an option | tap | `1`–`9`, or ↑↓ and Enter |
| Toggle multi-select | tap | Space or Enter |
| Own answer | tap the field and type | the last number, type, Enter |
| Note | Note button | `n` |
| Next question | Next | → or Tab |
| Back | Back | ← or Shift+Tab |
| Review | Review tab | →/Tab to Review |
| Submit | Submit | Enter on Review |
| Cancel | Cancel | Esc |

A single-select tap does **not** jump to the next question. That is deliberate:
on a phone it would hide the preview before it could be read. Pick, look, then
press Next.

In the TUI, `Shift+Enter` adds a line to a custom answer or note, `Ctrl+U`
clears the custom answer, `Ctrl+G` opens Pi's editor, and `Ctrl+]` collapses the
questionnaire to one line. `Ctrl+]` and `n` are configurable.

## Answer shape

Each answer is `{ selected: string[], other?: string, notes?: string }`.
`selected` holds option labels, `other` holds the person's own words, and
`notes` holds the optional note. A multi-select answer may contain both selected
options and free text.

The tool result carries the answers as text for the model and as structured
`details` for the card:

```json
{
  "questions": ["…"],
  "answers": [
    {
      "questionIndex": 0,
      "question": "Which database?",
      "kind": "option",
      "answer": "PostgreSQL",
      "selected": ["PostgreSQL"],
      "preview": "…"
    },
    {
      "questionIndex": 1,
      "question": "Which extras?",
      "kind": "multi",
      "answer": "and dark mode",
      "selected": ["Search", "Export"],
      "other": "and dark mode",
      "notes": "ship after the audit log"
    }
  ],
  "cancelled": false,
  "globalNote": "ship on Friday",
  "unanswered": []
}
```

`kind` is `option`, `custom`, `multi`, or `blank`. A declined questionnaire
returns `answers: null` and the text
`The user declined to answer the questions.` An answer naming an option the
question does not have, picking two options in a single-select question, or
picking both an option and free text in a single-select question is treated as
declined. The browser card's answer is checked again by the extension.

## Events

Another program can answer or cancel an open questionnaire without synthesizing
keystrokes. Every payload is JSON-safe.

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
      { questionIndex: 0, optionIndexes: [1], notes: "use 17" },
      { questionIndex: 1, optionIndexes: [0, 2], text: "and dark mode" },
    ],
    globalNote: "ship on Friday",
  });
});

pi.events.on(ASK_USER_ANSWER_RESULT_EVENT, ({ ok, code, reason, requestId }) => {
  // ok: true, or code: not_found | invalid_payload | invalid_answer
});
```

- `zn:ask-user:prompt` fires after validation and before the dialog.
- `zn:ask-user:blocked` fires with `{ active, toolCallId, label }` around the
  wait; `herdr:blocked` carries the same signal for Herdr's Pi integration.
- `zn:ask-user:answer` answers or cancels one questionnaire. Every question
  must be answered exactly once; indexes are 0-based and distinct; custom text
  is not blank. The first answer wins.
- `zn:ask-user:answer-result` reports one verdict per attempt.

See [docs/events.md](docs/events.md) for the full payloads.

## Configuration

Optional. The file is read once when the extension registers, and never
written:

```text
$XDG_CONFIG_HOME/zn-ask-user-question/config.json
# or ~/.config/zn-ask-user-question/config.json
```

```json
{
  "collapseKey": "alt+o",
  "notesKey": "n",
  "guidance": {
    "description": "Ask the user structured questions whenever requirements are ambiguous.",
    "promptSnippet": "Ask me before guessing on anything ambiguous",
    "promptGuidelines": [
      "Batch every clarifying question into one ask_user_question call."
    ]
  }
}
```

| Setting | Default | What it does |
|---|---|---|
| `collapseKey` | `"ctrl+]"` | Collapses the TUI questionnaire to one line. `"off"` disables it. |
| `notesKey` | `"n"` | Opens the note editor in the TUI. A single character or a key spec such as `"ctrl+n"`. |
| `guidance.*` | built in | Replaces the tool description, prompt snippet, or guidelines. |

Malformed JSON warns and falls back to defaults; a bad individual value falls
back silently. See [docs/configuration.md](docs/configuration.md).

## How it works

The extension registers the tool and emits two Pi Web messages from Pi Web's
[ADR 0008](https://github.com/agegr/pi-web/blob/main/docs/adr/0008-web-plugins.md)
contract:

```ts
pi.events.emit("pi-web/v1/claim-ui", { toolCallId });
pi.events.emit("pi-web/v1/tool-card", {
  tool: "ask_user_question",
  entry: "./web/ask-user-question.ts",
});
```

The pi CLI ignores both messages and draws `questionnaire.ts`. Pi Web draws the
self-contained `web/ask-user-question.ts` card instead, and falls back to the
TUI panel if the card cannot load. In RPC/ACP hosts the extension walks the
host's native select and input dialogs. In a non-interactive run the tool is
removed from the model's tool list before the turn starts.

The card uses Pi Web's theme variables (`--bg`, `--text`, `--accent`, …), so it
follows the app's light and dark themes and honors
`prefers-reduced-motion`.

## Compatibility

- Pi with extension tools and `ctx.ui.custom`.
- Pi Web with web plugins (ADR 0008). The package uses the `pi-web/v1`
  channels.
- Node.js 22.19 or newer, as Pi Web requires.

This package registers the tool name `ask_user_question`. Do not install it
next to another package that registers the same name (for example
`@juicesharp/rpiv-ask-user-question`): the last registration wins. Keep one.

## Development

```sh
npm install
npm test
npx tsc -p tsconfig.json
npm pack --dry-run
```

The repository tests cover validation, normalization, formatting, external
answers, configuration, and the card module's syntax. The card was also
exercised in headless Chromium at a phone viewport with touch enabled:
390×844, taps, Markdown preview, notes, global note, Review, Submit, and the
result summary.

## License

MIT © 2026 zinc0x1E
