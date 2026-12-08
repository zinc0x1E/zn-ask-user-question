// Shapes, validation, and formatting shared by the extension, the TUI
// questionnaire, and the tests. The web card (web/ask-user-question.ts) is one
// self-contained module, so it keeps its own copy of the shapes.

export interface QuestionOption {
  /** The choice itself, 1 to 5 words. */
  label: string;
  /** What choosing it means, or what it costs. */
  description: string;
  /** Optional markdown preview shown beside or below the options. */
  preview?: string;
}

export interface Question {
  /** The full question, ending with a question mark. */
  question: string;
  /** A very short label for the question's tab. */
  header: string;
  /** 2 to 4 distinct choices. */
  options: QuestionOption[];
  /** Let the person choose several options. */
  multiSelect?: boolean;
}

/** One question's answer as the UI sends it. */
export interface Answer {
  /** Option labels, in the question's order. */
  selected: string[];
  /** The person's own words, when they typed instead of (or as well as) picking. */
  other?: string;
  /** A note attached to the answer; it never makes a blank answer count as answered. */
  notes?: string;
  /** The chosen option's preview, echoed for the model. */
  preview?: string;
}

/** What the UI returns: the answers plus one note for the whole questionnaire. */
export interface AnswerPayload {
  answers: Answer[];
  globalNote?: string;
  /** True when the person cancelled; a global note may still be present. */
  cancelled?: boolean;
}

export type AnswerKind = "option" | "custom" | "multi" | "blank";

/** One answer with the context the model and renderers need. */
export interface AnswerDetails {
  questionIndex: number;
  question: string;
  kind: AnswerKind;
  /** The option label, the custom text, or null for a blank answer. */
  answer: string | null;
  selected: string[];
  other?: string;
  notes?: string;
  preview?: string;
}

/** What the tool result carries for the CLI renderer and the Pi Web card. */
export interface AskUserQuestionDetails {
  questions: Question[];
  answers: AnswerDetails[] | null;
  cancelled: boolean;
  globalNote?: string;
  unanswered?: number[];
  error?: string;
}

export interface QuestionnaireProblem {
  code: string;
  message: string;
}

export const MAX_OTHER_CHARS = 2000;
export const MAX_NOTE_CHARS = 4000;
export const MAX_GLOBAL_NOTE_CHARS = 4000;
export const MAX_QUESTIONS = 4;
export const MAX_OPTIONS = 4;
export const MIN_OPTIONS = 2;
export const MAX_HEADER_CHARS = 16;
export const MAX_LABEL_CHARS = 60;

/** Labels the UI adds itself; an authored option may never shadow them. */
export const RESERVED_LABELS = ["other", "type something.", "next"];

/**
 * Why these questions cannot be asked, written for the model to fix; undefined
 * when they can. The TypeBox schema catches most shape errors before this runs;
 * this also guards the TUI and RPC paths, and checks the semantic rules the
 * schema cannot.
 */
