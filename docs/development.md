# Development

## Structure

| Path | What it holds |
|---|---|
| `plugin/` | Only what Cartographer installs, with the manifest at its root. All of it is in the digest |
| `plugin/server.star` | Search, answer and focus. The search and the prompts started from `cartographer-chatllm`, now deprecated, and are changed here. `LICENSE-chatllm.txt` is its notice and stays |
| `plugin/page/` | The page in the Atlas |
| `dev/` | Isolated Meridian, fake model and tests, in Node without dependencies |
| `docs/adr/` | One decision per file, `NNNN-slug.md`, written with the `grill-with-docs` skill. A decision that is replaced is deleted: git keeps it |
| `.claude/skills/` | Third-party skills, pinned by `skills-lock.json`. Do not edit them by hand |

## Files copied from Inset

`plugin/page/graph.js`, `port.js` and `vendor/` are copies from [`cartographer-inset`](https://github.com/GSilvestri92/cartographer-inset), version 0.1.2 (commit `d972d80`). Change them there, then copy them again and update this line. `markdown.js` and the "Graph" part of `style.css` derive from it: compare them at each copy.

## Tests

```powershell
node --test dev/page.test.mjs
```

The page's scripts on an imitation of the DOM. It needs only Node.

```powershell
node --test dev/test.mjs
```

The four tools on an isolated Meridian, in a temporary folder. It needs:

- `cartographer` on the PATH;
- astrolabe and Inset cloned next to this repository, read on whatever branch they are on;
- a name that points to `127.0.0.1`, because a manifest accepts neither an address nor `localhost`. The default is `kubernetes.docker.internal`, added by Docker Desktop; `SEXTANT_DEV_HOST` names another.

## Trying the page

```powershell
node dev/server.mjs
```

Opens the same environment on `http://127.0.0.1:8743/ui/`. The first word of the question chooses the fake model's answer (`dev/model.mjs`). Use Chrome or another browser: the browser pane of the Claude app blocks the page's files.

With `--demo` it uses the made-up bookshop of `dev/demo.json`, with scripted answers. The README's images and GIF (`docs/media/`) come from there, never from a real KB.

## CI

`.github/workflows/test.yml` runs `plugin validate` and the tests on every PR and on every push to `main`. Cartographer, astrolabe and Inset are pinned there to an exact version: update them when the version used here changes.
