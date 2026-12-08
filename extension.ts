// zn-ask-user-question: one tool, ask_user_question, with a terminal questionnaire
// for the pi CLI and a touch-first card for Pi Web (pi-web/v1 messages).
//
// The questionnaire module is imported on the first call, so a broken install does
// not break the extension's own load and a package store replaced mid-session gets
// a structured error instead of a raw import failure.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type ExtensionAPI,
  type ExtensionContext,
  getAgentDir,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  type Answer,
  type AnswerPayload,
  type AskUserQuestionDetails,
  DECLINED,
  formatAnswers,
  isAnswered,
  MAX_HEADER_CHARS,
  MAX_LABEL_CHARS,
  MAX_OPTIONS,
  MAX_QUESTIONS,
  MIN_OPTIONS,
  normalizeAnswerPayload,
  normalizeExternalAnswers,
  type Question,
  type QuestionnaireProblem,
  questionsProblem,
  toAnswerDetails,
  unansweredIndexes,
} from "./answers.ts";
import { loadConfig, type AskUserConfig } from "./config.ts";
import {
  ASK_USER_ANSWER_EVENT,
  ASK_USER_ANSWER_RESULT_EVENT,
  ASK_USER_BLOCKED_EVENT,
  ASK_USER_PROMPT_EVENT,
  type AskUserAnswerEventPayload,
  type AskUserAnswerResultEventPayload,
  type AskUserBlockedEventPayload,
  type AskUserPromptEventPayload,
  HERDR_BLOCKED_EVENT,
} from "./events.ts";

export type {
  Answer,
  AnswerDetails,
  AnswerKind,
  AnswerPayload,
  AskUserQuestionDetails,
  Question,
  QuestionOption,
  QuestionnaireProblem,
} from "./answers.ts";
export * from "./events.ts";

const TOOL_NAME = "ask_user_question";
const HINT_FILE = "zn-ask-user-question.json";
const BLOCKED_LABEL = "Waiting for your answer";

const OptionSchema = Type.Object({
  label: Type.String({ maxLength: MAX_LABEL_CHARS, description: "The choice itself, 1 to 5 words" }),
  description: Type.String({ description: "What choosing it means, or what it costs" }),
  preview: Type.Optional(
    Type.String({ description: "Markdown shown while this option is focused; keep it under 40 lines" }),
  ),
});

const QuestionSchema = Type.Object({
  question: Type.String({ description: "The full question, ending with a question mark" }),
  header: Type.String({ maxLength: MAX_HEADER_CHARS, description: "A very short label for the question's tab" }),
  options: Type.Array(OptionSchema, {
    minItems: MIN_OPTIONS,
    maxItems: MAX_OPTIONS,
    description: `2 to ${MAX_OPTIONS} distinct choices. Do not add an "Other" choice: the UI always offers one`,
  }),
  multiSelect: Type.Optional(Type.Boolean({ description: "Let the person choose several options" })),
});

const Parameters = Type.Object({
  questions: Type.Array(QuestionSchema, {
    minItems: 1,
    maxItems: MAX_QUESTIONS,
    description: `1 to ${MAX_QUESTIONS} related questions, asked together`,
  }),
});

const DESCRIPTION = [
  "Ask the user up to four multiple-choice questions and wait for the answers.",
  "Use it when a request is ambiguous or underspecified and the answer changes what you do next:",
  "unclear requirements, a choice between approaches with real trade-offs, or a preference only the user can state.",
  "Give each question 2 to 4 concrete options with a short description of what each implies,",
  "and a preview (a code snippet or a plain-text mockup) where seeing it helps the choice.",
  "The user can always answer in their own words and attach a note.",
  "Do not use it for facts you can find out yourself, or to ask permission for routine steps.",
].join(" ");

const DEFAULT_SNIPPET = "Ask the user structured questions when a request is ambiguous and the choice is theirs";

const DEFAULT_GUIDELINES = [
  "Use ask_user_question instead of guessing when a request is ambiguous and the answer changes what you do; ask related questions together in one call.",
  "Use ask_user_question only for decisions that are the user's to make, not for facts you can find out with your other tools.",
  "Put the recommended option first and say why in its description when you have a recommendation.",
];

