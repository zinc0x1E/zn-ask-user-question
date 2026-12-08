// The questionnaire the pi CLI draws, and the fallback Pi Web shows if its web
// card cannot load. One question per tab, an always-present custom-answer row, a
// note per question, and a review tab when several questions arrive together.

import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  Key,
  Markdown,
  type MarkdownTheme,
  matchesKey,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import {
  type Answer,
  type AnswerPayload,
  isAnswered,
  normalizeAnswers,
  type Question,
} from "./answers.ts";
import { matchesConfiguredKey } from "./config.ts";
import { MultilineInput } from "./multiline-input.ts";

const OTHER = "Type something.";
const NEXT = "Next";
const SUBMIT = "Submit answers";
const CANCEL = "Cancel";
const PREVIEW_LINES = 16;

interface RenderCache {
  width: number;
  lines: string[];
}

export interface QuestionnaireOptions {
  collapseKey?: string;
  notesKey?: string;
  openEditor?: (prefill: string) => Promise<string | undefined>;
}

export class Questionnaire implements Component {
  private readonly questions: readonly Question[];
  private readonly theme: Theme;
  private readonly requestRender: () => void;
  private readonly done: (result: AnswerPayload | undefined) => void;
  private readonly collapseKey: string;
  private readonly notesKey: string;
  private readonly openEditor: ((prefill: string) => Promise<string | undefined>) | undefined;
  private tab = 0;
  private readonly cursor: number[];
  private readonly picked: Set<string>[];
  private readonly other: string[];
  private readonly notes: string[];
  private globalNote = "";
  private editing = false;
  private noteEditing: "question" | "global" | null = null;
  private collapsed = false;
  private reviewCursor = 0;
  private notice: string | undefined;
  private cached: RenderCache | undefined;
  private readonly otherInput: MultilineInput;
  private readonly noteInput: MultilineInput;

  constructor(
    questions: readonly Question[],
    theme: Theme,
    requestRender: () => void,
    done: (result: AnswerPayload | undefined) => void,
    options: QuestionnaireOptions = {},
  ) {
    this.questions = questions;
    this.theme = theme;
    this.requestRender = requestRender;
    this.done = done;
    this.collapseKey = options.collapseKey ?? "ctrl+]";
    this.notesKey = options.notesKey ?? "n";
    this.openEditor = options.openEditor;
    this.cursor = questions.map(() => 0);
    this.picked = questions.map(() => new Set<string>());
    this.other = questions.map(() => "");
    this.notes = questions.map(() => "");
    this.otherInput = new MultilineInput(theme);
    this.otherInput.focused = false;
    this.otherInput.onSubmit = (value) => this.finishEditing(value);
    this.otherInput.onEscape = () => this.stopEditing();
    this.otherInput.onCtrlG = (value) => void this.editExternally(this.otherInput, value);
    this.noteInput = new MultilineInput(theme);
    this.noteInput.focused = false;
    this.noteInput.onSubmit = () => this.saveNote();
    this.noteInput.onEscape = () => this.saveNote();
    this.noteInput.onCtrlG = (value) => void this.editExternally(this.noteInput, value);
  }

  /** Several questions get tabs and a review tab. */
  private get multi(): boolean {
    return this.questions.length > 1;
  }

  private get onReview(): boolean {
    return this.multi && this.tab === this.questions.length;
  }

  private get tabCount(): number {
    return this.questions.length + (this.multi ? 1 : 0);
  }

  private answers(): Answer[] {
    return this.questions.map((_, index) => {
      const text = this.other[index].trim();
      const note = this.notes[index].trim();
      const answer: Answer = text
        ? { selected: [...this.picked[index]], other: text }
        : { selected: [...this.picked[index]] };
      if (note) answer.notes = note;
      const preview = !this.questions[index].multiSelect
        ? this.questions[index].options.find((option) => option.label === [...this.picked[index]][0])?.preview
        : undefined;
      if (preview) answer.preview = preview;
      return answer;
    });
  }

  private answered(index: number): boolean {
    return isAnswered(this.answers()[index]);
  }

  private hasAny(): boolean {
    return this.answers().some(isAnswered) || this.globalNote.trim() !== "";
  }

  private refresh(): void {
    this.cached = undefined;
    this.requestRender();
  }

  private cancelResult(): void {
    const note = this.globalNote.trim();
    this.done(note ? { answers: [], cancelled: true, globalNote: note } : undefined);
  }

  private submit(): void {
    const answers = this.answers();
    const normalized = normalizeAnswers(this.questions, answers);
    if (!normalized || (!normalized.some(isAnswered) && !this.globalNote.trim())) {
      this.notice = "Answer at least one question, or press Esc to cancel.";
      this.refresh();
      return;
    }
    const note = this.globalNote.trim();
    this.done(note ? { answers: normalized, globalNote: note } : { answers: normalized });
  }

