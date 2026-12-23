<div align="center">

# 🧭 Sextant

**Ask your knowledge base. See where the answer comes from.**

A [Cartographer](https://github.com/BeppeTemp/cartographer) plugin that adds a chat to the Atlas: it answers from your KB,<br>cites the pages it used and draws the graph around them.

![Version 0.1.0](https://img.shields.io/badge/version-0.1.0-2370cd)
![Status: preview](https://img.shields.io/badge/status-preview-b35c00)
![Cartographer 0.33.0 or later](https://img.shields.io/badge/cartographer-%E2%89%A5%200.33.0-6a4ce2)
![KB access: read-only](https://img.shields.io/badge/KB%20access-read--only-008a17)
[![MIT license](https://img.shields.io/badge/license-MIT-666666)](LICENSE)

<img src="docs/media/demo.gif" width="880" alt="Sextant demo: a question gets an answer with two citations, and the graph of those two pages appears beside it. A second question replaces the graph, which is then widened to depth 2. Going back to the first answer brings its graph back.">

</div>

A *sextant* tells you where you are on the map. This one does the same for a question: it finds the pages that answer it and shows where they sit in your knowledge base.

> [!IMPORTANT]
> 🚧 **You can't install it yet.** Sextant needs astrolabe 0.4.0 ([pull request](https://github.com/elmassao/cartographer-astrolabe/pull/1)) and chatllm 0.3.0 ([proposal](https://github.com/elmassao/cartographer-chatllm/issues/1)), which are not released. So far it has been tested only with a fake model, not with real ones.

## 🎬 What the demo shows

1. 💬 **Ask.** *Can a customer be charged twice?* The page says which step it is on while you wait.
2. 📌 **Check the answer.** Each claim cites a page, and the list below says why each page matters.
3. 🕸️ **Look around.** The graph opens on the cited pages. *Checkout* wasn't cited, but it is right next to them.
4. 🔭 **Ask again, go deeper.** A new question gets its own graph, here widened to depth 2.
5. ⏪ **Go back.** Every answer keeps its graph.

The bookshop is made up and the answers are scripted. The page's interface is in Italian for now.

## ✨ Features

| | |
|---|---|
| 📌 **Answers with sources** | Citations open the page's card. Pages the model made up are discarded, and the answer says so. |
| 🎯 **Focus with reasons** | The model names the pages its answer rests on, and why. They become the center of the graph. |
| 🤷 **Says when it doesn't know** | If the KB doesn't have the answer, Sextant tells you and lists the pages it read. |
| 🏠 **Local or cloud, always visible** | A badge shows where the KB's text goes. Sextant never switches from a local model to a cloud one by itself. |
| 🕹️ **Graph under your control** | Pin or remove pages and change the depth without calling the model again. |
| 🔁 **Retry only what failed** | Search, answer and graph are separate steps, so an error doesn't lose the work already done. |
| 🧮 **Visible usage** | Every answer shows its tokens and model calls. |
| 🔒 **Read-only and sandboxed** | The plugin asks for no permission of its own, the model gets no tools, and the page has no network access. |

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/dark.png">
  <img src="docs/media/light.png" width="720" alt="Sextant with two answers in the chat and the graph of the second one at depth 2">
</picture>
</div>

## 🧩 How it works

Sextant joins three plugins and adds the page:

| Step | What happens | Who does it |
|---|---|---|
| 🔍 **Search** | The model writes the searches, and a script picks the pages. | [chatllm](https://github.com/elmassao/cartographer-chatllm) |
| ✍️ **Answer** | The model answers from those pages only and names its focus. | [chatllm](https://github.com/elmassao/cartographer-chatllm) |
| 🕸️ **Graph** | The pages around the focus are collected. No model involved. | [Inset](https://github.com/GSilvestri92/cartographer-inset) |

The models are reached through [astrolabe](https://github.com/elmassao/cartographer-astrolabe): Ollama on your machine, Claude, or Gemini. Keys stay in the server's environment, and Sextant never sees them.

## 📦 Install

Once the two releases above are out, you will need Cartographer 0.33.0 or later and access to the configuration of its server, Meridian.

1. **Copy the four plugins** to your plugins folder. For each one, the command prints its digest.

   ```sh
   cartographer plugin vendor <plugin-folder> --to <plugins_dir>
   ```

   For Sextant and Inset, `<plugin-folder>` is the `plugin` folder of the cloned repository.

2. **Approve them** by adding the digests to the Meridian configuration, all on the same KB:

   ```yaml
   plugins_dir: <absolute path>
   plugins:
     sextant:
       digest: <digest>
       kbs: [<your-kb>]
       atlas_page: true
       call_timeout: 5m
     cartographer-chatllm:
       digest: <digest>
       kbs: [<your-kb>]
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
       allow_insecure_http: true
       settings:
         models: "gemma4:12b"
         default_model: "gemma4:12b"
         local_models: "gemma4:12b"
   ```

   `ollama.internal` must point to the machine that runs Ollama, for example in your hosts file.

3. **Restart Meridian** and open Sextant in the Atlas.

Sextant has no settings. Models and keys, Claude and Gemini included, are configured in [astrolabe](https://github.com/elmassao/cartographer-astrolabe), and search limits in [chatllm](https://github.com/elmassao/cartographer-chatllm).

> [!NOTE]
> ⏱️ **One question at a time.** While a model is answering, the other plugins on the same server wait. The answer appears all at once, because Cartographer can't stream it yet.

## 🧑‍💻 Development

| Command | What it does |
|---|---|
| `cartographer plugin validate plugin` | Checks the plugin, offline. |
| `node --test dev/test.mjs` | Tests the four tools on a temporary server with a fake model. |
| `node dev/server.mjs` | Opens the page on that server, to try errors and odd answers. |
| `node dev/server.mjs --demo` | Same, with the bookshop of the demo. |

The last three need Node, Cartographer, a host name that points to `127.0.0.1` (Docker Desktop's by default, or your own in `SEXTANT_DEV_HOST`), and the repositories of astrolabe, chatllm and Inset cloned next to this one, at the versions above.

📚 The project documentation is in Italian: [specification](docs/spec.md), [decisions](docs/adr/), [glossary](GLOSSARY.md) and [rules for agents](AGENTS.md).

## 📄 License

[MIT](LICENSE). The files in `plugin/page/vendor/` are by Mike Bostock, under the [ISC license](plugin/page/vendor/LICENSE.txt). The skills in `.claude/skills/` come from [mattpocock/skills](https://github.com/mattpocock/skills) and keep that repository's license.