export function questionsProblem(questions: readonly Question[]): QuestionnaireProblem | undefined {
  if (!Array.isArray(questions) || questions.length === 0) {
    return { code: "no_questions", message: "Ask at least one question." };
  }
  if (questions.length > MAX_QUESTIONS) {
    return { code: "too_many_questions", message: `Ask at most ${MAX_QUESTIONS} questions in one call.` };
  }

  const seenQuestions = new Set<string>();
  for (const [index, question] of questions.entries()) {
    const name = `Question ${index + 1}`;
    if (!question || typeof question !== "object") {
      return { code: "invalid_question", message: `${name} is not an object.` };
    }
    if (typeof question.question !== "string" || question.question.trim() === "") {
      return { code: "invalid_question", message: `${name} has no question text.` };
    }
    if (seenQuestions.has(question.question.trim())) {
      return { code: "duplicate_question", message: `Two questions have the same text: "${question.question.trim()}".` };
    }
    seenQuestions.add(question.question.trim());
    if (typeof question.header !== "string" || question.header.trim() === "") {
      return { code: "invalid_header", message: `${name} has no header.` };
    }
    if (question.header.trim().length > MAX_HEADER_CHARS) {
      return {
        code: "invalid_header",
        message: `${name}'s header is longer than ${MAX_HEADER_CHARS} characters.`,
      };
    }
    if (!Array.isArray(question.options) || question.options.length < MIN_OPTIONS) {
      return { code: "empty_options", message: `${name} needs at least ${MIN_OPTIONS} options.` };
    }
    if (question.options.length > MAX_OPTIONS) {
      return { code: "empty_options", message: `${name} has more than ${MAX_OPTIONS} options.` };
    }

    const labels = new Set<string>();
    for (const [optionIndex, option] of question.options.entries()) {
      const optionName = `${name}, option ${optionIndex + 1}`;
      if (!option || typeof option !== "object") {
        return { code: "invalid_option", message: `${optionName} is not an object.` };
      }
      if (typeof option.label !== "string" || option.label.trim() === "") {
        return { code: "empty_option_label", message: `${optionName} has no label.` };
      }
      const label = option.label.trim();
      if (label.length > MAX_LABEL_CHARS) {
        return {
          code: "invalid_label",
          message: `${optionName}'s label is longer than ${MAX_LABEL_CHARS} characters.`,
        };
      }
      if (RESERVED_LABELS.includes(label.toLowerCase())) {
        return {
          code: "reserved_label",
          message: `${optionName} uses the reserved label "${label}". The UI adds its own "Type something." and "Next" rows; rename the option.`,
        };
      }
      if (labels.has(label)) {
        return { code: "duplicate_option_label", message: `${name} repeats the option label "${label}".` };
      }
      labels.add(label);
      if (typeof option.description !== "string" || option.description.trim() === "") {
        return { code: "invalid_description", message: `${optionName} has no description.` };
      }
      if (option.preview !== undefined && typeof option.preview !== "string") {
        return { code: "invalid_preview", message: `${optionName}'s preview is not text.` };
      }
    }
  }

  return undefined;
}

/** The UI's payload: an array (older callers) or `{ answers, globalNote }`. */
export function normalizeAnswerPayload(
  questions: readonly Question[],
  value: unknown,
): AnswerPayload | undefined {
  let rawAnswers: unknown = value;
  let globalNote: string | undefined;
  let cancelled = false;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as { answers?: unknown; globalNote?: unknown; cancelled?: unknown };
    if (!Array.isArray(record.answers)) return undefined;
    if (record.globalNote !== undefined && typeof record.globalNote !== "string") return undefined;
    if (record.cancelled !== undefined && typeof record.cancelled !== "boolean") return undefined;
    rawAnswers = record.answers;
    cancelled = record.cancelled === true;
    const text = typeof record.globalNote === "string" ? record.globalNote.trim().slice(0, MAX_GLOBAL_NOTE_CHARS) : "";
    if (text) globalNote = text;
  }
  if (cancelled) {
    const result: AnswerPayload = { answers: [], cancelled: true };
    if (globalNote) result.globalNote = globalNote;
    return result;
  }
  const answers = normalizeAnswers(questions, rawAnswers);
  if (!answers) return undefined;
  const result: AnswerPayload = { answers };
  if (globalNote) result.globalNote = globalNote;
  return result;
}

/**
 * An answer from the TUI, an RPC dialog, or the Pi Web card, checked against its
 * questions. A blank answer is allowed: the person may submit a review with some
 * questions unanswered, and the result names them. Anything malformed, an option
 * label the question does not have, or two choices in a single-select question
 * makes the whole value invalid.
 */
export function normalizeAnswers(questions: readonly Question[], value: unknown): Answer[] | undefined {
  if (!Array.isArray(value) || value.length !== questions.length) return undefined;

  const answers: Answer[] = [];
  for (const [index, question] of questions.entries()) {
    const raw: unknown = value[index];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;

    const { selected, other, notes } = raw as { selected?: unknown; other?: unknown; notes?: unknown };
    if (selected !== undefined && !Array.isArray(selected)) return undefined;
    if (other !== undefined && typeof other !== "string") return undefined;
    if (notes !== undefined && typeof notes !== "string") return undefined;

    const picked = selected ?? [];
    if (!picked.every((label) => typeof label === "string")) return undefined;
    const labels = question.options.map((option) => option.label.trim());
    if (!picked.every((label) => labels.includes(label))) return undefined;
    if (new Set(picked).size !== picked.length) return undefined;

    // Return the labels in the question's order, whatever order the UI sent.
    const ordered = labels.filter((label) => picked.includes(label));
    const text = typeof other === "string" ? other.trim().slice(0, MAX_OTHER_CHARS) : "";
    const note = typeof notes === "string" ? notes.trim().slice(0, MAX_NOTE_CHARS) : "";
    if (!question.multiSelect && ordered.length + (text ? 1 : 0) > 1) return undefined;
    const preview = !question.multiSelect
      ? question.options.find((option) => option.label.trim() === ordered[0])?.preview
      : undefined;

    const answer: Answer = { selected: ordered };
    if (text) answer.other = text;
    if (note) answer.notes = note;
    if (preview) answer.preview = preview;
    answers.push(answer);
  }

  return answers;
}

