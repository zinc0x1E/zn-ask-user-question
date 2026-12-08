import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { configPath, DEFAULT_CONFIG, loadConfig, matchesConfiguredKey } from "../config.ts";

async function withConfig(t, text) {
  const dir = await mkdtemp(join(tmpdir(), "zn-zuq-config-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = configPath({ XDG_CONFIG_HOME: dir });
  if (text !== undefined) {
    await mkdir(join(dir, "zn-ask-user-question"), { recursive: true });
    await writeFile(path, text);
  }
  return loadConfig({ XDG_CONFIG_HOME: dir });
}

test("no config means defaults", async (t) => {
  const loaded = await withConfig(t);
  assert.deepEqual(loaded.config, DEFAULT_CONFIG);
  assert.equal(loaded.warning, undefined);
});

test("a malformed file warns and uses defaults", async (t) => {
  const loaded = await withConfig(t, "{ not json");
  assert.deepEqual(loaded.config, DEFAULT_CONFIG);
  assert.match(loaded.warning, /invalid JSON/);
});

test("valid settings and guidance are read", async (t) => {
  const loaded = await withConfig(t, JSON.stringify({
    collapseKey: "alt+o",
    notesKey: "т",
    guidance: {
      description: "Ask early.",
      promptSnippet: "Ask me.",
      promptGuidelines: ["Batch questions.", "Prefer options."],
    },
  }));
  assert.equal(loaded.config.collapseKey, "alt+o");
  assert.equal(loaded.config.notesKey, "т");
  assert.deepEqual(loaded.config.guidance, {
    description: "Ask early.",
    promptSnippet: "Ask me.",
    promptGuidelines: ["Batch questions.", "Prefer options."],
  });
});

test("bad individual values fall back without a warning", async (t) => {
  const loaded = await withConfig(t, JSON.stringify({
    collapseKey: "ctr+]",
    notesKey: "tab",
    guidance: { description: "", promptSnippet: 3, promptGuidelines: ["ok", ""] },
  }));
  assert.equal(loaded.config.collapseKey, DEFAULT_CONFIG.collapseKey);
  assert.equal(loaded.config.notesKey, DEFAULT_CONFIG.notesKey);
  assert.equal(loaded.config.guidance, undefined);
  assert.equal(loaded.warning, undefined);
});

test("a relative XDG_CONFIG_HOME is ignored", () => {
  const path = configPath({ XDG_CONFIG_HOME: "relative/dir" });
  assert.match(path, /\.config\/zn-ask-user-question\/config\.json$/);
});

test("configured keys match a character or a key spec", () => {
  const matcher = (data, key) => data === `spec:${key}`;
  assert.equal(matchesConfiguredKey(matcher, "n", "n"), true);
  assert.equal(matchesConfiguredKey(matcher, "N", "n"), false);
  assert.equal(matchesConfiguredKey(matcher, "x", "off"), false);
  assert.equal(matchesConfiguredKey(matcher, "spec:ctrl+]", "ctrl+]"), true);
});
