// ask_user_question's card for Pi Web (ADR 0008). It runs in a sandboxed frame
// with no network, as one self-contained module: no imports, so the shapes in
// ../answers.ts are copied here. Erasable TypeScript only, and nothing newer than
// old Safari (16.2) parses.
//
// Touch is a first-class path: every target is at least 44px on a coarse pointer,
// text fields use a 16px font (iOS does not zoom on focus), and nothing needs
// hover or a hardware keyboard. A tap selects; the preview stays; Next/Review
// moves on. Notes are optional and never make a blank answer count as answered.

type QuestionOption = { label: string; description?: string; preview?: string };
type Question = { question: string; header?: string; options: QuestionOption[]; multiSelect?: boolean };
type Answer = {
  selected?: string[];
  other?: string;
  notes?: string;
  preview?: string;
  kind?: "option" | "custom" | "multi" | "blank";
  answer?: string | null;
};
type Details = {
  questions?: Question[];
  answers?: Answer[] | null;
  cancelled?: boolean;
  error?: string;
  globalNote?: string;
  unanswered?: number[];
};
type ToolResult = { content?: unknown; details?: unknown };
type Tool = {
  toolCallId?: string;
  name?: string;
  args?: { questions?: Question[] } | undefined;
  status?: "running" | "done" | "error";
  result?: ToolResult;
};
type Card = {
  el: HTMLElement;
  tool: Tool;
  waiting: boolean;
  done(value: unknown): boolean;
  cancel(): boolean;
};
type CardUpdate = { update(next: Card): void; dispose(): void };

const MAX_OTHER_CHARS = 2000;
const MAX_NOTE_CHARS = 4000;
const OTHER = "Type something.";
const REVIEW = "Review";

