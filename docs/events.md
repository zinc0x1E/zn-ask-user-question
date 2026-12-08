# Events

Everything here imports from `zn-ask-user-question/events`. Channel names are
immutable. Payloads are JSON-safe; an optional field may be added later, but a
breaking change takes a new channel name.

## Outbound

### `zn:ask-user:prompt`

Emitted after validation passes and before the dialog opens. Preview content is
not included, only `hasPreview`, so a listener that forwards the payload stays
cheap.

```ts
interface AskUserPromptEventPayload {
  toolCallId: string;
  questions: Array<{
    question: string;
    header: string;
    multiSelect: boolean;
    options: Array<{ label: string; description: string; hasPreview: boolean }>;
  }>;
}
```

### `zn:ask-user:blocked`

Brackets the wait for input: `{ active: true, toolCallId, label }` before the
dialog, `{ active: false, toolCallId, label }` in a `finally` when it closes for
any reason. Several questionnaires can be open at once; match `active: false`
to its prompt by `toolCallId`.

`herdr:blocked` carries `{ active, label }` for Herdr's Pi integration.

## Inbound

### `zn:ask-user:answer`

Answers or cancels one open questionnaire without synthesizing keystrokes.

```ts
interface AskUserAnswerEventPayload {
  toolCallId: string;
  requestId?: string;
  cancel?: boolean;
  answers?: Array<{
    questionIndex: number;
    optionIndexes?: number[];
    text?: string;
    notes?: string;
  }>;
  globalNote?: string;
}
```

- Name the questionnaire by the `toolCallId` from its prompt event.
- From the moment the prompt event is emitted, answering straight from the
  prompt listener works and no dialog is shown.
- The first answer wins. A later one is refused.
- All or nothing: every question must be answered exactly once, indexes are
  0-based, in range and distinct, and custom text is not blank. Otherwise
  nothing is applied and the dialog stays open.
- `cancel: true` declines, as Esc does. A `globalNote` survives a cancel in the
  result details.
- Notes and the global note are optional; a blank note is dropped.

### `zn:ask-user:answer-result`

One verdict per attempt.

```ts
interface AskUserAnswerResultEventPayload {
  ok: boolean;
  code?: "not_found" | "invalid_payload" | "invalid_answer";
  reason?: string;
  requestId?: string;
  toolCallId?: string;
}
```

| `code` | Meaning |
|---|---|
| `not_found` | No open questionnaire has that `toolCallId`, or it is already answered. |
| `invalid_payload` | A field is missing or has the wrong type. |
| `invalid_answer` | Well-formed, but does not fit the questions. |

## Example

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
    answers: questions.map((question, questionIndex) => ({
      questionIndex,
      optionIndexes: [0],
    })),
  });
});

pi.events.on(ASK_USER_ANSWER_RESULT_EVENT, (result) => {
  if (!result.ok) console.warn(result.code, result.reason);
});
```

The bus is per session. A questionnaire opened inside a child session (a
subagent, a workflow lane) runs on that child's bus, so an emitter on the
parent session's bus cannot see or answer it.
