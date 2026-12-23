# Sextant specification

Source: [requirement proposal](https://claude.ai/artifact/9ByRPAXPsr88goqcyyA1bZ#0c2df610-74ea), read on 2026-12-23. The parts marked **Verified** come from checks made on the same day against the documentation and source of Cartographer 0.33.0, the installed version, and the code of astrolabe 0.3.0, chatllm 0.2.0 and Inset 0.1.0. Astrolabe 0.4.0 contains the changes that were needed.

Sextant answers a question by reading the KB, cites the concepts it used and draws their subgraph. A sextant fixes your position: from a question, it works out where you are on the map.

The terms are defined in [GLOSSARY.md](../GLOSSARY.md), the decisions in [adr/](adr/).

## How the work is divided

Sextant searches the KB and answers; for the models and for the graph it uses two other plugins: [ADR 0004](adr/0004-search-and-answer-in-sextant.md).

| Plugin | Role |
|---|---|
| [astrolabe](https://github.com/elmassao/cartographer-astrolabe) | Talks to the models. Since 0.4.0 it accepts a timeout and a token cap for each call, reports the destination of each model and has the backends for Claude and chat completions |
| [Inset](https://github.com/GSilvestri92/cartographer-inset) | Computes the subgraph with `subgraph` ([contract](https://github.com/GSilvestri92/cartographer-inset/blob/main/docs/adr/0002-subgraph-contract.md)) |
| Sextant | Search, answer and focus; page with the answer and the graph, manual control of the nodes |

The search loop and the prompts come from [chatllm](https://github.com/elmassao/cartographer-chatllm), deprecated by its owner. We are contributors to astrolabe: changes go in with a PR approved by the owner, `elmassao`.

## Manifest

```yaml
schema: 2
name: sextant
version: 0.1.0
display_name: Sextant
description: Ask the KB; the answer cites its concepts and focuses the graph on them.
cartographer: ">=0.33.0"
depends:
  astrolabe: ">=0.4.0 <1.0.0"
  inset: ">=0.1.0 <1.0.0"
components:
  server:
    sdk: {scripts: 1}
    # Searches and reads the pages, as the caller. No net and no env: the models
    # are reached through astrolabe, under its own permissions and pin.
    permissions: {kb: read}
  atlas:
    sdk: {page: 1}
# settings: see below
```

Sextant asks only for `kb: read`, to search and read the pages as the user who asks the question. Models and keys are configured in astrolabe.

| Setting | Default | What it limits |
|---|---|---|
| `max_rounds` | 2 | Search rounds |
| `search_limit` | 6 | Results read from each search |
| `max_pages` | 6 | Pages given to the model |
| `max_context_chars` | 24,000 | Characters of pages given to the model |
| `history_turns` | 6 | Question-answer pairs sent as history |
| `num_ctx` | 16,384 | Context requested from Ollama |
| `search_timeout`, `search_max_tokens` | 90 s, 2,000 | Each model call in "search" |
| `answer_timeout`, `answer_max_tokens` | 270 s, 4,000 | The model call in "answer" |

The timeouts must stay below the pin's `call_timeout`, which covers the whole step.

## Models

| Destination | Provider | How it is reached |
|---|---|---|
| Local | Ollama, starting with `gemma4:12b` | `ollama.internal` |
| Cloud | Claude | Messages API, `api.anthropic.com` |
| Cloud | Gemini | Chat completions, `generativelanguage.googleapis.com/v1beta/openai` |

- **Local model.** `gemma4:12b` takes about 8 GB and should fit entirely in the 16 GB of the maintainer's graphics card. `gemma4:26b`, used by another project of the maintainer, is more accurate but takes about 19: it will be tried later, by changing a setting.
- **Claude** does not go through the OpenAI-compatible layer, which [Anthropic recommends only for testing and comparison](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk).
- **OpenAI** already works with astrolabe's `responses` backend, but is not among the v1 criteria. llama.cpp and LM Studio will be able to use the chat completions backend, with no guarantees in v1.
- **Gemini** requires a project with active billing: [the terms](https://ai.google.dev/gemini-api/terms) rule out using the texts to improve the products only in the paid services.
- `ollama.internal` must be mapped to `127.0.0.1` in the hosts file. The maintainer's computer has had the line since 2026-12-23.

**Destination.** The operator declares it, because the address is not enough: a local adapter can send the texts to an external service. A model not listed among the local ones is shown as cloud, so a configuration mistake warns too much and never too little. When it opens, the page chooses a local model. If there is none, the user chooses the model.

## The three steps

The page drives each question with three calls: [ADR 0002](adr/0002-three-steps-driven-by-the-page.md).

| Step | What it does | Model calls | Limit per model call | Limit of the step |
|---|---|---|---|---|
| Search | The model writes the searches, the script chooses the pages | 1 or 2 | 90 s | 5 min |
| Answer | Reads the chosen pages again, writes the answer and the focus | 1 | 270 s | 5 min |
| Graph | Asks Inset for the subgraph, with the focus as seeds | none | – | 60 s |

The 30 spare seconds in "answer" are for reading the pages again. The 90 seconds were not enough for the very first load of `gemma4:12b`, right after downloading it; the later ones took about 7 seconds. The maintainer's pin therefore uses `search_timeout: 140`, which with two calls stays within the 5 minutes.

The `call_timeout` applies per plugin and not per tool. The 60 seconds of the graph therefore come from Inset's pin, which acts as a cap when Sextant calls it.

v1 has only the mode the proposal called `context`: the model receives no tools. The `tools` mode will be reconsidered if the answers miss pages that the search does not find.

### Tools callable from the page

All registered with `atlas=True` and `writes=False`.

| Tool | Receives | Returns |
|---|---|---|
| `models` | Backend | Models of that backend, with their destination. Never the keys |
| `search` | Conversation (history and question), model | Ids and titles of the chosen pages, searches made, rounds, usage |
| `answer` | Conversation, model, ids of the pages | Answer, focus with the reasons, origin of the focus (`focus_source`), discarded citations, whether it is truncated, pages read, model, usage |
| `graph` | Seeds, depth, expanded hubs | The result of `subgraph` |

### Limits per question

- 24,000 characters of pages, about 10,000 tokens.
- 4,000 tokens written for the answer, reasoning included.
- The last 6 question-answer pairs as history. The page drops the oldest ones if the message exceeds 64 KiB.

## Focus

The model writes it in a block after the answer, one line per page with the reason: [ADR 0003](adr/0003-focus-in-a-final-block.md).

| The model | `focus_source` | Sextant |
|---|---|---|
| Lists in the block at least one page it was given | `block` | Uses those pages, with the reasons |
| Cites a page that does not exist, or that it was not given | – | Does not count it as a source and says so: "Cited, but not among the pages the model read". It does not say the page is invented: it may exist, and the model saw it only as a link. It stays in the text, but is not a link |
| Does not write the block, or the answer is truncated, but cites pages in the text | `citations` | Uses those citations, without a reason. If the answer is truncated, it says so |
| Writes an empty block, or one with only the word `none` | `empty` | "The KB does not say": no graph, and it shows the pages read |
| Does not write the block and cites nothing | `none` | Shows the answer with the notice "The model did not say which pages it used, or whether the KB has the answer", no graph |

The ids are checked before calling Inset, which rejects a seed that does not exist or an empty list.

## Requirements

1. **Focus chosen by the model.** The search results are not enough: the candidates may include pages unrelated to the question.
2. **Citations.** Every claim points to a concept. If the KB does not have the answer, Sextant says so and does not make one up.
3. **Read-only.** The model sees no tools. The text of the concepts is treated as data, not as an instruction.
4. **Visible destination.** The page always shows whether the chosen model is local or cloud. The KB's text goes to the cloud only if the user chooses a cloud model.
5. **Visible usage.** Every answer shows the tokens and the model calls.
6. **Manual control.** After the answer, nodes can be pinned or removed and the depth changed, without calling the model again. A pinned node becomes a seed. Removing a seed recomputes the graph; removing another node only hides it, and it can be put back. The graph starts at depth 1.
7. **One graph per answer.** Clicking an earlier answer brings its graph back. Focuses do not add up.

### Waiting

The interface is in English, like Inset's. The model answers in the language of the question.

- Rotating messages, always true and tied to the step:
  - **Search:** "Searching the KB…", "Choosing the pages to read…"
  - **Answer:** "Reading *title*…", "Answering with gemma4:12b, local…", "Other plugins are waiting for this to finish…"
  - **Graph:** "Drawing the graph around 2 pages…"
- The step, the seconds elapsed and the destination stay fixed next to the messages.
- The pages found appear as soon as "search" finishes.
- The answer appears all at once, without a fake typing effect.
- The graph already drawn stays usable. The actions that call the server wait for the step to finish.
- **"Stop waiting"** frees the page and says that the model carries on. To really stop it you have to leave the page, and the conversation is lost. See [Changes to the core](#changes-to-the-core).

### Errors

- A simple sentence with the step that failed, the original message that can be opened, and "Retry" for that step only. If the user has chosen another model in the meantime, the button names it with its destination. The question and the results already obtained stay.
- No automatic retry, and never a switch from local to cloud by itself.
- Ollama being off does not block the cloud. In astrolabe the list of models fails as a whole, so the page asks for it backend by backend, with a separate call each.

## Constraints accepted in v1

- **No streaming and no cancellation.** They require a change to the core.
- **One question at a time** for the whole instance. During a step the other plugins wait, and beyond their `call_timeout` they fail with `busy`.
- **No daily spending limit.** A read-only plugin has nowhere to keep a counter. The cap is set with the provider: $5 a month each, with keys dedicated to astrolabe. It therefore applies to all the plugins that use it.
- **Keys per instance**, read by astrolabe from Meridian's environment.
- **The conversation is lost** when changing KB or leaving the page.
- **No subscriptions in v1.** APIs are used.

For a sense of the costs: a question with 10,000 tokens read and 1,000 written costs about $0.03 with Claude Sonnet 5.6 and $0.0015 with Haiku 5.5, reasoning excluded (estimated from the [prices](https://platform.claude.com/docs/en/about-claude/pricing) of 2026-12-23).

**Verified** on Cartographer 0.33.0:

- A tool returns at most 1 MiB; a message from the page weighs at most 64 KiB.
- `plugins.call` works only if the dependency is pinned on the same KB. At most 4 nested calls and 50 in total per call from the page. Sextant nests 1.
- Starlark has no `try`: an error from the model makes the whole call fail.
- Waiting for the only slot for scripts uses up the `call_timeout`.
- Every `http.request` to a model must pass `timeout`: without it, it is interrupted after 30 seconds. The pin's `call_timeout` is at most 5 minutes.

Measurements of 2026-12-23, on an isolated Meridian 0.33.0 and a slow fake model:

| Response after | `timeout` | `call_timeout` | Outcome |
|---|---|---|---|
| 40 s | absent | 5m | Interrupted at 30 s |
| 20 s | 10 | 5m | Interrupted at 10 s |
| 45 s | 120 | 5m | Succeeded |
| 130 s | 280 | 5m | Succeeded |
| 40 s | 120 | 20s | Interrupted at 20 s |

A response after 260 seconds, with `timeout` 270 and `call_timeout` 5m, succeeded on 0.33.1.

## Changes to the core

To be proposed on [BeppeTemp/cartographer](https://github.com/BeppeTemp/cartographer), in two separate issues. v1 does not wait for them.

| Change | What 0.33.0 already has | What is missing | Effect in Sextant |
|---|---|---|---|
| Cancelling a call from the page | From reading the code, if the browser closes the request the interruption reaches the connection with the model. Not tried | A cancellation message on the page's port, in `pluginRelay.ts` | "Stop waiting" becomes "Stop" |
| Streaming | Nothing | `http.request` in chunks, the result in chunks from the server, more messages to the page | The text flows as it arrives, and the focus block is held back |

## Repository and installation

The plugin is in `plugin/` and not at the root, because Cartographer also includes in the digest the files it does not recognise: with the plugin at the root, every change to the documentation would require approving it again. In exchange, it is installed from the cloned folder and not from a git URL, which wants the manifest at the root.

```yaml
plugins_dir: <absolute path>
plugins:
  sextant:
    digest: <digest>
    kbs: [<your-kb>]
    atlas_page: true
    call_timeout: 5m
  inset:
    digest: <digest>
    kbs: [<your-kb>]
    atlas_page: true
    call_timeout: 60s
  astrolabe:
    digest: <digest>
    kbs: [<your-kb>]
    call_timeout: 5m
    allow_private_hosts: [ollama.internal]
    allow_insecure_http: true          # Ollama does not use https
    settings:
      models: "gemma4:12b"
      default_model: "gemma4:12b"
```

The three plugins must be pinned on the same KB. For Claude and Gemini, add to astrolabe's pin:

```yaml
    allow_hosts: [api.anthropic.com, generativelanguage.googleapis.com]
    settings:
      local_models: "gemma4:12b"         # every other model is shown as cloud
      anthropic_models: "claude-sonnet-5-6,claude-haiku-5-5"
      completions_models: "<Gemini model>"
```

The keys are in Meridian's environment: `ASTROLABE_ANTHROPIC_API_KEY` contains the key, `ASTROLABE_COMPLETIONS_AUTHORIZATION` the whole header, `Bearer <key>`.

`cartographer plugin vendor plugin --to <plugins_dir>` copies the plugin and prints the digest. Every update changes the digest and requires restarting Meridian. The code that draws the graph originates in Inset and is copied here, because each page loads only its own files.

## Acceptance criteria

Criterion 2 uses the maintainer's own KB.

1. `cartographer plugin validate plugin` passes.
2. On the question "come funziona il throttling del login?" ("how does the login throttling work?"), the focus contains `wedding/decision-locmem-throttle` and `wedding/access-model`, and no page from the KB's `risparmione` map.
3. It says it does not know when the KB does not contain the answer.
4. While Sextant waits for the model, the graph already drawn stays usable and the page warns that the other plugins are waiting.
5. It answers with a local model, with Claude and with Gemini, and you can switch between them without restarting.
6. If Inset fails the answer stays, and "Retry" repeats only the graph.
7. With Ollama off a cloud model can be chosen, and it never happens by itself.
8. Every row of the table in [Focus](#focus) behaves as described, with a fake model.

The question about the wedding tables becomes a valid test once a dedicated concept exists.

## To verify during development

Tried on 2026-12-23 on an isolated Meridian 0.33.1, with a fake model:

- `subgraph` called from another plugin works.
- A model response of 260 seconds reaches the port the page uses in the Atlas. The call was made from a script: the same wait is still to be tried in the browser.

Tried on the same day with `gemma4:12b` on a 16 GB card and the real KB:

- A question takes from 3 to 6 seconds with the model in memory, about 14 if it has to be loaded.
- The focus block is almost always there. The few times it is missing, the citations in the text are used.
- With the first version of the prompt, the questions without an answer often went wrong: missing block, pages listed anyway, placeholder copied as the reason. With the current prompt, 31 answers out of 31 gave `empty`, even in the middle of a conversation.
- The reasons almost always follow the language of the answer: once they came out in French. In a conversation in Italian it answers in Italian even to a question in English. Repeating the rule next to the question changes nothing.

Still to be tried:

- Whether the default `num_ctx` (16,384) is enough with a long history.
- How long the first load takes after restarting the computer.
- Whether Gemini's endpoint accepts `max_tokens` and `response_format`: its documentation does not say.
- Whether leaving the page really closes the connection with the model.

## Status

Version 0.1.0 is written and passes `plugin validate`. Astrolabe 0.4.0, the dependency that was missing, is on the `main` of its repository. The plugin has been installed on the maintainer's Meridian since 2026-12-23.

| Criterion | Status |
|---|---|
| 1, 4, 6, 7, 8 | Met with the fake model |
| 2, 3 | Met with `gemma4:12b` on the real KB |
| 5 | Met locally. Claude, Gemini and switching between the three work with the fake model; the real providers are still to be tried |