  /** After a single-select pick: the next unanswered question, the review, or done. */
  private advance(): void {
    if (!this.multi) {
      this.submit();
      return;
    }
    const next = this.questions.findIndex((_, index) => index > this.tab && !this.answered(index));
    this.tab = next >= 0 ? next : this.questions.length;
    this.editing = false;
    this.otherInput.focused = false;
    this.cursor[Math.min(this.tab, this.questions.length - 1)] = 0;
    this.refresh();
  }

  private advanceFromRow(): void {
    if (this.questions[this.tab].multiSelect) {
      const next = this.questions.findIndex((_, index) => index > this.tab && !this.answered(index));
      if (next >= 0) {
        this.tab = next;
      } else if (this.multi) {
        this.tab = this.questions.length;
      } else {
        this.submit();
        return;
      }
      this.editing = false;
      this.otherInput.focused = false;
      this.cursor[Math.min(this.tab, this.questions.length - 1)] = 0;
      this.refresh();
      return;
    }
    this.advance();
  }

  private activate(index: number): void {
    const question = this.questions[this.tab];
    const otherIndex = question.options.length;
    this.notice = undefined;

    if (index === otherIndex + 1) {
      this.advanceFromRow();
      return;
    }

    if (index === otherIndex) {
      this.editing = true;
      this.otherInput.focused = true;
      this.otherInput.setValue(this.other[this.tab]);
      this.refresh();
      return;
    }

    const label = question.options[index].label;
    const picked = this.picked[this.tab];
    if (question.multiSelect) {
      if (picked.has(label)) picked.delete(label);
      else picked.add(label);
      this.refresh();
      return;
    }

    picked.clear();
    picked.add(label);
    this.other[this.tab] = "";
    this.refresh();
    this.advance();
  }

  private finishEditing(value: string): void {
    const question = this.questions[this.tab];
    this.other[this.tab] = value.trim();
    this.editing = false;
    this.otherInput.focused = false;
    if (!question.multiSelect && this.other[this.tab]) {
      this.picked[this.tab].clear();
      this.refresh();
      this.advance();
      return;
    }
    this.refresh();
  }

  private stopEditing(): void {
    // Keep a draft that was typed but not confirmed, as the web card does.
    this.other[this.tab] = this.otherInput.getValue().trim();
    this.editing = false;
    this.otherInput.focused = false;
    this.refresh();
  }

  private startNote(kind: "question" | "global"): void {
    this.noteEditing = kind;
    this.noteInput.focused = true;
    this.noteInput.setValue(kind === "global" ? this.globalNote : this.notes[this.tab]);
    this.refresh();
  }

  private saveNote(): void {
    if (this.noteEditing === "global") this.globalNote = this.noteInput.getValue().trim();
    else if (this.noteEditing === "question") this.notes[this.tab] = this.noteInput.getValue().trim();
    this.noteEditing = null;
    this.noteInput.focused = false;
    this.refresh();
  }

  private async editExternally(input: MultilineInput, prefill: string): Promise<void> {
    if (!this.openEditor) return;
    try {
      const value = await this.openEditor(prefill);
      if (value === undefined) return;
      input.setValue(value);
      this.refresh();
    } catch {
      // The editor is an optional convenience; the inline draft stays.
    }
  }

  private moveTab(step: number): void {
    this.tab = (this.tab + step + this.tabCount) % this.tabCount;
    this.editing = false;
    this.otherInput.focused = false;
    this.noteEditing = null;
    this.noteInput.focused = false;
    this.reviewCursor = 0;
    this.refresh();
  }

  handleInput(data: string): void {
    if (this.collapsed) {
      if (matchesKey(data, Key.escape)) {
        this.cancelResult();
        return;
      }
      if (matchesConfiguredKey(matchesKey, data, this.collapseKey)) {
        this.collapsed = false;
        this.refresh();
      }
      return;
    }

    if (this.noteEditing) {
      this.noteInput.handleInput(data);
      this.refresh();
      return;
    }

    if (this.editing) {
      this.otherInput.handleInput(data);
      this.refresh();
      return;
    }

    if (matchesKey(data, Key.escape)) {
      this.cancelResult();
      return;
    }
    if (matchesConfiguredKey(matchesKey, data, this.collapseKey)) {
      this.collapsed = true;
      this.refresh();
      return;
    }
    if (matchesConfiguredKey(matchesKey, data, this.notesKey)) {
      this.startNote(this.onReview ? "global" : "question");
      return;
    }
    if (this.multi && (matchesKey(data, Key.tab) || matchesKey(data, Key.right))) {
      this.moveTab(1);
      return;
    }
    if (this.multi && (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left))) {
      this.moveTab(-1);
      return;
    }

