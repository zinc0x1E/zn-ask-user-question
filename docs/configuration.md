# Configuration

The file is optional. With no config, every setting takes its default. The
package only ever reads it; it never creates, writes, or chmods the file.

```text
$XDG_CONFIG_HOME/zn-ask-user-question/config.json
# XDG_CONFIG_HOME unset, not absolute, or the file absent:
~/.config/zn-ask-user-question/config.json
```

A complete example:

```json
{
  "collapseKey": "alt+o",
  "notesKey": "n",
  "guidance": {
    "description": "Ask the user structured questions whenever requirements are ambiguous.",
    "promptSnippet": "Ask me before guessing on anything ambiguous",
    "promptGuidelines": [
      "Batch every clarifying question into one ask_user_question call.",
      "Put your recommended option first and suffix it with (Recommended)."
    ]
  }
}
```

## Settings

| Setting | Default | What it does |
|---|---|---|
| `collapseKey` | `"ctrl+]"` | Collapses the TUI questionnaire to one line. `"off"` disables it. |
| `notesKey` | `"n"` | Opens the note editor. A single character (any script) or a key spec such as `"ctrl+n"`. |
| `guidance.description` | built in | Replaces the tool description the model reads. No merging. |
| `guidance.promptSnippet` | built in | One-line entry in the system prompt. |
| `guidance.promptGuidelines` | built in | Usage bullets in the system prompt. |

`collapseKey` accepts Pi keybinding ids: zero or more of `ctrl`, `shift`,
`alt`, `super`, joined by `+`, then a character or a named key such as `enter`,
`tab`, `space`, `escape`, `pageup`, `f1`. `"off"` disables the shortcut.

`notesKey` accepts a single character, including non-Latin ones such as `т`, or
a key spec. It must not name a key the dialog already uses (`space`, `enter`,
`tab`, `escape`, the arrows).

`guidance` is read once, when the extension registers the tool. Changes take
effect on the next Pi restart.

## Invalid input

- Malformed JSON: a warning on stderr, then all defaults.
- Valid JSON that is not an object: silently all defaults.
- An individual value of the wrong type or an unusable key spec: silently that
  one default.

A typo never keeps the questionnaire offline.