/** Named answers for the tool's details, with kind and preview context. */
export function toAnswerDetails(
  questions: readonly Question[],
  answers: readonly Answer[],
): AnswerDetails[] {
  return questions.map((question, index) => {
    const answer = answers[index] ?? { selected: [] };
    const notes = answer.notes || undefined;
    if (!isAnswered(answer)) {
      return {
        questionIndex: index,
        question: question.question,
        kind: "blank",
        answer: null,
        selected: [],
        ...(notes ? { notes } : {}),
      };
    }
    if (question.multiSelect) {
      const details: AnswerDetails = {
        questionIndex: index,
        question: question.question,
        kind: "multi",
        answer: answer.other ?? null,
        selected: [...answer.selected],
        ...(answer.other ? { other: answer.other } : {}),
        ...(notes ? { notes } : {}),
      };
      if (answer.preview) details.preview = answer.preview;
      return details;
    }
    const own = Boolean(answer.other);
    const details: AnswerDetails = {
      questionIndex: index,
      question: question.question,
      kind: own ? "custom" : "option",
      answer: own ? answer.other ?? null : answer.selected[0] ?? null,
      selected: [...answer.selected],
      ...(answer.other ? { other: answer.other } : {}),
      ...(notes ? { notes } : {}),
    };
    if (answer.preview) details.preview = answer.preview;
    return details;
  });
}

export function isAnswered(answer: Answer | undefined): boolean {
  return Boolean(answer && (answer.selected.length > 0 || answer.other));
}

export function answeredCount(answers: readonly Answer[] | undefined): number {
  return answers ? answers.filter(isAnswered).length : 0;
}

export function unansweredIndexes(answers: readonly Answer[]): number[] {
  return answers.flatMap((answer, index) => (isAnswered(answer) ? [] : [index]));
}

export const DECLINED = "The user declined to answer the questions.";

/** The tool result the model reads. Blank questions and notes are named. */
export function formatAnswers(
  questions: readonly Question[],
  answers: readonly Answer[],
  globalNote?: string,
): string {
  if (!answers.some(isAnswered) && !globalNote) return DECLINED;
  const lines = questions.map((question, index) => {
    const answer = answers[index] ?? { selected: [] };
    const parts = [...answer.selected];
    if (answer.other) parts.push(`(own words) ${JSON.stringify(answer.other)}`);
    const line = `- ${question.question} → ${parts.length ? parts.join("; ") : "(not answered)"}`;
    const extra: string[] = [];
    if (answer.notes) extra.push(`  user notes: ${JSON.stringify(answer.notes)}`);
    if (answer.preview) extra.push(`  selected preview: ${answer.preview}`);
    return extra.length ? `${line}\n${extra.join("\n")}` : line;
  });
  const missing = unansweredIndexes(answers).map((index) => JSON.stringify(questions[index].question));
  if (missing.length) lines.push(`Unanswered: ${missing.join(", ")}.`);
  if (globalNote) lines.push(`global note: ${JSON.stringify(globalNote)}`);
  return `The user answered:\n${lines.join("\n")}`;
}

/** One answer sent through the `ask-user:answer` event. */
export interface ExternalAnswer {
  questionIndex: number;
  optionIndexes?: number[];
  text?: string;
  notes?: string;
}

export interface ExternalAnswerPayload {
  toolCallId: string;
  requestId?: string;
  cancel?: boolean;
  answers?: ExternalAnswer[];
  globalNote?: string;
}

export type ExternalAnswerResult =
  | { ok: true; answers: Answer[]; globalNote?: string; cancelled?: boolean }
  | { ok: false; code: "invalid_payload" | "invalid_answer"; reason: string };

/**
 * An answer sent by another program (`ask-user:answer`), checked as the dialog's
 * own answer is. Every question must be answered exactly once; indexes are
 * 0-based and distinct; custom text is not blank.
 */
