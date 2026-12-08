// A small multiline editor for the TUI questionnaire. It keeps the keys the
// questionnaire needs (Enter saves, Shift+Enter adds a line, Ctrl+U clears) and
// avoids pulling the full editor and its autocomplete into a modal dialog.

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, wrapTextWithAnsi } from "@earendil-works/pi-tui";

export class MultilineInput {
  private text = "";
  private cursor = 0;
  private readonly theme: Theme;
  focused = true;
  onSubmit?: (value: string) => void;
  onEscape?: () => void;
  onCtrlG?: (value: string) => void;

  constructor(theme: Theme) {
    this.theme = theme;
  }

  setValue(value: string): void {
    this.text = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    this.cursor = this.text.length;
  }

  getValue(): string {
    return this.text;
  }

  clear(): void {
    this.text = "";
    this.cursor = 0;
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape)) {
      this.onEscape?.();
      return;
    }
    if (matchesKey(data, Key.shift("enter")) || data === "\n") {
      this.insert("\n");
      return;
    }
    if (matchesKey(data, Key.enter)) {
      this.onSubmit?.(this.text);
      return;
    }
    if (data === "\x15") {
      this.clear();
      return;
    }
    if (matchesKey(data, Key.ctrl("g"))) {
      this.onCtrlG?.(this.text);
      return;
    }
    if (matchesKey(data, Key.backspace) || data === "\x7f" || data === "\b") {
      this.backspace();
      return;
    }
    if (matchesKey(data, Key.delete)) {
      this.deleteForward();
      return;
    }
    if (matchesKey(data, Key.left)) {
      this.cursor = Math.max(0, this.cursor - this.codeUnitBefore(this.cursor));
      return;
    }
    if (matchesKey(data, Key.right)) {
      this.cursor = Math.min(this.text.length, this.cursor + this.codeUnitAt(this.cursor));
      return;
    }
    if (matchesKey(data, Key.up)) {
      this.moveLine(-1);
      return;
    }
    if (matchesKey(data, Key.down)) {
      this.moveLine(1);
      return;
    }
    if (matchesKey(data, Key.home)) {
      this.cursor = this.lineStart(this.cursor);
      return;
    }
    if (matchesKey(data, Key.end)) {
      this.cursor = this.lineEnd(this.cursor);
      return;
    }
    if (data === "\t") {
      this.insert("  ");
      return;
    }
    // Printable text, including a paste that arrives as one chunk.
    if (data && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(data)) this.insert(data);
  }

  render(width: number): string[] {
    const w = Math.max(1, width);
    let display = this.text;
    if (this.focused) {
      const marker = this.theme.fg("accent", "▏");
      display = `${this.text.slice(0, this.cursor)}${marker}${this.text.slice(this.cursor)}`;
      if (this.cursor === this.text.length) display += " ";
    }
    const lines: string[] = [];
    for (const line of display.split("\n")) {
      if (line === "") {
        lines.push("");
        continue;
      }
      lines.push(...wrapTextWithAnsi(line, w));
    }
    return lines.length > 0 ? lines : [""];
  }

  invalidate(): void {}

  private insert(value: string): void {
    this.text = `${this.text.slice(0, this.cursor)}${value}${this.text.slice(this.cursor)}`;
    this.cursor += value.length;
  }

  private backspace(): void {
    if (this.cursor === 0) return;
    const length = this.codeUnitBefore(this.cursor);
    this.text = `${this.text.slice(0, this.cursor - length)}${this.text.slice(this.cursor)}`;
    this.cursor -= length;
  }

  private deleteForward(): void {
    if (this.cursor >= this.text.length) return;
    const length = this.codeUnitAt(this.cursor);
    this.text = `${this.text.slice(0, this.cursor)}${this.text.slice(this.cursor + length)}`;
  }

  private codeUnitBefore(index: number): number {
    const code = this.text.charCodeAt(index - 1);
    return code >= 0xdc00 && code <= 0xdfff && index >= 2 ? 2 : 1;
  }

  private codeUnitAt(index: number): number {
    const code = this.text.charCodeAt(index);
    return code >= 0xd800 && code <= 0xdbff ? 2 : 1;
  }

  private lineStart(index: number): number {
    return this.text.lastIndexOf("\n", index - 1) + 1;
  }

  private lineEnd(index: number): number {
    const at = this.text.indexOf("\n", index);
    return at === -1 ? this.text.length : at;
  }

  private moveLine(direction: -1 | 1): void {
    const start = this.lineStart(this.cursor);
    const column = this.cursor - start;
    if (direction < 0) {
      if (start === 0) return;
      const previousEnd = start - 1;
      const previousStart = this.lineStart(previousEnd);
      this.cursor = Math.min(previousStart + column, previousEnd);
      return;
    }
    const end = this.lineEnd(this.cursor);
    if (end >= this.text.length) return;
    const nextStart = end + 1;
    const nextEnd = this.lineEnd(nextStart);
    this.cursor = Math.min(nextStart + column, nextEnd);
  }
}
