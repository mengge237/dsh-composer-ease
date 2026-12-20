---
description: "Pairing and completion for the DSH Web composer: brackets and quotes close themselves, a selection gets wrapped, and candidates come from the draft, the conversation, workspace files and language tables."
kind: "package-reference"
---

# dsh-composer-ease

English | [中文](README.zh.md)

## What it is

A plugin for the DSH Web composer. It pairs brackets and quotes as you type, wraps a selection when you type an opener, and opens a candidate popup drawn from the draft, the conversation, workspace files and language tables.

## Install

```bash
dsh plugin --profile web add "github:mengge237/dsh-composer-ease#main"
dsh web
```

The second line restarts the Web UI so the browser half enters the boot graph. Remove the plugin with `dsh plugin --profile web remove dsh-composer-ease`.

The desktop build has its own plugin manager and rejects `--profile desktop` in the CLI. While developing, the browser half is read from disk on every request, so a page refresh applies it; the server half needs a `dsh web` restart.

## Behaviour

| Action | Trigger | Result |
|---|---|---|
| Pair | `(` `[` `{` `"` `'`, and their full-width forms | the closer is inserted and the caret stays between the two characters; skipped after a path or identifier character, or when text already follows the caret |
| Wrap | typing an opener with text selected | the selection is enclosed, single line only |
| Step over | typing a closer where one already sits | inserted once |
| Delete a pair | backspace inside `()` | both characters are removed |
| Complete | two characters, or `Ctrl+Space` | popup with draft words, conversation words, workspace files, model ids, snippets, language tables |
| Accept | `Tab` or click | Enter remains the send key |
| Dismiss | `Esc`, `Left` `Right` `Home` `End` | the arrow keys only move the caret |
| Full-width input | `（` typed through an IME | stored as `(` |
| History search | press `Ctrl+R` in the composer | type to filter history; `↑` `↓` or `Ctrl+R` again moves the highlight, `Enter` or `Tab` fills the draft, `Esc` cancels; yields when another input-history plugin already owns the key |
| Prompt library | pick save-current-draft-as-prompt in the `/` menu | saved prompts show in the `/` menu (`提示词：<name>`), pick to insert; the same name overwrites |
| After-turn hint | a turn ends and the composer is empty | greys the next step from history or the step-based suggestion; `Tab` accepts, `Esc` dismisses |
| `@` mentions | type `@` | handed to the host official `@file` / `@session` menu; the plugin no longer layers its own candidates |

Ranking order: the draft first, then the conversation, then the language table you have been accepting candidates from.

## Settings

Settings, Plugins, then the row for this plugin. Nine controls:

| Control | Default | Effect |
|---|---|---|
| Quote mode | pair automatically | or mark an unbalanced quote instead of pairing |
| Candidate kinds | all on | restrict candidates to words, or turn all of them off |
| Full-width brackets | half-width | or keep the full-width form |
| Inline suggestion | off | show the best candidate as grey text instead of the popup |
| Dictionary fallback | on | consult the dictionary only when the draft has no candidates |
| Strict pairing | off | require quotes to be balanced in pairs |
| Signature hint | off | show a function signature after typing an opening parenthesis |
| Prompt variables | off | typing a semicolon offers the clipboard, today's date and the selection |
| Reset | none | restore all of the above |

## Data

The browser half is plain DOM and does not touch the host editor's data model. The server half exposes two read-only loopback routes (`/dsh-composer-ease/words` and `/dsh-composer-ease/symbols`) behind a loopback trust fence, and writes nothing to disk. Prompt history (up to 50 entries) and the prompt library (up to 60 entries) live only in browser localStorage and are never reported.

## Feedback

Open an issue at <https://github.com/mengge237/dsh-composer-ease/issues> with the DSH version and the profile you run.

## Development

```bash
npm run build      # fragments to lib/client.js
npm test           # offline suites, no network
npm run check:all  # structure, duplicates, budget, docs, privacy, prose, commit messages
```

Live run against a real host: `node test/real/matrix.mjs "<url with token>" 1 --verbose`.

## Known limits

Measured limits are listed in [docs/boundaries-and-implementation.md](docs/boundaries-and-implementation.md), including the full-width quote case on a new line.

## Sources and licenses

MIT, see [LICENSE](LICENSE). Borrowed data and algorithms are registered with commit and licence in [THIRD-PARTY.md](THIRD-PARTY.md).
