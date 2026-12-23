"""Sextant: a question to the KB, in three calls the page makes in turn.

search and answer are cartographer-chatllm's, graph is Inset's subgraph, and the
models are astrolabe's. Nothing here reads the KB, the network or a key.
"""

BACKENDS = ["ollama", "responses", "anthropic", "completions"]


def models(params):
    # One backend per call: astrolabe fails the whole list when Ollama is down.
    out = plugins.call("astrolabe", "models", {"backend": params["backend"]})
    found = []
    for m in out["models"]:
        defaults = m.get("default_for") or []
        if m.get("available") == False or "embed" in m["name"] or defaults == ["embed"]:
            continue  # not there, or it cannot chat
        found.append({
            "name": m["name"],
            "backend": m["backend"],
            # Anything but an explicit "local" is cloud: warn too much, never too little.
            "destination": "local" if m.get("destination") == "local" else "cloud",
            "default": "chat" in defaults,
        })
    return {"models": found}


def search(params):
    return plugins.call("cartographer-chatllm", "search", params)


def answer(params):
    return plugins.call("cartographer-chatllm", "answer", params)


def graph(params):
    return plugins.call("inset", "subgraph", params)


IDS = {"type": "array", "items": {"type": "string", "minLength": 1}}

MESSAGES = {
    "type": "array",
    "minItems": 1,
    "description": "The conversation, oldest first; the last message is the question.",
    "items": {
        "type": "object",
        "properties": {
            "role": {"type": "string", "enum": ["user", "assistant"]},
            "content": {"type": "string"},
        },
        "required": ["role", "content"],
    },
}

# Required, so that the text never goes to a model nobody picked.
MODEL = {"type": "string", "minLength": 1, "description": "A model that the models tool lists."}

tool(
    "models",
    models,
    "The chat models of one backend, each with its destination (local or cloud).",
    params = {
        "type": "object",
        "properties": {"backend": {"type": "string", "enum": BACKENDS}},
        "required": ["backend"],
    },
    atlas = True,
)

tool(
    "search",
    search,
    "Step 1 of a question: the pages of this KB to read, with the searches run and the usage.",
    params = {
        "type": "object",
        "properties": {"messages": MESSAGES, "model": MODEL},
        "required": ["messages", "model"],
    },
    atlas = True,
)

tool(
    "answer",
    answer,
    "Step 2 of a question: the answer from the given pages, and its focus: the pages it rests on, each with a reason.",
    params = {
        "type": "object",
        "properties": {"messages": MESSAGES, "model": MODEL, "pages": IDS},
        "required": ["messages", "model", "pages"],
    },
    atlas = True,
)

tool(
    "graph",
    graph,
    "Step 3 of a question: the graph around the seeds, as Inset's subgraph returns it.",
    params = {
        "type": "object",
        "properties": {"seeds": IDS, "depth": {"type": "integer"}, "expand": IDS},
        "required": ["seeds"],
    },
    atlas = True,
)