interface PendingQuestionnaire {
  toolCallId: string;
  questions: Question[];
  finish?: (value: AnswerPayload | undefined) => void;
  earlySet: boolean;
  early?: AnswerPayload;
  finished: boolean;
}

export default function askUserQuestion(pi: ExtensionAPI) {
  const loaded = loadConfig();
  if (loaded.warning) {
    try {
      process.stderr.write(`${loaded.warning}\n`);
    } catch {
      // A warning must never keep the extension offline.
    }
  }
  const config: AskUserConfig = loaded.config;
  const guidance = config.guidance;
  const pending = new Map<string, PendingQuestionnaire>();

  pi.registerTool({
    name: TOOL_NAME,
    label: "Ask user question",
    description: guidance?.description ?? DESCRIPTION,
    promptSnippet: guidance?.promptSnippet ?? DEFAULT_SNIPPET,
    promptGuidelines: guidance?.promptGuidelines ?? DEFAULT_GUIDELINES,
    parameters: Parameters,

    async execute(toolCallId, params, _signal, _onUpdate, ctx) {
      const questions = params.questions as Question[];
      const problem = questionsProblem(questions);
      if (problem) return problemResult(questions, problem);

      if (!ctx.hasUI) return noUiResult(questions);

      const entry: PendingQuestionnaire = { toolCallId, questions, earlySet: false, finished: false };
      pending.set(toolCallId, entry);

      try {
        pi.events.emit(ASK_USER_PROMPT_EVENT, promptPayload(toolCallId, questions));
        emitBlocked(pi, toolCallId, true);
        bel();

        let value: AnswerPayload | undefined;
        if (entry.earlySet) {
          value = entry.early;
        } else if (ctx.mode === "tui") {
          value = await openQuestionnaire(pi, ctx, entry, config);
        } else if (typeof ctx.ui.select === "function" && typeof ctx.ui.input === "function") {
          value = await askWithDialogs(ctx, questions);
        } else {
          return noCustomUiResult(questions);
        }

        if (entry.earlySet) value = entry.early;
        const payload = value === undefined ? undefined : normalizeAnswerPayload(questions, value);
        const globalNote = payload?.globalNote;
        const cancelled = value === undefined || payload?.cancelled === true;
        const hasAny = !cancelled && Boolean(payload?.answers.some(isAnswered) || globalNote);
        const answers = hasAny ? payload?.answers : undefined;
        const details: AskUserQuestionDetails = {
          questions,
          answers: answers ? toAnswerDetails(questions, answers) : null,
          cancelled: !answers,
          ...(globalNote ? { globalNote } : {}),
          ...(answers ? { unanswered: unansweredIndexes(answers) } : {}),
        };
        return {
          content: [{ type: "text" as const, text: answers
            ? formatAnswers(questions, answers, globalNote)
            : DECLINED }],
          details,
        };
      } catch (error) {
        return {
          content: [{
            type: "text" as const,
            text: `The questionnaire could not load: ${(error as Error).message}. The user did not see the questions; ask them as plain chat text instead.`,
          }],
          details: {
            questions,
            answers: null,
            cancelled: true,
            error: "session_load_failed",
          } satisfies AskUserQuestionDetails,
        };
      } finally {
        entry.finished = true;
        pending.delete(toolCallId);
        emitBlocked(pi, toolCallId, false);
      }
    },
  });

  // A program can answer or cancel an open questionnaire by toolCallId.
  pi.events.on(ASK_USER_ANSWER_EVENT, (raw: unknown) => {
    const payload = (raw && typeof raw === "object" ? raw : {}) as Partial<AskUserAnswerEventPayload>;
    const entry = typeof payload.toolCallId === "string" ? pending.get(payload.toolCallId) : undefined;
    const reply = (result: Omit<AskUserAnswerResultEventPayload, "toolCallId" | "requestId">) => {
      pi.events.emit(ASK_USER_ANSWER_RESULT_EVENT, {
        ...result,
        toolCallId: payload.toolCallId,
        ...(typeof payload.requestId === "string" ? { requestId: payload.requestId } : {}),
      } satisfies AskUserAnswerResultEventPayload);
    };

    if (!entry || entry.finished) {
      reply({ ok: false, code: "not_found", reason: "no open questionnaire has that toolCallId" });
      return;
    }
    if (entry.earlySet) {
      reply({ ok: false, code: "not_found", reason: "this questionnaire was already answered" });
      return;
    }

    const normalized = normalizeExternalAnswers(entry.questions, payload as AskUserAnswerEventPayload);
    if (!normalized.ok) {
      reply({ ok: false, code: normalized.code, reason: normalized.reason });
      return;
    }

    const value: AnswerPayload = normalized.cancelled
      ? {
        answers: [],
        cancelled: true,
        ...(normalized.globalNote ? { globalNote: normalized.globalNote } : {}),
      }
      : normalized.globalNote
        ? { answers: normalized.answers, globalNote: normalized.globalNote }
        : { answers: normalized.answers };
    entry.earlySet = true;
    entry.early = value;
    entry.finish?.(value);
    reply({ ok: true });
  });

  // A run without UI never sees a tool it cannot use. Only restore a tool this
  // handler removed: a tool the user disabled stays disabled.
  let removedForNoUi = false;
  pi.on("before_agent_start", (event, ctx) => {
    const selected = event.systemPromptOptions?.selectedTools;
    if (!Array.isArray(selected)) return;
    const at = selected.indexOf(TOOL_NAME);
    if (at >= 0) removedForNoUi = false;
    if (!ctx.hasUI && at >= 0) {
      selected.splice(at, 1);
      removedForNoUi = true;
    } else if (ctx.hasUI && removedForNoUi && at < 0) {
      selected.push(TOOL_NAME);
      removedForNoUi = false;
    }
  });

  pi.registerCommand("ask-user-question-demo", {
    description: "See ask_user_question: the agent asks you a few questions before it plans",
    handler: async (_args, ctx) => {
      if (!ctx.isIdle()) {
        ctx.ui.notify("Wait for the agent to finish, then run /ask-user-question-demo again.", "warning");
        return;
      }
      pi.sendUserMessage(DEMO_PROMPT);
    },
  });

  hintOnce(pi, "ask_user_question is installed: run /ask-user-question-demo to try it.");

  // Pi Web: draw ask_user_question's calls with the touch-first card in web/.
  pi.events.emit("pi-web/v1/tool-card", {
    tool: TOOL_NAME,
    entry: "./web/ask-user-question.ts",
  });
}

