# Changelog

## [0.0.1] - 2026-12-08

Initial release.

- `ask_user_question`: 1–4 questions, 2–4 options each, descriptions, Markdown
  previews, multi-select, and an always-available free-form answer.
- Touch-first Pi Web card: 44px targets, 16px text fields, tap-to-preview,
  per-question notes, a global note, a Review tab, and partial submission.
- TUI questionnaire for the pi CLI: tabs, review, notes, multiline custom
  answers, Markdown previews, collapse, and configurable keys.
- Native select/input fallback for RPC/ACP hosts; the tool is removed from the
  model's list in non-interactive runs.
- Event contract: `zn:ask-user:prompt`, `zn:ask-user:blocked`,
  `zn:ask-user:answer`, `zn:ask-user:answer-result`.
- Optional configuration for keys and prompt guidance.
- MIT license.
