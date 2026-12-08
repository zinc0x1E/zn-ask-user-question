// Optional settings, read once when the extension registers. The file is read,
// never written. A malformed file warns and falls back to defaults; a bad value
// falls back silently, so a typo never keeps the questionnaire offline.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { KeyId } from "@earendil-works/pi-tui";

export interface GuidanceConfig {
  description?: string;
  promptSnippet?: string;
  promptGuidelines?: string[];
}

export interface AskUserConfig {
  collapseKey: string;
  notesKey: string;
  guidance?: GuidanceConfig;
}

export interface LoadedConfig {
  config: AskUserConfig;
  path?: string;
  warning?: string;
}

export const DEFAULT_CONFIG: AskUserConfig = {
  collapseKey: "ctrl+]",
  notesKey: "n",
};

const RESERVED_NOTES_KEYS = new Set(["space", "enter", "return", "tab", "escape", "esc", "up", "down", "left", "right"]);

/** `off`, a single printable character, or `ctrl+alt+…+base`. */
function isKeySpec(value: string): boolean {
  if (value.toLowerCase() === "off") return true;
  if (value.length === 1) return true;
  return /^(?:(?:ctrl|shift|alt|super)\+)+[^\s+]+$/i.test(value);
}

function isNotesKey(value: string): boolean {
  if (value.length === 1) return !/\s/.test(value);
  if (RESERVED_NOTES_KEYS.has(value.toLowerCase())) return false;
  return /^(?:(?:ctrl|shift|alt|super)\+)+[^\s+]+$/i.test(value);
}

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const base = xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".config");
  return join(base, "zn-ask-user-question", "config.json");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): LoadedConfig {
  const path = configPath(env);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return { config: DEFAULT_CONFIG, path };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      config: DEFAULT_CONFIG,
      path,
      warning: `zn-ask-user-question: invalid JSON at ${path}; using defaults (${(error as Error).message})`,
    };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { config: DEFAULT_CONFIG, path };
  }

  const record = raw as Record<string, unknown>;
  const config: AskUserConfig = { ...DEFAULT_CONFIG };

  if (typeof record.collapseKey === "string") {
    const value = record.collapseKey.trim();
    if (isKeySpec(value)) config.collapseKey = value.toLowerCase() === "off" ? "off" : value;
  }
  if (typeof record.notesKey === "string") {
    const value = record.notesKey.trim();
    if (isNotesKey(value)) config.notesKey = value;
  }

  if (record.guidance && typeof record.guidance === "object" && !Array.isArray(record.guidance)) {
    const guidance = record.guidance as Record<string, unknown>;
    const parsed: GuidanceConfig = {};
    if (typeof guidance.description === "string" && guidance.description.trim()) {
      parsed.description = guidance.description;
    }
    if (typeof guidance.promptSnippet === "string" && guidance.promptSnippet.trim()) {
      parsed.promptSnippet = guidance.promptSnippet;
    }
    if (
      Array.isArray(guidance.promptGuidelines) &&
      guidance.promptGuidelines.length > 0 &&
      guidance.promptGuidelines.every((line) => typeof line === "string" && line.trim())
    ) {
      parsed.promptGuidelines = guidance.promptGuidelines as string[];
    }
    if (Object.keys(parsed).length > 0) config.guidance = parsed;
  }

  return { config, path };
}

/** True when `data` is the configured key: a printable character, or a key spec. */
export function matchesConfiguredKey(
  matchesKey: (data: string, key: KeyId) => boolean,
  data: string,
  key: string,
): boolean {
  if (key === "off") return false;
  if (key.length === 1) return data === key;
  return matchesKey(data, key as KeyId);
}