// The app's --font-mono names web fonts the frame cannot load, and falls through to
// a proportional CJK font before any monospace one: the system's own monospace
// fonts come first.
const CSS = `
.zuq, .zuq * { box-sizing: border-box; }
.zuq { display: flex; flex-direction: column; gap: 12px; color: var(--text); font-family: var(--font-ui, inherit); font-size: 14px; line-height: 1.45; }
.zuq button { font: inherit; color: inherit; }
.zuq-muted { color: var(--text-muted); }
.zuq-error { color: var(--danger, #c0392b); }
.zuq-tabs { display: flex; gap: 6px; flex-wrap: wrap; align-items: stretch; }
.zuq-tab { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 5px 12px; border: 1px solid var(--border); border-radius: 999px; background: none; color: var(--text-muted); cursor: pointer; transition: background 140ms ease, border-color 140ms ease, color 140ms ease; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.zuq-tab:hover { color: var(--text); background: var(--bg-hover); }
.zuq-tab[aria-selected="true"] { border-color: var(--accent); color: var(--text); background: var(--bg-selected); }
.zuq-tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.zuq-tick { color: var(--success, var(--accent)); font-weight: 700; }
.zuq-stage { display: flex; flex-direction: column; gap: 10px; }
.zuq-question { margin: 0; font-size: 15px; font-weight: 650; line-height: 1.4; }
.zuq-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start; }
.zuq-options { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.zuq-option { display: flex; align-items: flex-start; gap: 10px; width: 100%; min-height: 46px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-panel); text-align: left; cursor: pointer; transition: background 140ms ease, border-color 140ms ease, box-shadow 140ms ease; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.zuq-option:hover { background: var(--bg-hover); }
.zuq-option:focus-visible, .zuq-other:focus-within { outline: 2px solid var(--accent); outline-offset: 1px; }
.zuq-option.is-checked { border-color: var(--accent); background: var(--bg-selected); box-shadow: inset 0 0 0 1px var(--accent); }
.zuq-mark { position: relative; flex: none; width: 18px; height: 18px; margin-top: 1px; border: 1.5px solid var(--text-dim); background: var(--bg); transition: border-color 140ms ease, background 140ms ease; }
.zuq-radio .zuq-mark, .zuq-other.zuq-radio .zuq-mark { border-radius: 50%; }
.zuq-check .zuq-mark, .zuq-other.zuq-check .zuq-mark { border-radius: 5px; }
.zuq-mark::after { content: ""; position: absolute; transform: scale(0); transition: transform 140ms ease-out; }
.zuq-radio .zuq-mark::after, .zuq-other.zuq-radio .zuq-mark::after { inset: 3px; border-radius: 50%; background: var(--accent-contrast, #fff); }
.zuq-check .zuq-mark::after, .zuq-other.zuq-check .zuq-mark::after { left: 4px; top: 1px; width: 4px; height: 9px; border: solid var(--accent-contrast, #fff); border-width: 0 2px 2px 0; transform: rotate(45deg) scale(0); }
.zuq-option.is-checked .zuq-mark, .zuq-other.is-checked .zuq-mark { border-color: var(--accent); background: var(--accent); }
.zuq-radio.is-checked .zuq-mark::after, .zuq-other.zuq-radio.is-checked .zuq-mark::after { transform: scale(1); }
.zuq-check.is-checked .zuq-mark::after, .zuq-other.zuq-check.is-checked .zuq-mark::after { transform: rotate(45deg) scale(1); }
.zuq-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.zuq-label { font-weight: 550; }
.zuq-desc { color: var(--text-muted); font-size: 12.5px; }
.zuq-key { flex: none; min-width: 20px; height: 20px; padding: 0 4px; text-align: center; font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; line-height: 18px; color: var(--text-dim); border: 1px solid var(--border); border-radius: 5px; margin-top: 1px; }
.zuq-other { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 10px 12px; border: 1px dashed var(--border); border-radius: 10px; background: var(--bg); cursor: text; }
.zuq-other.is-checked { border-style: solid; border-color: var(--accent); background: var(--bg-selected); }
.zuq-other-input, .zuq-note-input, .zuq-global-note { display: block; width: 100%; min-height: 42px; max-height: 220px; margin-top: 4px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-panel); color: var(--text); font: inherit; font-size: 14px; line-height: 1.4; resize: vertical; }
.zuq-other-input::placeholder, .zuq-note-input::placeholder, .zuq-global-note::placeholder { color: var(--text-dim); }
.zuq-other-input:focus-visible, .zuq-note-input:focus-visible, .zuq-global-note:focus-visible, .zuq-note-btn:focus-visible, .zuq-edit:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.zuq-note-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.zuq-note-btn { min-height: 32px; padding: 4px 10px; border: 1px dashed var(--border); border-radius: 8px; background: none; color: var(--text-muted); cursor: pointer; touch-action: manipulation; }
.zuq-note-btn:hover { color: var(--text); background: var(--bg-hover); }
.zuq-note-btn.is-saved { border-style: solid; border-color: var(--success, var(--accent)); color: var(--text); }
.zuq-note-saved { min-width: 0; color: var(--text-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zuq-note-editor { display: flex; flex-direction: column; gap: 4px; }
.zuq-note-label { color: var(--text-muted); font-size: 12px; }
.zuq-preview-wrap { min-width: 0; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); overflow: hidden; }
.zuq-preview-head { padding: 7px 10px; border-bottom: 1px solid var(--border); color: var(--text-dim); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.zuq-preview-head b { color: var(--text-muted); font-weight: 550; }
.zuq-preview { margin: 0; padding: 10px; max-height: 320px; overflow: auto; font-family: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace); font-size: 12px; line-height: 1.45; color: var(--text); }
.zuq-preview p { margin: 0 0 8px; white-space: pre-wrap; }
.zuq-preview p:last-child { margin-bottom: 0; }
.zuq-preview h1, .zuq-preview h2, .zuq-preview h3, .zuq-preview h4, .zuq-preview h5, .zuq-preview h6 { margin: 0 0 6px; line-height: 1.3; font-weight: 650; }
.zuq-preview h1 { font-size: 17px; } .zuq-preview h2 { font-size: 16px; } .zuq-preview h3 { font-size: 15px; }
.zuq-preview h4, .zuq-preview h5, .zuq-preview h6 { font-size: 14px; }
.zuq-preview ul, .zuq-preview ol { margin: 0 0 8px; padding-left: 20px; }
.zuq-preview li { margin: 1px 0; }
.zuq-preview blockquote { margin: 0 0 8px; padding-left: 10px; border-left: 2px solid var(--border); color: var(--text-muted); }
.zuq-preview hr { margin: 10px 0; border: 0; border-top: 1px solid var(--border); }
.zuq-preview code { padding: 1px 4px; border-radius: 4px; background: var(--bg-panel); font-family: var(--font-mono, ui-monospace, monospace); font-size: 12px; }
.zuq-preview pre { margin: 0 0 8px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 7px; background: var(--bg-panel); overflow: auto; white-space: pre; }
.zuq-preview pre code { padding: 0; background: none; }
.zuq-preview strong { font-weight: 650; }
.zuq-preview em { font-style: italic; }
.zuq-md-link { color: var(--accent); text-decoration: underline; }
.zuq-footer { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 2px; }
.zuq-note { margin-right: auto; color: var(--text-dim); font-size: 11.5px; min-width: 0; }
.zuq-btn { min-height: 36px; padding: 6px 14px; border: 1px solid var(--border); border-radius: 9px; background: none; color: var(--text); cursor: pointer; transition: background 140ms ease, opacity 140ms ease; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.zuq-btn:hover:not(:disabled) { background: var(--bg-hover); }
.zuq-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.zuq-btn:disabled { opacity: 0.45; cursor: default; }
.zuq-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast, #fff); font-weight: 600; }
.zuq-primary:hover:not(:disabled) { background: var(--accent-hover, var(--accent)); }
.zuq-ghost { color: var(--text-muted); border-color: transparent; }
.zuq-ghost:hover:not(:disabled) { border-color: var(--border); color: var(--text); }
.zuq-review { display: flex; flex-direction: column; gap: 8px; }
.zuq-review-row { display: flex; align-items: flex-start; gap: 10px; padding: 9px 10px; border: 1px solid var(--border); border-radius: 9px; background: var(--bg-panel); }
.zuq-review-text { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.zuq-review-q { color: var(--text-muted); font-size: 12px; }
.zuq-review-a { font-weight: 550; overflow-wrap: anywhere; }
.zuq-review-a.is-blank { color: var(--warning, #b7791f); font-weight: 400; }
.zuq-review-note, .zuq-answer-note { color: var(--text-muted); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.zuq-edit { flex: none; min-height: 32px; padding: 3px 10px; border: 1px solid var(--border); border-radius: 7px; background: none; color: var(--text-muted); cursor: pointer; }
.zuq-edit:hover { color: var(--text); background: var(--bg-hover); }
.zuq-warning { margin: 0; color: var(--warning, #b7791f); font-size: 12.5px; }
.zuq-global { display: flex; flex-direction: column; gap: 4px; }
.zuq-status { display: flex; align-items: baseline; gap: 8px; font-weight: 600; }
.zuq-status .zuq-state { flex: none; color: var(--success, var(--accent)); }
.zuq-status.is-declined .zuq-state { color: var(--text-dim); }
.zuq-answers { display: flex; flex-direction: column; gap: 9px; margin-top: 2px; }
.zuq-answer { display: flex; flex-direction: column; gap: 1px; }
.zuq-answer dt { color: var(--text-muted); font-size: 12px; }
.zuq-answer dd { margin: 0; font-weight: 500; overflow-wrap: anywhere; }
.zuq-answer dd.is-blank { color: var(--text-dim); font-weight: 400; }
.zuq-waiting { color: var(--text-dim); font-size: 12px; }
@media (min-width: 640px) {
  .zuq-body.has-preview { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .zuq { gap: 10px; }
  .zuq-tabs { gap: 5px; }
  .zuq-tab { min-height: 40px; padding: 8px 12px; }
  .zuq-question { font-size: 16px; }
  .zuq-option { min-height: 56px; padding: 12px; }
  .zuq-desc { font-size: 13px; }
  .zuq-key { display: none; }
  .zuq-footer { gap: 6px; }
  .zuq-note { width: 100%; margin-right: 0; order: -1; font-size: 12px; }
  .zuq-btn { flex: 1; min-height: 46px; padding: 10px 12px; font-size: 15px; }
  .zuq-ghost { flex: 0 0 auto; }
  .zuq-other-input, .zuq-note-input, .zuq-global-note { font-size: 16px; min-height: 48px; }
  .zuq-note-btn { min-height: 44px; }
  .zuq-preview { max-height: 240px; }
  .zuq-edit { min-height: 40px; }
}
@media (hover: none), (pointer: coarse) {
  .zuq-tab { min-height: 44px; }
  .zuq-option { min-height: 58px; padding: 13px 12px; }
  .zuq-key { display: none; }
  .zuq-btn { min-height: 46px; }
  .zuq-other-input, .zuq-note-input, .zuq-global-note { font-size: 16px; resize: none; }
  .zuq-ghost { border-color: var(--border); }
  .zuq-edit, .zuq-note-btn { min-height: 44px; padding: 6px 12px; }
  .zuq-preview { max-height: 220px; }
}
@media (prefers-reduced-motion: reduce) {
  .zuq *, .zuq *::after { animation: none !important; transition: none !important; }
}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text: string): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  return node;
}

function questionsOf(card: Card): Question[] {
  const details = card.tool.result?.details as Details | undefined;
  const questions = details?.questions ?? card.tool.args?.questions;
  return Array.isArray(questions) ? questions : [];
}

function answerText(answer: Answer | undefined): string {
  if (!answer) return "";
  const parts = Array.isArray(answer.selected) ? answer.selected.slice() : [];
  if (answer.other) parts.push(`“${answer.other}”`);
  else if (parts.length === 0 && answer.kind !== "blank" && typeof answer.answer === "string") parts.push(answer.answer);
  return parts.join(", ");
}

function isAnsweredValue(answer: Answer | undefined): boolean {
  if (!answer) return false;
  if (Array.isArray(answer.selected) && answer.selected.length > 0) return true;
  if (answer.other) return true;
  return answer.kind !== "blank" && typeof answer.answer === "string" && answer.answer !== "";
}

function coarsePointer(): boolean {
  try {
    return window.matchMedia("(hover: none), (pointer: coarse)").matches;
  } catch {
    return false;
  }
}

export default function askUserQuestionCard(initial: Card): CardUpdate {
  let card = initial;
  let root = initial.el;
  let questions: Question[] = [];
  let signature = "";
  let picked: string[][] = [];
  let other: string[] = [];
  let notes: string[] = [];
  let globalNote = "";
  let noteOpen: number | null = null;
  let tab = 0;
  let previewIndex: number | null = null;
  let focusAfterRender: number | null = null;
  let submitted: "answers" | "cancelled" | null = null;
  let localAnswers: Answer[] | null = null;
  let localGlobalNote: string | undefined;

  const style = el("style");
  style.textContent = CSS;
  document.head.append(style);

  const totalTabs = () => questions.length + (questions.length > 1 ? 1 : 0);
  const isReview = () => questions.length > 1 && tab === questions.length;
  const otherText = (index: number) => (other[index] ?? "").trim();

  function answers(): Answer[] {
    return questions.map((_, index) => {
      const text = otherText(index);
      const note = (notes[index] ?? "").trim();
      const answer: Answer = text
        ? { selected: picked[index].slice(), other: text }
        : { selected: picked[index].slice() };
      if (note) answer.notes = note;
      const preview = !questions[index].multiSelect
        ? questions[index].options.find((option) => option.label === picked[index][0])?.preview
        : undefined;
      if (preview) answer.preview = preview;
      return answer;
    });
  }

  function answered(index: number): boolean {
    return isAnsweredValue(answers()[index]);
  }

  function hasAnyAnswer(): boolean {
    return answers().some(isAnsweredValue) || globalNote.trim() !== "";
  }

  function syncQuestions(): boolean {
    const next = questionsOf(card);
    const nextSignature = JSON.stringify(next);
    if (nextSignature === signature) return false;

    const previousPicked = picked;
    const previousOther = other;
    const previousNotes = notes;
    questions = next;
    signature = nextSignature;
    picked = questions.map((question, index) => {
      const old = previousPicked[index] ?? [];
      const labels = question.options.map((option) => option.label);
      return old.filter((label) => labels.includes(label));
    });
    other = questions.map((_, index) => previousOther[index] ?? "");
    notes = questions.map((_, index) => previousNotes[index] ?? "");
    if (noteOpen !== null && noteOpen >= questions.length) noteOpen = null;
    if (tab > totalTabs() - 1) tab = Math.max(0, totalTabs() - 1);
    if (questions.length === 0) tab = 0;
    previewIndex = null;
    return true;
  }

  function showPreview(index: number): void {
    previewIndex = index;
    updatePreview();
  }

  function updatePreview(): void {
    const preview = root.querySelector<HTMLElement>(".zuq-preview");
    if (!preview) return;
    const question = questions[tab];
    if (!question) return;
    let index = previewIndex;
    if (index === null || !question.options[index]?.preview) {
      const pickedWithPreview = question.options.findIndex(
        (option) => picked[tab].includes(option.label) && option.preview,
      );
      index = pickedWithPreview >= 0 ? pickedWithPreview : question.options.findIndex((option) => option.preview);
    }
    const option = index >= 0 ? question.options[index] : undefined;
    const head = root.querySelector<HTMLElement>(".zuq-preview-head");
    if (head) {
      head.replaceChildren("Preview");
      if (option?.preview) {
        head.append(" · ");
        head.append(el("b", undefined, option.label));
      }
    }
    renderMarkdown(preview, option?.preview ?? "");
  }

  function updateTabs(): void {
    const tabs = root.querySelectorAll<HTMLElement>(".zuq-tab[data-question]");
    tabs.forEach((node) => {
      const index = Number(node.dataset.question);
      node.setAttribute("aria-selected", String(index === tab));
      const on = answered(index);
      let tick = node.querySelector<HTMLElement>(".zuq-tick");
      if (on && !tick) node.append(el("span", "zuq-tick", "✓"));
      else if (!on && tick) tick.remove();
    });
    const review = root.querySelector<HTMLElement>(".zuq-tab[data-review]");
    if (review) {
      review.setAttribute("aria-selected", String(isReview()));
      const all = questions.every((_, index) => answered(index));
      let tick = review.querySelector<HTMLElement>(".zuq-tick");
      if (all && !tick) review.append(el("span", "zuq-tick", "✓"));
      else if (!all && tick) tick.remove();
    }
  }

  function updateOptionStates(): void {
    const question = questions[tab];
    if (!question) return;
    const buttons = root.querySelectorAll<HTMLElement>(".zuq-option[data-index]");
    buttons.forEach((node) => {
      const index = Number(node.dataset.index);
      const on = picked[tab].includes(question.options[index]?.label);
      node.classList.toggle("is-checked", on);
      node.setAttribute("aria-checked", String(on));
    });
    const row = root.querySelector<HTMLElement>(".zuq-other");
    if (row) {
      const on = otherText(tab) !== "";
      row.classList.toggle("is-checked", on);
    }
    const input = root.querySelector<HTMLTextAreaElement>(".zuq-other-input");
    if (input && input.value !== (other[tab] ?? "")) {
      input.value = other[tab] ?? "";
      autoGrow(input);
    }
    updateTabs();
  }

  function updateNoteState(): void {
    const noteButton = root.querySelector<HTMLElement>(".zuq-note-btn");
    if (noteButton) {
      const saved = (notes[tab] ?? "").trim() !== "";
      noteButton.classList.toggle("is-saved", saved);
      noteButton.textContent = saved ? "Note ✓" : "+ Note";
    }
    const savedLine = root.querySelector<HTMLElement>(".zuq-note-saved");
    if (savedLine) {
      const first = (notes[tab] ?? "").trim().split("\n")[0];
      savedLine.textContent = first;
      savedLine.hidden = !first;
    }
    updateTabs();
  }

  function updateFooter(): void {
    const note = root.querySelector<HTMLElement>(".zuq-note");
    const primary = root.querySelector<HTMLButtonElement>(".zuq-primary");
    const back = root.querySelector<HTMLButtonElement>(".zuq-back");
    if (!note || !primary) return;

    const missing = questions.filter((_, index) => !answered(index)).length;
    if (isReview()) {
      note.textContent = hasAnyAnswer()
        ? missing > 0
          ? `${missing} question${missing === 1 ? "" : "s"} left unanswered. Submit anyway?`
          : "Every question is answered."
        : "Answer at least one question, or cancel.";
      primary.textContent = "Submit";
      primary.disabled = !hasAnyAnswer();
    } else if (questions.length === 1) {
      note.textContent = answered(0) ? "Ready to submit." : "Pick an option or type your own answer.";
      primary.textContent = "Submit";
      primary.disabled = !hasAnyAnswer();
    } else {
      note.textContent = missing > 0
        ? `${missing} question${missing === 1 ? "" : "s"} unanswered`
        : "All questions are answered.";
      primary.textContent = tab < questions.length - 1 ? "Next" : REVIEW;
      primary.disabled = false;
    }
    if (back) back.hidden = tab === 0;
  }

  function autoGrow(input: HTMLTextAreaElement): void {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight + 2, 220)}px`;
  }

  function focusFirst(): void {
    root.querySelector<HTMLElement>(".zuq-option[data-index]")?.focus();
  }

  function pickOption(index: number): void {
    const question = questions[tab];
    if (!question || !question.options[index]) return;
    showPreview(index);
    const label = question.options[index].label;
    if (question.multiSelect) {
      const at = picked[tab].indexOf(label);
      if (at >= 0) picked[tab].splice(at, 1);
      else picked[tab].push(label);
    } else {
      picked[tab] = [label];
      other[tab] = "";
      const input = root.querySelector<HTMLTextAreaElement>(".zuq-other-input");
      if (input) {
        input.value = "";
        autoGrow(input);
      }
    }
    updateOptionStates();
    updateFooter();
    updatePreview();
  }

  function submit(): void {
    if (submitted) return;
    const value = answers();
    if (!value.some(isAnsweredValue) && !globalNote.trim()) return;
    const payload = globalNote.trim()
      ? { answers: value, globalNote: globalNote.trim() }
      : { answers: value };
    if (!card.done(payload)) return;
    submitted = "answers";
    localAnswers = value;
    localGlobalNote = globalNote.trim() || undefined;
    render();
  }

  function cancel(): void {
    if (submitted) return;
    const note = globalNote.trim();
    if (note && card.done({ answers: [], cancelled: true, globalNote: note })) {
      submitted = "cancelled";
      render();
      return;
    }
    if (!card.cancel()) return;
    submitted = "cancelled";
    render();
  }

  function goTo(next: number): void {
    tab = Math.max(0, Math.min(totalTabs() - 1, next));
    previewIndex = null;
    render();
  }

  function primaryAction(): void {
    if (isReview()) {
      submit();
      return;
    }
    if (questions.length === 1) {
      submit();
      return;
    }
    if (tab < questions.length - 1) goTo(tab + 1);
    else goTo(questions.length);
  }

  function makeTabs(): HTMLElement {
    const nav = el("div", "zuq-tabs");
    nav.setAttribute("role", "tablist");
    questions.forEach((question, index) => {
      const tabButton = button("zuq-tab", question.header || `Q${index + 1}`);
      tabButton.dataset.question = String(index);
      tabButton.setAttribute("role", "tab");
      tabButton.setAttribute("aria-selected", String(index === tab));
      if (answered(index)) tabButton.append(el("span", "zuq-tick", "✓"));
      tabButton.onclick = () => goTo(index);
      nav.append(tabButton);
    });
    if (questions.length > 1) {
      const review = button("zuq-tab", REVIEW);
      review.dataset.review = "1";
      review.setAttribute("role", "tab");
      review.setAttribute("aria-selected", String(isReview()));
      if (questions.every((_, index) => answered(index))) review.append(el("span", "zuq-tick", "✓"));
      review.onclick = () => goTo(questions.length);
      nav.append(review);
    }
    return nav;
  }

  function makeFooter(): HTMLElement {
    const bar = el("div", "zuq-footer");
    const note = el("div", "zuq-note");
    const cancelButton = button("zuq-btn zuq-ghost", "Cancel");
    cancelButton.onclick = cancel;
    const back = button("zuq-btn zuq-back", "Back");
    back.onclick = () => goTo(tab - 1);
    const primary = button("zuq-btn zuq-primary", "Next");
    primary.onclick = primaryAction;
    bar.append(note, cancelButton, back, primary);
    return bar;
  }

  function makeNoteEditor(kind: "question" | "global"): HTMLElement {
    const wrap = el("div", "zuq-note-editor");
    const label = el("label", "zuq-note-label", kind === "global" ? "Note for the whole questionnaire" : "Note for this answer");
    const input = el("textarea", kind === "global" ? "zuq-global-note" : "zuq-note-input");
    input.id = `zuq-${kind}-note-${card.tool.toolCallId ?? "answer"}`;
    label.htmlFor = input.id;
    input.value = kind === "global" ? globalNote : (notes[tab] ?? "");
    input.maxLength = MAX_NOTE_CHARS;
    input.rows = kind === "global" ? 2 : 2;
    input.placeholder = kind === "global" ? "Anything the model should know (optional)" : "Anything about this answer (optional)";
    input.dir = "auto";
    input.oninput = () => {
      if (kind === "global") globalNote = input.value;
      else notes[tab] = input.value;
      if (kind === "question") updateNoteState();
      updateFooter();
      autoGrow(input);
    };
    input.onkeydown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        submit();
      }
    };
    wrap.append(label, input);
    return wrap;
  }

  function renderQuestion(): void {
    const question = questions[tab];
    if (!question) return;
    root.replaceChildren();
    const shell = el("div", "zuq");
    if (questions.length > 1) shell.append(makeTabs());

    const stage = el("div", "zuq-stage");
    const heading = el("p", "zuq-question", question.question);
    heading.dir = "auto";
    stage.append(heading);

    const noteRow = el("div", "zuq-note-row");
    const noteButton = button("zuq-note-btn", (notes[tab] ?? "").trim() ? "Note ✓" : "+ Note");
    if ((notes[tab] ?? "").trim()) noteButton.classList.add("is-saved");
    noteButton.onclick = () => {
      noteOpen = noteOpen === tab ? null : tab;
      render();
    };
    noteRow.append(noteButton);
    const saved = el("div", "zuq-note-saved");
    saved.textContent = (notes[tab] ?? "").trim().split("\n")[0];
    saved.hidden = !saved.textContent;
    noteRow.append(saved);
    stage.append(noteRow);
    if (noteOpen === tab) {
      const editor = makeNoteEditor("question");
      stage.append(editor);
      queueMicrotask(() => editor.querySelector<HTMLTextAreaElement>("textarea")?.focus());
    }

    const hasPreview = question.options.some((option) => option.preview);
    const body = el("div", hasPreview ? "zuq-body has-preview" : "zuq-body");
    const options = el("div", "zuq-options");
    options.setAttribute("role", question.multiSelect ? "group" : "radiogroup");
    options.setAttribute("aria-label", question.question);
    const kind = question.multiSelect ? "zuq-check" : "zuq-radio";

    question.options.forEach((option, index) => {
      const row = button(`zuq-option ${kind}`, "");
      row.dataset.index = String(index);
      row.setAttribute("role", question.multiSelect ? "checkbox" : "radio");
      row.setAttribute("aria-checked", String(picked[tab].includes(option.label)));
      row.classList.toggle("is-checked", picked[tab].includes(option.label));
      const text = el("span", "zuq-text");
      const label = el("span", "zuq-label", option.label);
      label.dir = "auto";
      text.append(label);
      if (option.description) {
        const description = el("span", "zuq-desc", option.description);
        description.dir = "auto";
        text.append(description);
      }
      const key = el("span", "zuq-key", String(index + 1));
      row.append(el("span", "zuq-mark"), text, key);
      row.onclick = () => pickOption(index);
      row.onfocus = () => showPreview(index);
      row.onpointerenter = () => {
        if (!coarsePointer()) showPreview(index);
      };
      options.append(row);
    });

    // "Type something." is always offered, never one of the model's options.
    const otherRow = el("div", `zuq-other ${kind}`);
    otherRow.classList.toggle("is-checked", otherText(tab) !== "");
    const otherTextWrap = el("div", "zuq-text");
    const otherLabel = el("label", "zuq-label", OTHER);
    const input = el("textarea", "zuq-other-input");
    input.id = `zuq-other-${card.tool.toolCallId ?? "answer"}`;
    otherLabel.htmlFor = input.id;
    input.value = other[tab] ?? "";
    input.maxLength = MAX_OTHER_CHARS;
    input.rows = 2;
    input.placeholder = "Type your own answer";
    input.dir = "auto";
    input.oninput = () => {
      other[tab] = input.value;
      if (!question.multiSelect) picked[tab] = [];
      updateOptionStates();
      updateFooter();
      autoGrow(input);
    };
    input.onkeydown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        submit();
      }
    };
    otherTextWrap.append(otherLabel, input);
    otherRow.append(el("span", "zuq-mark"), otherTextWrap);
    otherRow.onclick = (event) => {
      if (event.target !== input) input.focus();
    };
    options.append(otherRow);

    body.append(options);

    if (hasPreview) {
      const wrap = el("div", "zuq-preview-wrap");
      const head = el("div", "zuq-preview-head", "Preview");
      const preview = el("div", "zuq-preview");
      wrap.append(head, preview);
      body.append(wrap);
    }

    stage.append(body);
    shell.append(stage, makeFooter());
    root.append(shell);

    updateOptionStates();
    updateFooter();
    updateNoteState();
    updatePreview();
    autoGrow(input);

    if (focusAfterRender !== null) {
      const index = focusAfterRender;
      focusAfterRender = null;
      root.querySelector<HTMLElement>(`.zuq-option[data-index="${index}"]`)?.focus();
    }
  }

  function renderReview(): void {
    root.replaceChildren();
    const shell = el("div", "zuq");
    shell.append(makeTabs());
    const stage = el("div", "zuq-stage");
    stage.append(el("p", "zuq-question", "Review your answers"));
    const list = el("div", "zuq-review");
    questions.forEach((question, index) => {
      const row = el("div", "zuq-review-row");
      const text = el("div", "zuq-review-text");
      const q = el("div", "zuq-review-q", question.question);
      q.dir = "auto";
      const answer = answerText(answers()[index]);
      const a = el("div", answer ? "zuq-review-a" : "zuq-review-a is-blank", answer || "Not answered");
      a.dir = "auto";
      text.append(q, a);
      const note = (notes[index] ?? "").trim();
      if (note) {
        const noteLine = el("div", "zuq-review-note", `Note: ${note}`);
        noteLine.dir = "auto";
        text.append(noteLine);
      }
      const edit = button("zuq-edit", "Edit");
      edit.onclick = () => goTo(index);
      row.append(text, edit);
      list.append(row);
    });
    stage.append(list);

    const global = el("div", "zuq-global");
    const globalLabel = el("label", "zuq-note-label", "Note for the whole questionnaire (optional)");
    const globalInput = el("textarea", "zuq-global-note");
    globalInput.id = `zuq-global-note-${card.tool.toolCallId ?? "answer"}`;
    globalLabel.htmlFor = globalInput.id;
    globalInput.value = globalNote;
    globalInput.maxLength = MAX_NOTE_CHARS;
    globalInput.rows = 2;
    globalInput.placeholder = "Anything the model should know (optional)";
    globalInput.dir = "auto";
    globalInput.oninput = () => {
      globalNote = globalInput.value;
      updateFooter();
      autoGrow(globalInput);
    };
    globalInput.onkeydown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        submit();
      }
    };
    global.append(globalLabel, globalInput);
    stage.append(global);
    queueMicrotask(() => autoGrow(globalInput));

    const missing = questions.filter((_, index) => !answered(index)).length;
    if (missing > 0) {
      stage.append(el("p", "zuq-warning", `${missing} question${missing === 1 ? "" : "s"} left unanswered. You can submit anyway.`));
    }
    shell.append(stage, makeFooter());
    root.append(shell);
    updateFooter();
  }

  function renderSummary(given: Answer[], note: string | undefined, optimistic: boolean): void {
    root.replaceChildren();
    const shell = el("div", "zuq");
    const status = el("div", "zuq-status");
    const missing = questions.filter((_, index) => !isAnsweredValue(given[index])).length;
    status.append(
      el("span", "zuq-state", "✓"),
      el("span", undefined, missing > 0 ? `Submitted · ${missing} unanswered` : "Answered"),
    );
    shell.append(status);

    const absent = questions.filter((_, index) => !isAnsweredValue(given[index]));
    if (absent.length > 0 && absent.length < questions.length) {
      shell.append(el("p", "zuq-warning", `Not answered: ${absent.map((question) => question.header || question.question).join(", ")}`));
    }

    const list = el("div", "zuq-answers");
    questions.forEach((question, index) => {
      const answer = given[index];
      const row = el("div", "zuq-answer");
      const dt = el("dt", undefined, question.question);
      dt.dir = "auto";
      const dd = el("dd", isAnsweredValue(answer) ? undefined : "is-blank", answerText(answer) || "Not answered");
      dd.dir = "auto";
      row.append(dt, dd);
      if (answer?.notes) {
        const noteLine = el("div", "zuq-answer-note", `Note: ${answer.notes}`);
        noteLine.dir = "auto";
        row.append(noteLine);
      }
      list.append(row);
    });
    shell.append(list);

    if (note) {
      const row = el("div", "zuq-answer");
      row.append(el("dt", undefined, "Note for the whole questionnaire"), el("dd", undefined, note));
      shell.append(row);
    }
    if (optimistic) shell.append(el("div", "zuq-waiting", "Waiting for the agent…"));
    root.append(shell);
  }

  function renderDeclined(optimistic: boolean): void {
    root.replaceChildren();
    const shell = el("div", "zuq");
    const status = el("div", "zuq-status is-declined");
    status.append(el("span", "zuq-state", "✕"), el("span", undefined, "Declined"));
    shell.append(status);
    shell.append(el("div", "zuq-muted", optimistic ? "No answer was sent." : "The questions were closed without an answer."));
    root.append(shell);
  }

  function renderResult(): void {
    const result = card.tool.result;
    if (!result) return;
    if (card.tool.status === "error") {
      const text = contentText(result.content);
      root.replaceChildren(el("div", "zuq-error", text || "The questions could not be asked."));
      return;
    }
    const details = result.details as Details | undefined;
    const given = details?.answers;
    const note = details?.globalNote?.trim() || undefined;
    if (Array.isArray(given) && (given.some(isAnsweredValue) || note)) {
      renderSummary(given, note, false);
      return;
    }
    if (details?.error === "no_ui") {
      root.replaceChildren(el("div", "zuq-muted", contentText(result.content) || "No interactive UI is available."));
      return;
    }
    renderDeclined(false);
  }

  function renderPending(): void {
    if (questions.length === 0) {
      root.replaceChildren(el("div", "zuq-muted", "This request is no longer waiting."));
      return;
    }
    const shell = el("div", "zuq");
    shell.append(el("div", "zuq-muted", "This request is no longer waiting for an answer."));
    const list = el("div", "zuq-answers");
    questions.forEach((question) => {
      const row = el("div", "zuq-answer");
      const dt = el("dt", undefined, question.question);
      dt.dir = "auto";
      const dd = el("dd", "zuq-muted", question.options.map((option) => option.label).join(" · "));
      dd.dir = "auto";
      row.append(dt, dd);
      list.append(row);
    });
    shell.append(list);
    root.replaceChildren(shell);
  }

  function render(): void {
    root = card.el ?? root;
    if (card.tool.result) {
      renderResult();
      return;
    }
    if (submitted === "cancelled") {
      renderDeclined(true);
      return;
    }
    if (submitted === "answers" && localAnswers) {
      renderSummary(localAnswers, localGlobalNote, true);
      return;
    }
    if (!card.waiting) {
      renderPending();
      return;
    }
    if (questions.length === 0) {
      root.replaceChildren(el("div", "zuq-muted", "Waiting for the questions…"));
      return;
    }
    if (isReview()) renderReview();
    else renderQuestion();
  }

  function contentText(content: unknown): string {
    if (!Array.isArray(content)) return "";
    return content
      .map((block: { text?: unknown }) => (typeof block?.text === "string" ? block.text : ""))
      .filter(Boolean)
      .join("\n");
  }

  function moveFocus(step: number): void {
    const rows = Array.from(root.querySelectorAll<HTMLElement>(
      ".zuq-option[data-index], .zuq-other-input, .zuq-note-btn, .zuq-note-input, .zuq-global-note",
    ));
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length;
    rows[next].focus();
  }

  function onKey(event: KeyboardEvent): void {
    if (!card.waiting || card.tool.result || submitted) return;
    const target = event.target as HTMLElement | null;
    const inField = target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";

    if (event.key === "Escape") {
      event.preventDefault();
      if (target?.classList.contains("zuq-note-input")) {
        noteOpen = null;
        render();
      } else if (inField) {
        target?.blur();
      } else {
        cancel();
      }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      submit();
      return;
    }
    if (inField) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && questions.length > 1) {
      event.preventDefault();
      goTo(tab + (event.key === "ArrowRight" ? 1 : -1));
      return;
    }
    if (isReview()) {
      if (event.key === "Enter") {
        event.preventDefault();
        submit();
      }
      return;
    }
    const digit = Number(event.key);
    const question = questions[tab];
    if (Number.isInteger(digit) && digit >= 1 && digit <= question.options.length + 1) {
      event.preventDefault();
      if (digit <= question.options.length) pickOption(digit - 1);
      else root.querySelector<HTMLTextAreaElement>(".zuq-other-input")?.focus();
    }
  }

  // Pi Web focuses the frame once the card is ready; a focus() made before that did not take.
  function onFrameFocus(): void {
    if (card.waiting && !card.tool.result && !submitted && document.activeElement === document.body) {
      focusFirst();
    }
  }

  document.addEventListener("keydown", onKey);
  window.addEventListener("focus", onFrameFocus);
  syncQuestions();
  render();

  return {
    update(next: Card) {
      const before = card;
      card = next;
      const changed =
        syncQuestions() ||
        before.waiting !== next.waiting ||
        before.tool.status !== next.tool.status ||
        before.tool.result !== next.tool.result;
      if (changed) render();
    },
    dispose() {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("focus", onFrameFocus);
      style.remove();
    },
  };
}

