---
description: "Pairing and completion for the DSH Web composer: brackets and quotes close themselves, a selection gets wrapped, and candidates come from your own draft and the conversation."
kind: "package-reference"
---

# dsh-composer-ease

English | [中文](README.zh.md)

## What it is

A DSH bundle plugin for the Web composer. You keep typing; the composer keeps the punctuation balanced and offers candidates drawn from what you are already writing.

## Why you may want it

- Typing `(` `[` `{` `"` inserts the closing character and leaves the caret inside, so you stop hand-counting brackets.
- Selecting a phrase and typing an opener wraps it: `(text)` costs one keystroke.
- Candidates come from the conversation and from your draft, so a long identifier you just typed is one Tab away instead of retyped.

## See it

![completion popup](docs/shots/01-completion.png)

![pairing](docs/shots/04-pairing.png)

A short recording lives in [docs/demo.gif](docs/demo.gif).

## Install

```bash
dsh plugin --profile web add https://github.com/mengge237/dsh-composer-ease
dsh web
```

The second line restarts the Web UI so the browser half enters the boot graph. Remove the plugin with `dsh plugin --profile web remove dsh-composer-ease`.

The desktop build ships its own plugin manager; `dsh plugin --profile desktop` is rejected by the CLI. While developing, the browser half is read from disk on every request (a page refresh is enough) and the server half needs a `dsh web` restart.

## What it does

| Action | Trigger | Behaviour |
|---|---|---|
| Pair | `(` `[` `{` `"` `'` and their full-width forms | caret lands between the pair; skipped after a path or identifier character, or when text already follows the caret |
| Wrap a selection | type an opener with text selected | `text` becomes `(text)`; single-line selections only |
| Step over | type a closer where one already sits | inserted once, not twice |
| Delete an empty pair | backspace inside `()` | both sides go |
| Complete | two characters, or `Ctrl+Space` | popup with draft words, workspace files, model ids, snippets and language tables |
| Accept | `Tab` or a click | Enter stays the send key |
| Dismiss | `Esc`, or `Left` `Right` `Home` `End` | the arrows only move the caret |
| Full-width input | `（` typed through an IME | stored as `(` |

Ranking follows the draft first, then the visible conversation, then the language table you have been accepting candidates from.

## Settings

Settings then Plugins then the row for this plugin holds nine controls:

| Control | Default | What it changes |
|---|---|---|
| Quote mode | pair automatically | or only mark an unbalanced quote |
| Candidate kinds | all on | restrict candidates to words, or turn everything off |
| Full-width brackets | half-width | or keep the full-width form |
| Inline suggestion | off | show the best candidate as grey text instead of the popup |
| Dictionary fallback | on | consult the dictionary only when the draft has nothing to offer |
| Strict pairing | off | require quotes to be balanced in pairs |
| Signature hint | off | show a function signature when you type an opening parenthesis; a text-editor habit, and this composer is mostly for instructions |
| Prompt variables | off | typing a semicolon offers the clipboard, today's date and the selection; the trigger is easy to miss, so it is opt-in |
| Reset | none | restore every control above |

## Data and privacy

The browser half is plain DOM and never touches the host editor's data model. The server half exposes two read-only loopback routes (`/dsh-composer-ease/words` and `/dsh-composer-ease/symbols`) behind a loopback trust fence and writes nothing to disk.

## Feedback

Bugs and ideas: <https://github.com/mengge237/dsh-composer-ease/issues>. Mention the DSH version and the profile you run.

## Development and tests

```bash
npm run build      # fragments to lib/client.js
npm test           # offline suites, no network
npm run check:all  # structure, duplicates, budget, docs, privacy, prose
```

A live run against a real host: `node test/real/matrix.mjs "<url with token>" 1 --verbose`.

## Boundaries

Measured limits (multiline wrapping, IME behaviour, insertion boundaries) are listed in [docs/boundaries-and-implementation.md](docs/boundaries-and-implementation.md).

## Sources and licenses

MIT. Data and algorithms borrowed from other open-source projects are registered with commit and licence in [THIRD-PARTY.md](THIRD-PARTY.md).
