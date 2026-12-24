# Sextant searches and answers by itself, on astrolabe's models

Sextant has its own search loop: it writes the searches with the model, chooses and reads the pages, asks for the answer and derives the focus from it. Astrolabe talks to the models and Inset computes the subgraph. The search code and the prompts come from [chatllm](https://github.com/elmassao/cartographer-chatllm), which its owner [declared deprecated](https://github.com/elmassao/cartographer-chatllm/issues/1#issuecomment-7992018042) on 2026-12-23, inviting us to bring them here.

## Considered Options

- **Calling chatllm's exports.** This was the previous choice (ADR 0001, deleted: git keeps it), to avoid duplicating a loop maintained elsewhere. We dropped it because chatllm no longer receives features and the two exports we needed will not be added.
- **A fork of chatllm.** A fourth plugin to pin and maintain, used only by Sextant.
- **Sextant on its own, models included.** It would rewrite the providers' clients and would ask for network access and keys.

## Consequences

- Sextant asks for `kb: read`, because it now reads the pages itself. It asks for neither network access nor environment variables.
- The limits of the search and of the answer are Sextant settings.
- A question uses only the model chosen in the page. chatllm's `planner_model` and `answer_model` settings are not here: they would send the KB's text to a model the user did not choose.
- The three plugins must be pinned on the same KB.
- Whatever is missing in the access to the models is added in astrolabe, and in the subgraph in Inset, with a PR. Sextant declares in `depends` the first version that contains it.
- chatllm's MIT license notice is in `plugin/LICENSE-chatllm.txt` and travels with the plugin.
