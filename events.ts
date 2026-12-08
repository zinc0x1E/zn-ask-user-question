// The event contract for ask_user_question. Channel names are immutable; payload
// changes are append-only. Payloads stay JSON-safe so a remote bridge can forward
// them.
//
// Outbound: prompt (before the dialog), blocked (while waiting).
// Inbound: answer (from a program), with answer-result as its verdict.

import type { ExternalAnswerPayload } from "./answers.ts";

/** Emitted after validation, before the dialog opens. */
export const ASK_USER_PROMPT_EVENT = "zn:ask-user:prompt";
/** Emitted when waiting starts and stops; a status integration can mirror it. */
export const ASK_USER_BLOCKED_EVENT = "zn:ask-user:blocked";
/** Answer or cancel one open questionnaire from another program. */
export const ASK_USER_ANSWER_EVENT = "zn:ask-user:answer";
/** One verdict per `ASK_USER_ANSWER_EVENT` attempt. */
export const ASK_USER_ANSWER_RESULT_EVENT = "zn:ask-user:answer-result";
/** Herdr's Pi integration reads this simpler blocked signal. */
export const HERDR_BLOCKED_EVENT = "herdr:blocked";

export interface AskUserPromptOption {
  label: string;
  description: string;
  hasPreview: boolean;
}

export interface AskUserPromptQuestion {
  question: string;
  header: string;
  multiSelect: boolean;
  options: AskUserPromptOption[];
}

export interface AskUserPromptEventPayload {
  toolCallId: string;
  questions: AskUserPromptQuestion[];
}

export interface AskUserBlockedEventPayload {
  active: boolean;
  toolCallId: string;
  label?: string;
}

export interface AskUserAnswerEventPayload extends ExternalAnswerPayload {}

export interface AskUserAnswerResultEventPayload {
  ok: boolean;
  code?: "not_found" | "invalid_payload" | "invalid_answer";
  reason?: string;
  requestId?: string;
  toolCallId?: string;
}
