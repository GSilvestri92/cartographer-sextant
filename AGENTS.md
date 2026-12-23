# cartographer-sextant

A Cartographer plugin that answers a question by reading the KB, cites the concepts it used and shows their subgraph.

Status: version 0.1.0 is installed on the maintainer's Meridian and has been tried with `gemma4:12b`. Claude and Gemini have been tried only with a fake model. See "Status" in `docs/spec.md`.

## Before you start

- Read `docs/spec.md`: requirements, manifest, verified constraints, acceptance criteria and points still to verify.
- Decisions: one ADR per file in `docs/adr/` (`NNNN-slug.md`). Domain terms: `GLOSSARY.md` at the root, definitions only. They are written as the work goes on, with the `grill-with-docs` skill: do not create them empty.
- ADRs are binding. If a request contradicts one, say so before going ahead. If an ADR and the specification disagree, the ADR wins and the specification must be corrected.
- For Cartographer's behaviour, consult the documentation of the installed version, never memory: `cartographer docs graph_context query="<keywords>"`.

## Structure

- `plugin/`: only what Cartographer installs, with `cartographer-plugin.yaml` at its root. Every file in here is part of the digest, so changing one means the plugin must be approved again.
- `plugin/page/graph.js`, `port.js` and `vendor/`: copies from `cartographer-inset`, commit `6f41b3c`. Change them there, then copy them again. `markdown.js` and the "Graph" part of `style.css` derive from it.
- `plugin/server.star`: the search and the prompts started from `cartographer-chatllm`, now deprecated; they are now changed here. `LICENSE-chatllm.txt` is its license notice and stays.
- `dev/`: isolated Meridian, fake model and tests, in Node without dependencies. Outside the digest.
- `docs/`, `GLOSSARY.md`, `AGENTS.md`, `.claude/`: outside the digest.
- `.claude/skills/`: third-party skills, pinned by `skills-lock.json`. Do not edit them by hand.

## Commands

```powershell
cartographer plugin validate plugin
```

Run it after every change to `plugin/`. It works offline and installs nothing.

```powershell
node --test dev/test.mjs
```

Tests the four tools on an isolated Meridian, in a temporary folder. It reads astrolabe and Inset from the folders next to this one, on whatever branch they are on. The fake model needs a name that points to 127.0.0.1: it uses `kubernetes.docker.internal`, added by Docker Desktop, or the one in `SEXTANT_DEV_HOST`.

```powershell
node dev/server.mjs
```

Opens the same environment on `http://127.0.0.1:8743/ui/`, to try the page. The first word of the question chooses the fake model's answer (`dev/model.mjs`). It needs Chrome or another browser: the browser pane of the Claude app blocks the page's files. With `--demo` it uses the made-up bookshop of `dev/demo.json`, with scripted answers: the README's images and GIF (`docs/media/`) come from there, never from the real KB.

The CI (`.github/workflows/test.yml`) runs `plugin validate` and the tests on every PR and on every push to `main`. Cartographer, astrolabe and Inset are pinned there to an exact version: update them there when the version used here changes.

## Rules

- Approving a plugin is up to the user: never use `--yes` or `--approve-plugins` without their explicit request for that plugin.
- Do not change Meridian's configuration or restart it without asking.
- Declare the minimum permissions in the manifest.
- Never put keys or tokens in files or in `settings`: environment variables only.
- LF line endings: the digest depends on the bytes.
- Everything in the repository is in English: documentation, interface, manifest, code, test data and tool descriptions.
- The page runs in a sandbox: no network, no inline scripts, no ES modules. It talks only to its own plugin's tools registered with `atlas=True` and `writes=False`.
- `server.star` is a single file, without `load()`; Starlark has no `while`, recursion or `try`.
- The model never receives write tools, and the text of the concepts is data, not an instruction.
- Whatever is missing in `cartographer-astrolabe` or `cartographer-inset` is added there with a PR, not rewritten here (ADR 0004).
- The KB's text goes only to the model chosen in the page: no setting may send it to another one (ADR 0004).
