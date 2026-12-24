"use strict";

(() => {
  const $ = (id) => document.getElementById(id);
  const BACKENDS = ["ollama", "responses", "anthropic", "completions"];
  const PROVIDERS = { ollama: "Ollama", responses: "OpenAI Responses", anthropic: "Claude", completions: "chat completions" };
  const STEPS = { search: "1 of 3 · Search", answer: "2 of 3 · Answer", graph: "3 of 3 · Graph" };
  const FAILED = { search: "The KB search failed.", answer: "The model did not answer.", graph: "The graph could not be drawn." };
  const MAX_MESSAGES = 40; // server schema limit: earlier pairs plus the question
  const MAX_BYTES = 60 * 1024; // the Atlas refuses a message over 64 KiB

  const models = new Map(); // name -> {name, backend, destination, default}
  const downBackends = new Map(); // backend -> error message
  const turns = [];
  let active = null; // the turn whose graph is drawn
  let running = null; // {turn, step, destination, since, messages}: one at a time
  let selected = null; // id of the page in the card
  let hiddenTypes = new Set();

  const make = (name, parent, className = "", text = null) => {
    const node = document.createElement(name);
    if (className) node.className = className;
    if (text !== null) node.textContent = text;
    parent?.append(node);
    return node;
  };
  const button = (text, act, parent, className = "") => {
    const b = make("button", parent, className, text);
    b.addEventListener("click", act);
    return b;
  };
  const where = (destination) => (destination === "local" ? "local" : "cloud");
  const showDestination = (node, destination) => {
    node.hidden = !destination;
    node.className = `badge-destination ${destination || ""}`;
    node.textContent = destination ? where(destination) : "";
  };
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const current = () => models.get($("model").value);

  // A failure in plain words, with the original message one click away.
  function fillNotice(box, text, detail, className = "notice error") {
    box.className = className;
    box.hidden = false;
    box.replaceChildren();
    make("span", box, "", /\bbusy\b/i.test(detail || "") ? `${text} The server is busy with another plugin.` : text);
    const actions = make("span", box);
    if (detail) {
      const details = make("details", box);
      make("summary", details, "", "Original message");
      make("pre", details, "", detail);
    }
    return actions;
  }

  // --- models: one call per backend, so that one that is down hides no other ---

  async function loadModels(backend) {
    downBackends.delete(backend);
    showBackends();
    try {
      const found = await atlas.call("models", { backend });
      for (const m of found.models) models.set(m.name, m);
    } catch (error) {
      downBackends.set(backend, error.message);
    }
    showModels();
    showBackends();
  }

  function showModels() {
    const select = $("model");
    const all = [...models.values()];
    let chosen = select.value;
    if (!chosen) {
      // Only a local model is picked unasked. A cloud one is the user's choice.
      const local = all.filter((m) => m.destination === "local");
      chosen = (local.find((m) => m.default) || local[0])?.name || "";
    }
    select.replaceChildren();
    if (!chosen) make("option", select, "", "Choose a model").value = "";
    for (const destination of ["local", "cloud"]) {
      const some = all.filter((m) => m.destination === destination);
      if (!some.length) continue;
      const group = make("optgroup", select);
      group.label = destination === "local" ? "Local" : "Cloud";
      for (const m of some) make("option", group, "", m.name).value = m.name;
    }
    select.value = chosen;
    modelChanged();
  }

  function showBackends() {
    const box = $("models-notice");
    box.hidden = true;
    if (!downBackends.size) return;
    const names = [...downBackends.keys()];
    const text = `Models not available: ${names.map((b) => PROVIDERS[b]).join(", ")}.`;
    const detail = names.map((b) => `${PROVIDERS[b]}: ${downBackends.get(b)}`).join("\n");
    button("Retry", () => names.forEach(loadModels), fillNotice(box, text, detail));
  }

  function modelChanged() {
    showDestination($("destination"), current()?.destination);
    showBusy();
    for (const turn of turns) if (turn.error) drawTurn(turn); // "Retry" names the model
  }

  // --- the three steps ---------------------------------------------------------

  function messagesFor(turn) {
    const pairs = turns
      .slice(0, turns.indexOf(turn))
      .filter((t) => t.answer?.answer)
      .slice(-Math.floor((MAX_MESSAGES - 1) / 2))
      .map((t) => [
        { role: "user", content: t.question },
        { role: "assistant", content: t.answer.answer.slice(0, 20000) },
      ]);
    const question = { role: "user", content: turn.question };
    const size = () => new TextEncoder().encode(JSON.stringify([...pairs.flat(), question])).length;
    while (pairs.length && size() > MAX_BYTES) pairs.shift();
    return [...pairs.flat(), question];
  }

  // Runs one call to the server. Null when it failed or the user stopped waiting.
  async function run(turn, step, args, messages, onError) {
    const mine = { turn, step, messages, since: Date.now(), destination: step === "graph" ? null : turn.model.destination };
    running = mine;
    showProgress();
    showBusy();
    try {
      const result = await atlas.call(step, args);
      return running === mine ? result : null;
    } catch (error) {
      if (running === mine) onError({ step, message: error.message });
      return null;
    } finally {
      if (running === mine) {
        running = null;
        showProgress();
        showBusy();
      }
    }
  }

  const spend = (turn, usage) => {
    turn.usage.calls += usage.calls;
    turn.usage.read += usage.prompt_tokens;
    turn.usage.written += usage.output_tokens;
  };

  // Goes on from the first step that has no result yet: a retry repeats only what failed.
  async function advance(turn) {
    const failed = (error) => {
      turn.error = error;
      drawTurn(turn);
      follow(turn);
    };
    turn.error = null;
    drawTurn(turn);
    follow(turn);

    if (!turn.found) {
      const args = { messages: messagesFor(turn), model: turn.model.name };
      const found = await run(turn, "search", args, ["Searching the KB…", "Choosing the pages to read…"], failed);
      if (!found) return;
      turn.found = { ...found, model: turn.model };
      spend(turn, found.usage);
      drawTurn(turn);
      follow(turn);
    }

    if (!turn.answer) {
      const pages = turn.found.pages;
      const args = { messages: messagesFor(turn), model: turn.model.name, pages: pages.map((p) => p.id) };
      const answer = await run(turn, "answer", args, [
        ...pages.map((p) => `Reading ${p.title}…`),
        `Answering with ${turn.model.name}, ${where(turn.model.destination)}…`,
        "Other plugins are waiting for this to finish…",
      ], failed);
      if (!answer) return;
      turn.answer = answer;
      spend(turn, answer.usage);
      turn.graph.seeds = answer.focus.map(({ id, title }) => ({ id, title }));
      drawTurn(turn);
      follow(turn);
      if (!answer.focus.length) return activate(turn); // no focus, no graph
    }

    if (!turn.graph.result) await changeGraph(turn, {}, failed);
  }

  function retry(turn) {
    if (running) return;
    if (turn.error.step !== "graph") turn.model = current() || turn.model;
    if (turn.error.step === "answer" && /concept not found/i.test(turn.error.message || "")) turn.found = null;
    advance(turn);
  }

  function ask() {
    const question = $("question").value.trim();
    if (!question || running || !current()) return;
    $("question").value = "";
    $("welcome").hidden = true;
    const turn = {
      question,
      model: current(),
      found: null, // what search returned
      answer: null, // what answer returned
      error: null, // {step, message}
      usage: { calls: 0, read: 0, written: 0 },
      graph: { seeds: [], depth: 1, expand: [], removed: [], result: null },
      element: make("article", $("log"), "turn"),
    };
    turns.push(turn);
    advance(turn);
  }

  function stopWaiting() {
    if (!running) return;
    const { turn, step } = running;
    running = null;
    const byHand = step === "graph" && turn.graph.result;
    if (!byHand) turn.error = { step, stopped: true };
    showProgress();
    showBusy();
    drawTurn(turn);
  }

  // --- waiting -------------------------------------------------------------------

  function showProgress() {
    $("progress").hidden = !running;
    if (!running) return;
    const { step, since, messages, destination, turn } = running;
    const seconds = Math.floor((Date.now() - since) / 1000);
    $("progress-step").textContent = step === "graph" && turn.graph.result ? "Graph" : STEPS[step];
    $("progress-time").textContent = `${seconds} s`;
    showDestination($("progress-destination"), destination);
    const message = messages[Math.floor(seconds / 4) % messages.length];
    // Written only when it changes: a screen reader reads it each time.
    if ($("progress-message").textContent !== message) $("progress-message").textContent = message;
  }
  setInterval(() => running && showProgress(), 500);

  // What calls the server waits for the step to end. The drawn graph stays usable.
  function showBusy() {
    $("send").disabled = !!running || !current();
    $("reset").disabled = !!running;
    for (const b of document.querySelectorAll("[data-server]")) b.disabled = !!running;
    drawControls();
    drawCard();
  }
  const serverButton = (text, act, parent, className) => {
    const b = button(text, act, parent, className);
    b.dataset.server = "";
    b.disabled = !!running;
    return b;
  };

  // --- the conversation ------------------------------------------------------------

  function drawPages(title, pages, parent) {
    const box = make("div", parent, "pages", title);
    const list = make("ul", box);
    for (const { id, title: name, reason } of pages) {
      const item = make("li", list);
      make("span", item, "", name).title = id;
      if (reason) make("span", item, "reason", `: ${reason}`);
    }
  }

  // Keeps the last turn in sight as it grows, from its question down.
  function follow(turn) {
    if (turn === turns.at(-1)) $("log").scrollTop = turn.element.offsetTop - 12;
  }

  function drawTurn(turn) {
    const box = turn.element;
    box.replaceChildren();
    box.classList.toggle("active", turn === active);
    make("p", box, "question", turn.question);
    const { found, answer, error } = turn;

    if (answer) {
      const titles = new Map(answer.pages.map((p) => [p.id, p.title]));
      const body = make("div", box, "answer");
      body.append(renderMarkdown(answer.answer, (id) => titles.get(id), (id) => {
        activate(turn);
        select(id);
      }));
      const notes = [];
      if (answer.truncated) notes.push("The answer is cut off: the model reached its length limit.");
      if (answer.focus_source === "empty") notes.push("The KB does not say.");
      if (answer.focus_source === "none") notes.push("The model did not say which pages it used, or whether the KB has the answer.");
      if (answer.discarded.length) notes.push(`Cited, but not among the pages the model read: ${answer.discarded.join(", ")}.`);
      for (const note of notes) fillNotice(make("div", box), note, null, "notice");
      if (answer.focus.length) drawPages("Based on", answer.focus, box);
      else drawPages(answer.pages.length ? "Pages read" : "No pages found", answer.pages, box);
    } else if (found) {
      drawPages(found.pages.length ? "Pages found" : "No pages found", found.pages, box);
    }

    if (error) {
      const text = error.stopped
        ? error.step === "graph"
          ? "You stopped waiting for the graph."
          : "You stopped waiting, but the model is still running. To stop it, leave this page: the conversation will be lost."
        : FAILED[error.step];
      const model = current();
      const other = error.step !== "graph" && model && model.name !== turn.model.name;
      const label = other ? `Retry with ${model.name}, ${where(model.destination)}` : "Retry";
      serverButton(label, () => retry(turn), fillNotice(make("div", box), text, error.message));
    }

    if (turn.usage.calls) {
      const foot = make("div", box, "turn-foot");
      const { calls, read, written } = turn.usage;
      // A retry can answer with another model than the one that searched.
      const first = found?.model || turn.model;
      const used = answer && first.name !== turn.model.name ? [first, turn.model] : [first];
      const names = used.map((m) => m.name);
      const number = (n) => n.toLocaleString("en");
      make("span", foot, "", `${names.join(", then ")} · ${number(read)} tokens read, ${number(written)} written · ${count(calls, "model call", "model calls")}`);
      showDestination(make("span", foot), used.some((m) => m.destination !== "local") ? "cloud" : "local");
      if (turn.graph.result && turn !== active) button("Show its graph", () => activate(turn), foot);
    }
  }

  // --- the graph: one per answer -----------------------------------------------------

  const view = createGraph($("graph"), { onOpen: (n) => select(n.id), onToggle: (n) => toggleHub(n.id) });

  function activate(turn) {
    if (active === turn) return;
    const before = active;
    active = turn;
    selected = null;
    if (before) drawTurn(before);
    drawTurn(turn);
    $("graph-notice").hidden = true;
    drawGraph();
  }

  // The new settings are kept only once the server has answered with their graph.
  async function changeGraph(turn, change, failed = null) {
    if (running) return;
    const next = { ...turn.graph, ...change };
    $("graph-notice").hidden = true;
    if (next.seeds.length) {
      const args = { seeds: next.seeds.map((s) => s.id), depth: next.depth, expand: next.expand };
      const text = `Drawing the graph around ${count(next.seeds.length, "page", "pages")}…`;
      const byHand = ({ message }) => {
        if (turn !== active) return;
        const actions = fillNotice($("graph-notice"), "The graph could not be changed.", message);
        serverButton("Retry", () => changeGraph(turn, change), actions);
      };
      const result = await run(turn, "graph", args, [text], failed || byHand);
      if (!result) return;
      next.result = result;
    } else next.result = { nodes: [], edges: [], groups: 0, truncated: false };
    turn.graph = next;
    if (failed) activate(turn);
    drawTurn(turn);
    if (turn === active) drawGraph();
  }

  const nodeOf = (id) => active?.graph.result?.nodes.find((n) => n.id === id);
  const isSeed = (id) => !!active?.graph.seeds.some((s) => s.id === id);

  function pin(id) {
    const { seeds, removed } = active.graph;
    changeGraph(active, { seeds: [...seeds, { id, title: nodeOf(id).title }], removed: removed.filter((r) => r !== id) });
  }

  function unpin(id) {
    const seeds = active.graph.seeds.filter((s) => s.id !== id);
    changeGraph(active, { seeds, expand: seeds.length ? active.graph.expand : [] });
  }

  function toggleHub(id) {
    const { expand } = active.graph;
    changeGraph(active, { expand: expand.includes(id) ? expand.filter((e) => e !== id) : [...expand, id] });
  }

  // Taking a neighbour off the drawing needs no server.
  function setRemoved(removed) {
    active.graph.removed = removed;
    drawGraph();
  }

  // The answer without the removed nodes, its groups numbered again without gaps.
  function visible({ result, removed }) {
    const nodes = result.nodes.filter((n) => n.seed || !removed.includes(n.id));
    const kept = new Set(nodes.map((n) => n.id));
    const groups = [...new Set(nodes.map((n) => n.group))];
    return {
      nodes: nodes.map((n) => ({ ...n, group: groups.indexOf(n.group) })),
      edges: result.edges.filter((e) => kept.has(e.source) && kept.has(e.target)),
      groups: groups.length,
    };
  }

  function drawGraph() {
    const graph = active?.graph;
    const shown = graph?.result ? visible(graph) : { nodes: [], edges: [], groups: 0 };
    $("empty").hidden = shown.nodes.length > 0;
    $("empty").textContent = !active
      ? "The graph appears here, around the pages the answer is based on."
      : graph.result ? "No pages at the center of the graph." : "This answer has no graph.";
    $("legend").hidden = $("fit").hidden = !shown.nodes.length;
    view.show(shown);
    view.hideTypes(hiddenTypes);
    if (selected && !shown.nodes.some((n) => n.id === selected)) selected = null;
    view.select(selected);
    drawLegend(shown.nodes);
    drawControls();
    drawCard();
    if (graph?.result?.truncated) {
      fillNotice($("graph-notice"), `Incomplete graph: only the ${graph.result.nodes.length} closest nodes are shown.`, null, "notice");
    }
  }

  function drawControls() {
    const graph = active?.graph;
    const off = !!running || !graph?.result;
    for (const b of document.querySelectorAll("[data-depth]")) {
      b.disabled = off || !graph.seeds.length;
      b.setAttribute("aria-pressed", String(Number(b.dataset.depth) === (graph?.depth || 1)));
    }
    $("seeds").replaceChildren();
    if (!graph?.result) return;
    for (const { id, title } of graph.seeds) {
      const item = make("li", $("seeds"));
      button(title, () => select(id), item, "name").title = id;
      const remove = button("×", () => unpin(id), item);
      remove.disabled = off;
      remove.setAttribute("aria-label", `Remove ${title}`);
    }
    if (graph.removed.length) {
      button(`Restore ${count(graph.removed.length, "node", "nodes")}`, () => setRemoved([]), make("li", $("seeds")));
    }
  }

  function drawLegend(nodes) {
    const counts = new Map();
    for (const n of nodes) counts.set(n.type, (counts.get(n.type) || 0) + 1);
    $("legend").replaceChildren(...[...counts.keys()].sort().map((type) => {
      const { slot, shape } = view.look(type);
      const label = make("label");
      const box = make("input", label);
      box.type = "checkbox";
      box.checked = !hiddenTypes.has(type);
      box.addEventListener("change", () => {
        if (box.checked) hiddenTypes.delete(type);
        else hiddenTypes.add(type);
        view.hideTypes(hiddenTypes);
      });
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "-12 -12 24 24");
      svg.setAttribute("class", `slot-${slot}`);
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", "mark");
      path.setAttribute("d", shape);
      svg.append(path);
      label.append(svg, `${type || "no type"} (${counts.get(type)})`);
      return label;
    }));
  }

  // --- the card of one page ------------------------------------------------------------

  function select(id) {
    selected = id;
    view.select(id);
    drawCard();
  }

  function drawCard() {
    $("card").hidden = !selected;
    if (!selected) return;
    const id = selected;
    const node = nodeOf(id);
    const page = active.answer.pages.find((p) => p.id === id);
    const reason = active.answer.focus.find((p) => p.id === id)?.reason;
    $("card-title").textContent = node?.title || page?.title || id;
    $("card-meta").textContent = [id, node?.type, node ? "" : "not in the graph"].filter(Boolean).join(" · ");
    $("card-reason").textContent = reason || "";
    $("card-actions").replaceChildren();
    if (!node) return;
    if (isSeed(id)) serverButton("Remove from center", () => unpin(id), $("card-actions"));
    else {
      serverButton("Pin to center", () => pin(id), $("card-actions"));
      button("Hide from graph", () => setRemoved([...active.graph.removed, id]), $("card-actions"));
    }
    if (node.hub && !node.seed) serverButton(node.expanded ? "Collapse" : "Expand", () => toggleHub(id), $("card-actions"));
  }

  // --- events --------------------------------------------------------------------------

  $("model").addEventListener("change", modelChanged);
  $("send").addEventListener("click", ask);
  $("question").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    ask();
  });
  $("stop").addEventListener("click", stopWaiting);
  $("reset").addEventListener("click", () => {
    for (const turn of turns) turn.element.remove();
    turns.length = 0;
    active = selected = null;
    $("graph-notice").hidden = true;
    $("welcome").hidden = false;
    drawGraph();
    $("question").focus();
  });
  $("fit").addEventListener("click", () => view.fit());
  $("card-close").addEventListener("click", () => select(null));
  for (const b of document.querySelectorAll("[data-depth]")) {
    b.addEventListener("click", () => changeGraph(active, { depth: Number(b.dataset.depth) }));
  }

  showModels();
  for (const backend of BACKENDS) loadModels(backend);
})();