async function openQuestionnaire(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  entry: PendingQuestionnaire,
  config: AskUserConfig,
): Promise<AnswerPayload | undefined> {
  const { Questionnaire } = await import("./questionnaire.ts");
  return ctx.ui.custom<AnswerPayload | undefined>(
    (tui, theme, _keybindings, done) => {
      const finish = (value: AnswerPayload | undefined) => {
        if (entry.finished) return;
        entry.finished = true;
        done(value);
      };
      entry.finish = finish;
      // An answer that arrived between the prompt event and this factory.
      if (entry.earlySet) finish(entry.early);
      // Pi Web answers this request with the card registered at the end of this file.
      pi.events.emit("pi-web/v1/claim-ui", { toolCallId: entry.toolCallId });
      return new Questionnaire(entry.questions, theme, () => tui.requestRender(), finish, {
        collapseKey: config.collapseKey,
        notesKey: config.notesKey,
        openEditor: (prefill) => ctx.ui.editor("Edit text", prefill),
      });
    },
    { blocked: { kind: "question", message: BLOCKED_LABEL } },
  );
}

/** A host without custom TUI components walks its own select/input dialogs instead. */
async function askWithDialogs(
  ctx: ExtensionContext,
  questions: readonly Question[],
): Promise<AnswerPayload | undefined> {
  if (typeof ctx.ui.select !== "function" || typeof ctx.ui.input !== "function") return undefined;
  const answers: Answer[] = [];
  for (const question of questions) {
    if (question.multiSelect) {
      const options = question.options.map((option, index) => `${index + 1}. ${option.label} — ${option.description}`);
      const value = await ctx.ui.input(
        `${question.question}\nPick numbers separated by commas (for example 1,3), then optionally ; and your own words.\n${options.join("\n")}`,
        "1,3",
      );
      if (value === undefined) return undefined;
      const [selection = "", own = ""] = value.split(";", 2);
      const picked = selection
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((index) => Number.isInteger(index) && index >= 1 && index <= question.options.length)
        .map((index) => question.options[index - 1].label);
      const text = own.trim().slice(0, 2000);
      answers.push(text ? { selected: picked, other: text } : { selected: picked });
      continue;
    }

    const labels = question.options.map((option, index) => `${index + 1}. ${option.label} — ${option.description}`);
    const choice = await ctx.ui.select(question.question, [...labels, "Type something."]);
    if (choice === undefined) return undefined;
    if (choice === "Type something.") {
      const own = await ctx.ui.input("Your answer");
      if (own === undefined || own.trim() === "") return undefined;
      answers.push({ selected: [], other: own.trim().slice(0, 2000) });
    } else {
      const index = labels.indexOf(choice);
      if (index < 0) return undefined;
      answers.push({ selected: [question.options[index].label] });
    }
  }
  return { answers };
}