/** A small, safe Markdown renderer: DOM nodes only, never innerHTML. */
function renderMarkdown(container: HTMLElement, markdown: string): void {
  container.replaceChildren();
  if (!markdown.trim()) {
    container.append(el("div", "zuq-muted", "No preview."));
    return;
  }
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim() === "") {
      index++;
      continue;
    }

    const fence = /^\s*```([\w-]*)\s*$/.exec(line);
    if (fence) {
      const code: string[] = [];
      index++;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index++;
      const pre = el("pre");
      const block = el("code");
      if (fence[1]) block.className = `language-${fence[1]}`;
      block.textContent = code.join("\n");
      pre.append(block);
      container.append(pre);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const node = el(`h${heading[1].length}` as keyof HTMLElementTagNameMap);
      appendInline(node, heading[2]);
      container.append(node);
      index++;
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      container.append(el("hr"));
      index++;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote = el("blockquote");
      const body: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        body.push(lines[index].replace(/^\s*>\s?/, ""));
        index++;
      }
      const paragraph = el("p");
      appendInline(paragraph, body.join("\n"));
      quote.append(paragraph);
      container.append(quote);
      continue;
    }

    const unordered = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (unordered || ordered) {
      const tag = unordered ? "ul" : "ol";
      const list = el(tag);
      const pattern = unordered ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
      while (index < lines.length) {
        const item = pattern.exec(lines[index]);
        if (!item) break;
        const li = el("li");
        appendInline(li, item[1]);
        list.append(li);
        index++;
      }
      container.append(list);
      continue;
    }

    // A paragraph runs until a blank line or a line that starts another block.
    const paragraph: string[] = [line];
    index++;
    while (index < lines.length) {
      const next = lines[index];
      if (next.trim() === "") break;
      if (/^\s*```/.test(next) || /^(#{1,6})\s+/.test(next) || /^\s*>\s?/.test(next)) break;
      if (/^\s*[-*+]\s+/.test(next) || /^\s*\d+[.)]\s+/.test(next)) break;
      paragraph.push(next);
      index++;
    }
    const p = el("p");
    appendInline(p, paragraph.join("\n"));
    container.append(p);
  }
}

/** Inline Markdown: code, bold, italic, strikethrough, and links as text. */
function appendInline(container: HTMLElement, text: string): void {
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) container.append(text.slice(last, at));
    const token = match[0];
    if (token.startsWith("`")) {
      const code = el("code", undefined, token.slice(1, -1));
      container.append(code);
    } else if (token.startsWith("**") || token.startsWith("__")) {
      const strong = el("strong");
      appendInline(strong, token.slice(2, -2));
      container.append(strong);
    } else if (token.startsWith("~~")) {
      const strike = el("s");
      appendInline(strike, token.slice(2, -2));
      container.append(strike);
    } else if (token.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        const span = el("span", "zuq-md-link", link[1]);
        span.title = link[2];
        container.append(span);
      } else {
        container.append(token);
      }
    } else {
      const em = el("em");
      appendInline(em, token.slice(1, -1));
      container.append(em);
    }
    last = at + token.length;
  }
  if (last < text.length) container.append(text.slice(last));
}