export function normalizeExternalAnswers(
  questions: readonly Question[],
  payload: ExternalAnswerPayload,
): ExternalAnswerResult {
  if (!payload || typeof payload !== "object" || typeof payload.toolCallId !== "string") {
    return { ok: false, code: "invalid_payload", reason: "toolCallId is required" };
  }
  if (payload.requestId !== undefined && typeof payload.requestId !== "string") {
    return { ok: false, code: "invalid_payload", reason: "requestId must be a string" };
  }
  if (payload.globalNote !== undefined && typeof payload.globalNote !== "string") {
    return { ok: false, code: "invalid_payload", reason: "globalNote must be a string" };
  }
  const globalNote = typeof payload.globalNote === "string"
    ? payload.globalNote.trim().slice(0, MAX_GLOBAL_NOTE_CHARS)
    : "";

  if (payload.cancel === true) {
    return globalNote ? { ok: true, answers: [], globalNote, cancelled: true } : { ok: true, answers: [], cancelled: true };
  }
  if (payload.cancel !== undefined && payload.cancel !== false) {
    return { ok: false, code: "invalid_payload", reason: "cancel must be a boolean" };
  }
  if (!Array.isArray(payload.answers) || payload.answers.length !== questions.length) {
    return {
      ok: false,
      code: "invalid_answer",
      reason: `every question must be answered exactly once (${questions.length} expected)`,
    };
  }

  const byIndex = new Map<number, ExternalAnswer>();
  for (const raw of payload.answers) {
    if (!raw || typeof raw !== "object") {
      return { ok: false, code: "invalid_payload", reason: "each answer must be an object" };
    }
    if (!Number.isInteger(raw.questionIndex) || raw.questionIndex < 0 || raw.questionIndex >= questions.length) {
      return { ok: false, code: "invalid_answer", reason: "questionIndex is out of range" };
    }
    if (byIndex.has(raw.questionIndex)) {
      return { ok: false, code: "invalid_answer", reason: "a question was answered twice" };
    }
    byIndex.set(raw.questionIndex, raw);
  }

  const answers: Answer[] = [];
  for (const [index, question] of questions.entries()) {
    const raw = byIndex.get(index);
    if (!raw) return { ok: false, code: "invalid_answer", reason: `question ${index + 1} was not answered` };
    if (raw.optionIndexes !== undefined && !Array.isArray(raw.optionIndexes)) {
      return { ok: false, code: "invalid_payload", reason: "optionIndexes must be an array" };
    }
    if (raw.text !== undefined && typeof raw.text !== "string") {
      return { ok: false, code: "invalid_payload", reason: "text must be a string" };
    }
    if (raw.notes !== undefined && typeof raw.notes !== "string") {
      return { ok: false, code: "invalid_payload", reason: "notes must be a string" };
    }
    const indexes = raw.optionIndexes ?? [];
    if (!indexes.every((value) => Number.isInteger(value) && value >= 0 && value < question.options.length)) {
      return { ok: false, code: "invalid_answer", reason: `question ${index + 1} has an out-of-range option index` };
    }
    if (new Set(indexes).size !== indexes.length) {
      return { ok: false, code: "invalid_answer", reason: `question ${index + 1} repeats an option index` };
    }
    const text = typeof raw.text === "string" ? raw.text.trim().slice(0, MAX_OTHER_CHARS) : "";
    const note = typeof raw.notes === "string" ? raw.notes.trim().slice(0, MAX_NOTE_CHARS) : "";
    if (indexes.length === 0 && !text) {
      return { ok: false, code: "invalid_answer", reason: `question ${index + 1} has neither an option nor text` };
    }
    if (!question.multiSelect && indexes.length + (text ? 1 : 0) > 1) {
      return { ok: false, code: "invalid_answer", reason: `question ${index + 1} takes one option or one text` };
    }
    const selected = question.options
      .filter((_, optionIndex) => indexes.includes(optionIndex))
      .map((option) => option.label);
    const answer: Answer = { selected };
    if (text) answer.other = text;
    if (note) answer.notes = note;
    const preview = question.options.find((option) => option.label === selected[0])?.preview;
    if (preview && !question.multiSelect) answer.preview = preview;
    answers.push(answer);
  }

  return globalNote ? { ok: true, answers, globalNote } : { ok: true, answers };
}
