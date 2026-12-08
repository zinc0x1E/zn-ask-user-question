import assert from "node:assert/strict";
import test from "node:test";

test("the web card is one self-contained, importable module", async () => {
  const module = await import("../web/ask-user-question.ts");
  assert.equal(typeof module.default, "function");
  assert.equal(module.default.length, 1, "the card factory takes the card object");
});

test("the card's stylesheet carries the touch rules", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../web/ask-user-question.ts", import.meta.url), "utf8");
  assert.match(source, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(source, /min-height: 44px/);
  assert.match(source, /font-size: 16px/);
  assert.match(source, /@media \(prefers-reduced-motion: reduce\)/);
});