function promptPayload(toolCallId: string, questions: readonly Question[]): AskUserPromptEventPayload {
  return {
    toolCallId,
    questions: questions.map((question) => ({
      question: question.question,
      header: question.header,
      multiSelect: Boolean(question.multiSelect),
      options: question.options.map((option) => ({
        label: option.label,
        description: option.description,
        hasPreview: Boolean(option.preview),
      })),
    })),
  };
}

function emitBlocked(pi: ExtensionAPI, toolCallId: string, active: boolean): void {
  pi.events.emit(ASK_USER_BLOCKED_EVENT, {
    active,
    toolCallId,
    label: BLOCKED_LABEL,
  } satisfies AskUserBlockedEventPayload);
  pi.events.emit(HERDR_BLOCKED_EVENT, { active, label: BLOCKED_LABEL });
}

/** One terminal bell, only when stdout is a TTY; a failure never blocks the dialog. */
function bel(): void {
  if (!process.stdout.isTTY) return;
  try {
    process.stdout.write("\x07");
  } catch {
    // Best effort.
  }
}

function problemResult(questions: Question[], problem: QuestionnaireProblem) {
  return {
    content: [{
      type: "text" as const,
      text: `Error: ${problem.message} The user did not see the questions; ask them as plain chat text instead.`,
    }],
    details: {
      questions,
      answers: null,
      cancelled: true,
      error: problem.code,
    } satisfies AskUserQuestionDetails,
  };
}

function noCustomUiResult(questions: Question[]) {
  return {
    content: [{
      type: "text" as const,
      text: "This host cannot draw the questionnaire. The user did not see the questions; ask them as plain chat text instead.",
    }],
    details: {
      questions,
      answers: null,
      cancelled: true,
      error: "no_custom_ui",
    } satisfies AskUserQuestionDetails,
  };
}

function noUiResult(questions: Question[]) {
  return {
    content: [{
      type: "text" as const,
      text: "The user did not see these questions: this run has no interactive UI. Ask them as plain chat text instead.",
    }],
    details: {
      questions,
      answers: null,
      cancelled: true,
      error: "no_ui",
    } satisfies AskUserQuestionDetails,
  };
}

/** A hint shown once, in the first interactive session after install. */
function hintOnce(pi: ExtensionAPI, message: string): void {
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI || ctx.mode !== "tui") return;
    try {
      const dir = getAgentDir();
      mkdirSync(dir, { recursive: true });
      // "wx" fails when the file exists: shown already, here or in a session that started meanwhile.
      writeFileSync(join(dir, HINT_FILE), `${JSON.stringify({ hintShown: new Date().toISOString() })}\n`, {
        flag: "wx",
      });
    } catch {
      return;
    }
    ctx.ui.notify(message, "info");
  });
}

const DEMO_PROMPT = [
  "Let's try the ask_user_question tool. I want a small command-line todo app.",
  "Before you plan anything, call ask_user_question once with three questions:",
  "which language to write it in (each option's preview a few lines of its code),",
  "where the todos are stored, and which extra features I want (several may apply).",
  "Then reply with a five-line plan based on my answers. Do not create or edit any files.",
].join(" ");