    if (this.onReview) {
      if (matchesKey(data, Key.up) || matchesKey(data, Key.down)) {
        this.reviewCursor = (this.reviewCursor + 1) % 2;
      } else if (matchesKey(data, Key.enter) || matchesKey(data, Key.space)) {
        if (this.reviewCursor === 0) this.submit();
        else this.cancelResult();
      } else if (data === "1") {
        this.submit();
      } else if (data === "2") {
        this.cancelResult();
      } else {
        return;
      }
      this.refresh();
      return;
    }

    const question = this.questions[this.tab];
    const otherIndex = question.options.length;
    const rows = otherIndex + 1 + (question.multiSelect ? 1 : 0);
    const digit = Number(data);

    if (matchesKey(data, Key.up)) {
      this.cursor[this.tab] = (this.cursor[this.tab] + rows - 1) % rows;
    } else if (matchesKey(data, Key.down)) {
      this.cursor[this.tab] = (this.cursor[this.tab] + 1) % rows;
    } else if (Number.isInteger(digit) && digit >= 1 && digit <= otherIndex + 1) {
      this.cursor[this.tab] = digit - 1;
      this.activate(digit - 1);
    } else if (matchesKey(data, Key.space)) {
      if (this.cursor[this.tab] <= otherIndex) this.activate(this.cursor[this.tab]);
    } else if (matchesKey(data, Key.enter)) {
      if (question.multiSelect && this.cursor[this.tab] === otherIndex + 1) {
        this.advanceFromRow();
      } else {
        this.activate(this.cursor[this.tab]);
      }
    } else {
      return;
    }
    this.refresh();
  }

  invalidate(): void {
    this.cached = undefined;
  }

  render(width: number): string[] {
    if (this.cached?.width === width) return this.cached.lines;
    const { theme } = this;
    const w = Math.max(24, width);
    if (this.collapsed) {
      const hint = this.collapseKey === "off" ? "" : ` · ${this.collapseKey} to show`;
      const lines = [theme.fg("dim", ` Questionnaire hidden${hint} · Esc cancel`)];
      this.cached = { width, lines };
      return lines;
    }

    const lines: string[] = [];
    const wrap = (text: string, indent = "") => {
      for (const line of wrapTextWithAnsi(text, Math.max(1, w - visibleWidth(indent)))) {
        lines.push(indent + line);
      }
    };

    lines.push(theme.fg("accent", "─".repeat(w)));
    if (this.multi) {
      const tabs = this.questions.map((question, index) => {
        const text = ` ${this.answered(index) ? "■" : "□"} ${question.header} `;
        return index === this.tab
          ? theme.bg("selectedBg", theme.fg("text", text))
          : theme.fg(this.answered(index) ? "success" : "muted", text);
      });
      const review = this.onReview
        ? theme.bg("selectedBg", theme.fg("text", " Review "))
        : theme.fg("muted", " Review ");
      tabs.push(review);
      wrap(tabs.join(" "), " ");
      lines.push("");
    }

    if (this.onReview) {
      this.renderReview(w, lines, wrap);
    } else {
      this.renderQuestion(w, lines, wrap);
    }

    if (this.notice) {
      lines.push("");
      wrap(theme.fg("warning", this.notice), " ");
    }

    lines.push("");
    wrap(theme.fg("dim", this.help()), " ");
    lines.push(theme.fg("accent", "─".repeat(w)));

    this.cached = { width, lines };
    return lines;
  }

  private help(): string {
    if (this.noteEditing === "global") return "Enter save · Esc close · Shift+Enter newline · Ctrl+G editor";
    if (this.noteEditing === "question") return "Enter save · Esc close · Shift+Enter newline · Ctrl+G editor";
    if (this.editing) return "Enter save · Esc back · Shift+Enter newline · Ctrl+U clear · Ctrl+G editor";
    const notes = ` · ${this.notesKey} note`;
    const collapse = this.collapseKey === "off" ? "" : ` · ${this.collapseKey} hide`;
    if (this.onReview) return `↑↓ choose · Enter confirm${notes} · ←→ tabs · Esc cancel${collapse}`;
    const question = this.questions[this.tab];
    const move = question.multiSelect ? "Space toggle · Enter next" : "Enter pick";
    return `↑↓ move · ${move}${this.multi ? " · ←→ tabs" : ""}${notes} · Esc cancel${collapse}`;
  }

  private renderQuestion(w: number, lines: string[], wrap: (text: string, indent?: string) => void): void {
    const { theme } = this;
    const question = this.questions[this.tab];
    const picked = this.picked[this.tab];
    const cursor = this.cursor[this.tab];

    wrap(theme.bold(question.question), " ");
    this.renderNote(w, lines, wrap, this.notes[this.tab], "question");
    lines.push("");

    const rows = [...question.options, { label: OTHER, description: "", preview: undefined }];
    rows.forEach((option, index) => {
      const isOther = index === question.options.length;
      const on = isOther ? this.other[this.tab].trim() !== "" : picked.has(option.label);
      const mark = question.multiSelect ? (on ? "[x]" : "[ ]") : on ? "(•)" : "( )";
      const pointer = index === cursor ? theme.fg("accent", "› ") : "  ";
      const text = isOther && this.other[this.tab] ? `${OTHER} ${this.other[this.tab]}` : option.label;
      wrap(`${pointer}${theme.fg(on ? "accent" : "text", `${mark} ${index + 1}. ${text}`)}`, " ");
      if (option.description) wrap(theme.fg("muted", option.description), "        ");
      if (isOther && this.editing) {
        for (const line of this.otherInput.render(Math.max(10, w - 8))) lines.push(`        ${line}`);
      }
    });

    if (question.multiSelect) {
      const on = cursor === question.options.length + 1;
      const pointer = on ? theme.fg("accent", "› ") : "  ";
      wrap(`${pointer}${theme.fg(on ? "accent" : "muted", `▸ ${NEXT}`)}`, " ");
    }

    const preview = question.options[cursor]?.preview;
    if (preview) {
      lines.push("");
      wrap(theme.fg("dim", `Preview · ${question.options[cursor].label}`), " ");
      const rendered = new Markdown(preview, 0, 0, this.markdownTheme()).render(Math.max(8, w - 4));
      for (const line of rendered.slice(0, PREVIEW_LINES)) {
        lines.push(` ${theme.fg("dim", "│")} ${truncateToWidth(line, Math.max(1, w - 3))}`);
      }
    }
  }

  private renderNote(
    w: number,
    lines: string[],
    wrap: (text: string, indent?: string) => void,
    note: string,
    kind: "question" | "global",
  ): void {
    const { theme } = this;
    if (this.noteEditing === kind) {
      lines.push("");
      wrap(theme.fg("accent", kind === "global" ? "Note for the whole questionnaire" : "Note for this answer"), " ");
      for (const line of this.noteInput.render(Math.max(10, w - 4))) lines.push(`  ${line}`);
      return;
    }
    if (note) {
      lines.push("");
      wrap(theme.fg("muted", `Note: ${note.split("\n")[0]}${note.includes("\n") ? " …" : ""}`), " ");
    } else {
      wrap(theme.fg("dim", `+ Add a note (${this.notesKey})`), " ");
    }
  }

  private renderReview(w: number, lines: string[], wrap: (text: string, indent?: string) => void): void {
    const { theme } = this;
    this.questions.forEach((question, index) => {
      const parts = [...this.picked[index]];
      if (this.other[index]) parts.push(`"${this.other[index]}"`);
      const answer = parts.length ? theme.fg("text", parts.join(", ")) : theme.fg("warning", "unanswered");
      wrap(`${theme.fg("muted", `${question.header}: `)}${answer}`, " ");
      if (this.notes[index]) wrap(theme.fg("dim", `  Note: ${this.notes[index].split("\n")[0]}`), " ");
    });

    const missing = this.questions.filter((_, index) => !this.answered(index)).length;
    if (missing > 0) {
      lines.push("");
      wrap(theme.fg("warning", `${missing} question${missing === 1 ? "" : "s"} left unanswered.`), " ");
    }

    lines.push("");
    this.renderNote(w, lines, wrap, this.globalNote, "global");

    lines.push("");
    const choices = [SUBMIT, CANCEL];
    choices.forEach((label, index) => {
      const on = index === this.reviewCursor;
      wrap(`${on ? theme.fg("accent", "› ") : "  "}${theme.fg(on ? "accent" : "text", label)}`, " ");
    });
  }

  private markdownTheme(): MarkdownTheme {
    const { theme } = this;
    return {
      heading: (text) => theme.bold(theme.fg("accent", text)),
      link: (text) => theme.fg("accent", text),
      linkUrl: (text) => theme.fg("dim", text),
      code: (text) => theme.fg("success", text),
      codeBlock: (text) => theme.fg("text", text),
      codeBlockBorder: (text) => theme.fg("dim", text),
      quote: (text) => theme.fg("muted", text),
      quoteBorder: (text) => theme.fg("dim", text),
      hr: (text) => theme.fg("dim", text),
      listBullet: (text) => theme.fg("accent", text),
      bold: (text) => theme.bold(text),
      italic: (text) => theme.italic(text),
      strikethrough: (text) => theme.strikethrough(text),
      underline: (text) => theme.underline(text),
    };
  }
}
