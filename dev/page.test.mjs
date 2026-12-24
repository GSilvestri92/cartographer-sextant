// Tests of the page's scripts on a small imitation of the DOM: node --test dev/page.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = (name) => readFileSync(new URL(`../plugin/page/${name}`, import.meta.url), "utf8");

class El {
  constructor(name) {
    Object.assign(this, {
      name,
      children: [],
      attributes: {},
      on: {},
      dataset: {},
      style: {},
      className: "",
      value: "",
      title: "",
      label: "",
      type: "",
      checked: false,
      hidden: false,
      disabled: false,
      offsetTop: 0,
      scrollTop: 0,
      parentNode: null,
    });
  }
  get classList() {
    const self = this;
    return {
      contains(token) {
        return self.className.split(/\s+/).includes(token);
      },
      toggle(token, force) {
        const list = self.className ? self.className.split(/\s+/).filter(Boolean) : [];
        const has = list.includes(token);
        const on = force === undefined ? !has : Boolean(force);
        if (on && !has) list.push(token);
        else if (!on && has) list.splice(list.indexOf(token), 1);
        self.className = list.join(" ");
        return on;
      },
    };
  }
  append(...items) {
    for (const item of items) {
      if (item instanceof El && item.name === "#fragment") this.append(...item.children);
      else if (item !== "") {
        if (item instanceof El) item.parentNode = this;
        this.children.push(item);
      }
    }
  }
  replaceChildren(...items) {
    this.children = [];
    this.append(...items);
  }
  remove() {
    if (!this.parentNode) return;
    const i = this.parentNode.children.indexOf(this);
    if (i >= 0) this.parentNode.children.splice(i, 1);
    this.parentNode = null;
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  addEventListener(type, act) {
    this.on[type] = act;
  }
  focus() {}
  set textContent(text) {
    this.children = text === "" || text === null || text === undefined ? [] : [String(text)];
  }
  get textContent() {
    return this.children.map((c) => (c instanceof El ? c.textContent : c)).join("");
  }
  get html() {
    const inner = this.children.map((c) => (c instanceof El ? c.html : c)).join("");
    const attributes = Object.entries(this.attributes).map(([k, v]) => ` ${k}=${v}`).join("");
    return this.name === "#fragment" ? inner : `<${this.name}${attributes}>${inner}</${this.name}>`;
  }
  all(name) {
    return this.children.flatMap((c) => (c instanceof El ? [...(c.name === name ? [c] : []), ...c.all(name)] : []));
  }
}

const newDocument = () => {
  const byId = {};
  const depths = [1, 2, 3].map((d) => {
    const b = new El("button");
    b.dataset.depth = String(d);
    return b;
  });
  const walk = (el, match) => [
    ...(match(el) ? [el] : []),
    ...el.children.flatMap((c) => (c instanceof El ? walk(c, match) : [])),
  ];
  return {
    on: {},
    activeElement: null,
    getElementById: (id) => (byId[id] ??= new El(id)),
    createElement: (name) => new El(name),
    createElementNS: (_, name) => new El(name),
    createDocumentFragment: () => new El("#fragment"),
    querySelectorAll(selector) {
      if (selector === "[data-depth]") return depths;
      if (selector === "[data-server]") {
        return Object.values(byId).flatMap((root) => walk(root, (el) => el.dataset.server !== undefined));
      }
      return [];
    },
    addEventListener(type, act) {
      this.on[type] = act;
    },
  };
};

// --- Markdown ----------------------------------------------------------------

const renderMarkdown = vm.runInNewContext(`${source("markdown.js")};renderMarkdown`, { document: newDocument() });
const html = (text, titles = {}) => renderMarkdown(text, (id) => titles[id], () => {}).html;

test("markdown: a blank line does not restart a numbered list", () => {
  assert.equal(html("1. a\n\n2. b\n\nend"), "<ol><li>a</li><li>b</li></ol><p>end</p>");
});

test("markdown: ordered lists keep their start number", () => {
  assert.equal(html("1. a\n```\nx\n```\n2. b"), "<ol><li>a</li></ol><pre>x</pre><ol start=2><li>b</li></ol>");
  assert.equal(html("5. five\n6. six"), "<ol start=5><li>five</li><li>six</li></ol>");
});

test("markdown: lists nest by indentation, keep their kind and do not use marginLeft", () => {
  const nested = renderMarkdown("1. a\n   - x\n     more\n   - y\n2. b", () => null, () => {});
  assert.equal(nested.html, "<ol><li>a<ul><li>x more</li><li>y</li></ul></li><li>b</li></ol>");
  assert.ok(nested.all("li").every((li) => li.style.marginLeft === undefined));
  assert.equal(html("- a\n    - x\n  - y\n- b"), "<ul><li>a<ul><li>x</li></ul><ul><li>y</li></ul></li><li>b</li></ul>");
  assert.equal(html("- a\n1. b"), "<ul><li>a</li></ul><ol><li>b</li></ol>");
  assert.equal(html("- a\n\t1. x\n\t2. y\n- b"), "<ul><li>a<ol><li>x</li><li>y</li></ol></li><li>b</li></ul>");
});

test("markdown: tables support escaped bars in cells and in wiki links", () => {
  const opened = [];
  const frag = renderMarkdown(
    "| col | link |\n|---|---|\n| a \\| b | [[x/y\\|Name]] |",
    (id) => (id === "x/y" ? "Full title" : undefined),
    (id) => opened.push(id),
  );
  assert.deepEqual(frag.all("th").map((n) => n.textContent), ["col", "link"]);
  const cells = frag.all("td");
  assert.equal(cells.length, 2);
  assert.equal(cells[0].textContent, "a | b");
  const links = cells[1].all("button");
  assert.equal(links.length, 1);
  assert.equal(links[0].className, "link");
  assert.equal(links[0].textContent, "Name");
  assert.equal(links[0].title, "x/y");
  links[0].on.click();
  assert.deepEqual(opened, ["x/y"]);
});

test("markdown: wiki links are buttons only when given, and relative links stay plain spans", () => {
  const opened = [];
  const titles = { "auth/throttle": "Login throttle" };
  const frag = renderMarkdown(
    "See [[auth/throttle]], [[auth/throttle#sec|the limit]], [[auth/ghost]], [[auth/ghost|Ghost]] and [other](other.md).",
    (id) => titles[id],
    (id) => opened.push(id),
  );
  const buttons = frag.all("button");
  assert.deepEqual(buttons.map((b) => [b.className, b.textContent, b.title]), [
    ["link", "Login throttle", "auth/throttle"],
    ["link", "the limit", "auth/throttle"],
  ]);
  for (const b of buttons) b.on.click();
  assert.deepEqual(opened, ["auth/throttle", "auth/throttle"]);

  const discarded = frag.all("span").filter((s) => s.className === "discarded");
  assert.deepEqual(discarded.map((s) => [s.textContent, s.on.click]), [
    ["auth/ghost", undefined],
    ["Ghost", undefined],
  ]);
  assert.ok(discarded.every((s) => /not a source/i.test(s.title)));

  const outside = frag.all("span").filter((s) => s.className === "outside");
  assert.deepEqual(outside.map((s) => [s.textContent, s.title, s.on.click]), [
    ["other", "other.md", undefined],
  ]);
  assert.deepEqual(frag.all("a"), []);
});

test("markdown: raw HTML and javascript: links stay inert text", () => {
  const opened = [];
  const frag = renderMarkdown(
    "<script>alert(1)</script> <img src=x onerror=alert(1)> [click](javascript:alert(1))",
    () => null,
    (id) => opened.push(id),
  );
  assert.deepEqual(frag.all("script"), []);
  assert.deepEqual(frag.all("img"), []);
  assert.deepEqual(frag.all("a"), []);
  assert.deepEqual(frag.all("button"), []);
  const p = frag.children[0];
  assert.equal(p.name, "p");
  assert.equal(p.children[0], "<script>alert(1)</script> <img src=x onerror=alert(1)> ");
  const span = p.children[1];
  assert.equal(span.name, "span");
  assert.equal(span.className, "outside");
  assert.equal(span.textContent, "click");
  assert.equal(span.title, "javascript:alert(1)");
  assert.equal(span.on.click, undefined);
  assert.deepEqual(opened, []);
});

test("markdown: an address may hold parentheses", () => {
  const [span] = renderMarkdown("[x](http://e/a_(b)) end", () => null, () => {}).all("span");
  assert.equal(span.title, "http://e/a_(b)");
  assert.equal(html("[x](http://e/a_(b)) end"), "<p><span>x</span> end</p>");
});

test("markdown: unclosed delimiters take linear time", () => {
  for (const unit of ["[", "[[", "[[a", "[[a|", "[a](", "[a](b(", "**", "`a"]) {
    const start = performance.now();
    html(unit.repeat(65536 / unit.length));
    const ms = performance.now() - start;
    assert.ok(ms < 1000, `${unit}: ${Math.round(ms)} ms`);
  }
});

// --- Page (app.js) -----------------------------------------------------------

const settle = () => new Promise((resolve) => setImmediate(resolve));

const LOCAL_MODEL = { name: "gemma4:12b", backend: "ollama", destination: "local", default: true };
const CLOUD_MODEL = { name: "claude-haiku-5-5", backend: "anthropic", destination: "cloud", default: true };
const GEMINI_MODEL = { name: "gemini-test", backend: "completions", destination: "cloud", default: false };
const USAGE = { calls: 1, prompt_tokens: 100, output_tokens: 20 };

function openPage() {
  const calls = []; // {tool, args, resolve, reject, done}
  const graph = { shown: [], selected: [], hiddenTypes: [], fits: 0 };
  const document = newDocument();
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const context = vm.createContext({
    document,
    TextEncoder,
    setInterval: () => 0,
    atlas: { call: (tool, args) => new Promise((resolve, reject) => calls.push({ tool, args: clone(args), resolve, reject, done: false })) },
    createGraph: () => ({
      show: (data) => graph.shown.push(clone(data)),
      select: (id) => graph.selected.push(id),
      hideTypes: (set) => graph.hiddenTypes.push(new Set(set)),
      fit: () => graph.fits++,
      look: () => ({ slot: 1, shape: "" }),
    }),
  });
  vm.runInContext(source("markdown.js"), context);
  vm.runInContext(source("app.js"), context);
  const $ = document.getElementById;

  const nextCall = (tool) => {
    const c = calls.find((x) => !x.done && (!tool || x.tool === tool));
    assert.ok(c, `expected pending ${tool || "any"} call`);
    return c;
  };

  return {
    $,
    document,
    calls,
    graph,
    async resolve(call, value) {
      call.done = true;
      call.resolve(value);
      await settle();
    },
    async reject(call, error) {
      call.done = true;
      call.reject(error instanceof Error ? error : new Error(error));
      await settle();
    },
    async resolveModels(byBackend = { ollama: [LOCAL_MODEL] }) {
      const pending = calls.filter((c) => c.tool === "models" && !c.done);
      for (const c of pending) {
        c.done = true;
        const outcome = byBackend[c.args.backend] ?? [];
        if (outcome instanceof Error) c.reject(outcome);
        else c.resolve({ models: outcome });
      }
      await settle();
    },
    ask(question) {
      $("question").value = question;
      $("send").on.click();
    },
    chooseModel(name) {
      $("model").value = name;
      $("model").on.change();
    },
    nextCall,
    turns() {
      return $("log").all("article");
    },
    button(root, label) {
      const b = root.all("button").find((x) => (label instanceof RegExp ? label.test(x.textContent) : x.textContent === label));
      assert.ok(b, `button ${label} not found in ${root.textContent}`);
      return b;
    },
  };
}

test("a local model is chosen by itself and a cloud one never is", async () => {
  const withLocal = openPage();
  await withLocal.resolveModels({
    ollama: [
      { name: "llama3", backend: "ollama", destination: "local", default: false },
      LOCAL_MODEL,
    ],
    anthropic: [CLOUD_MODEL],
  });
  assert.equal(withLocal.$("model").value, LOCAL_MODEL.name);
  assert.equal(withLocal.$("destination").hidden, false);
  assert.equal(withLocal.$("destination").textContent, "local");
  assert.equal(withLocal.$("send").disabled, false);

  const cloudOnly = openPage();
  await cloudOnly.resolveModels({
    ollama: [],
    anthropic: [CLOUD_MODEL],
    completions: [GEMINI_MODEL],
  });
  assert.equal(cloudOnly.$("model").value, "");
  assert.equal(cloudOnly.$("destination").hidden, true);
  assert.equal(cloudOnly.$("send").disabled, true);
  const before = cloudOnly.calls.length;
  cloudOnly.ask("how does it work?");
  assert.equal(cloudOnly.calls.length, before);

  cloudOnly.chooseModel(CLOUD_MODEL.name);
  assert.equal(cloudOnly.$("destination").hidden, false);
  assert.equal(cloudOnly.$("destination").textContent, "cloud");
  assert.equal(cloudOnly.$("send").disabled, false);
  cloudOnly.ask("how does it work?");
  assert.equal(cloudOnly.nextCall("search").args.model, CLOUD_MODEL.name);
});

test("one backend down does not hide the others", async () => {
  const page = openPage();
  assert.deepEqual(
    page.calls.map((c) => [c.tool, c.args.backend]),
    [["models", "ollama"], ["models", "responses"], ["models", "anthropic"], ["models", "completions"]],
  );
  await page.resolveModels({
    ollama: new Error("connection refused"),
    anthropic: [CLOUD_MODEL],
    completions: [GEMINI_MODEL],
  });
  assert.equal(page.$("models-notice").hidden, false);
  assert.match(page.$("models-notice").textContent, /Ollama/);
  assert.match(page.$("models-notice").textContent, /connection refused/);
  assert.deepEqual(
    page.$("model").all("option").map((o) => o.value),
    ["", CLOUD_MODEL.name, GEMINI_MODEL.name],
  );
  assert.equal(page.$("model").value, "");

  page.button(page.$("models-notice"), "Retry").on.click();
  const retryCalls = page.calls.filter((c) => !c.done);
  assert.deepEqual(retryCalls.map((c) => [c.tool, c.args.backend]), [["models", "ollama"]]);
  await page.resolve(retryCalls[0], { models: [LOCAL_MODEL] });
  assert.equal(page.$("models-notice").hidden, true);
  assert.equal(page.$("model").value, LOCAL_MODEL.name);
});

test("Retry repeats only the failed step", async () => {
  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL], anthropic: [CLOUD_MODEL] });

  page.ask("how does throttling work?");
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "auth/throttle", title: "Login throttle" }],
    queries: ["throttle"],
    rounds: 1,
    usage: USAGE,
  });

  const answer1 = page.nextCall("answer");
  assert.deepEqual(answer1.args.pages, ["auth/throttle"]);
  await page.reject(answer1, "model timed out");

  const turn = page.turns()[0];
  assert.match(turn.textContent, /The model did not answer\./);
  assert.match(turn.textContent, /model timed out/);
  assert.match(turn.textContent, /Login throttle/);

  page.chooseModel(CLOUD_MODEL.name);
  page.button(turn, `Retry with ${CLOUD_MODEL.name}, cloud`).on.click();

  const answer2 = page.nextCall();
  assert.equal(answer2.tool, "answer");
  assert.equal(answer2.args.model, CLOUD_MODEL.name);
  assert.deepEqual(answer2.args.pages, ["auth/throttle"]);
  await page.resolve(answer2, {
    answer: "After 5 attempts it blocks [[auth/throttle]].",
    pages: [{ id: "auth/throttle", title: "Login throttle" }],
    focus: [{ id: "auth/throttle", title: "Login throttle", reason: "sets the limit" }],
    focus_source: "block",
    discarded: [],
    truncated: false,
    usage: USAGE,
  });

  const graph1 = page.nextCall();
  assert.equal(graph1.tool, "graph");
  assert.deepEqual(graph1.args.seeds, ["auth/throttle"]);
  await page.reject(graph1, "busy");

  assert.match(turn.textContent, /After 5 attempts it blocks/);
  assert.match(turn.textContent, /The graph could not be drawn\. The server is busy with another plugin\./);
  page.button(turn, "Retry").on.click();

  const graph2 = page.nextCall();
  assert.equal(graph2.tool, "graph");
  assert.deepEqual(graph2.args.seeds, ["auth/throttle"]);
  await page.resolve(graph2, {
    nodes: [{ id: "auth/throttle", title: "Login throttle", type: "Decision", group: 0, seed: true, distance: 0, degree: 1 }],
    edges: [],
    groups: 1,
    truncated: false,
  });

  assert.doesNotMatch(turn.textContent, /The graph could not be drawn/);
  assert.equal(page.graph.shown.at(-1).nodes.length, 1);
  assert.deepEqual(
    page.calls.filter((c) => c.tool !== "models").map((c) => c.tool),
    ["search", "answer", "answer", "graph", "graph"],
  );
});

test("Retry searches again when answer fails with concept not found", async () => {
  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL] });

  page.ask("where is the config?");
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "ops/deleted", title: "Deleted page" }],
    queries: ["config"],
    rounds: 1,
    usage: USAGE,
  });

  const answer1 = page.nextCall("answer");
  assert.deepEqual(answer1.args.pages, ["ops/deleted"]);
  await page.reject(answer1, "kb.call concept_read: concept not found: ops/deleted");

  const turn = page.turns()[0];
  assert.match(turn.textContent, /The model did not answer\./);
  assert.match(turn.textContent, /concept not found/);

  page.button(turn, "Retry").on.click();

  const search2 = page.nextCall();
  assert.equal(search2.tool, "search");
  await page.resolve(search2, {
    pages: [{ id: "ops/current", title: "Current config" }],
    queries: ["config"],
    rounds: 1,
    usage: USAGE,
  });

  const answer2 = page.nextCall();
  assert.equal(answer2.tool, "answer");
  assert.deepEqual(answer2.args.pages, ["ops/current"]);
  await page.resolve(answer2, {
    answer: "See [[ops/current]].",
    pages: [{ id: "ops/current", title: "Current config" }],
    focus: [{ id: "ops/current", title: "Current config", reason: "has the config" }],
    focus_source: "block",
    discarded: [],
    truncated: false,
    usage: USAGE,
  });

  const graph = page.nextCall();
  assert.equal(graph.tool, "graph");
  assert.deepEqual(graph.args.seeds, ["ops/current"]);
  assert.deepEqual(
    page.calls.filter((c) => c.tool !== "models").map((c) => c.tool),
    ["search", "answer", "search", "answer", "graph"],
  );
});

test("stop waiting ignores the late result", async () => {
  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL] });

  page.ask("slow question?");
  const search = page.nextCall("search");
  assert.equal(page.$("progress").hidden, false);

  page.$("stop").on.click();
  assert.equal(page.$("progress").hidden, true);
  const turn = page.turns()[0];
  assert.match(turn.textContent, /You stopped waiting, but the model is still running/);

  await page.resolve(search, {
    pages: [{ id: "a/late", title: "Late page" }],
    queries: ["slow"],
    rounds: 1,
    usage: USAGE,
  });
  assert.equal(page.calls.filter((c) => c.tool !== "models").length, 1);
  assert.doesNotMatch(turn.textContent, /Late page/);
  assert.match(turn.textContent, /You stopped waiting/);

  page.button(turn, "Retry").on.click();
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "a/1", title: "Alpha" }],
    queries: ["slow"],
    rounds: 1,
    usage: USAGE,
  });
  const answer = page.nextCall("answer");
  page.$("stop").on.click();
  await page.resolve(answer, {
    answer: "Late answer text",
    pages: [{ id: "a/1", title: "Alpha" }],
    focus: [{ id: "a/1", title: "Alpha", reason: "late" }],
    focus_source: "block",
    discarded: [],
    truncated: false,
    usage: USAGE,
  });
  assert.equal(page.calls.some((c) => c.tool === "graph"), false);
  assert.doesNotMatch(turn.textContent, /Late answer text/);
  assert.match(turn.textContent, /You stopped waiting/);
});

test("no focus means no graph call", async () => {
  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL] });

  page.ask("what is the secret recipe?");
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "a/1", title: "Alpha" }],
    queries: ["recipe"],
    rounds: 1,
    usage: USAGE,
  });
  await page.resolve(page.nextCall("answer"), {
    answer: "The KB does not cover recipes.",
    pages: [{ id: "a/1", title: "Alpha" }],
    focus: [],
    focus_source: "empty",
    discarded: [],
    truncated: false,
    usage: USAGE,
  });

  assert.equal(page.calls.some((c) => c.tool === "graph"), false);
  assert.match(page.turns()[0].textContent, /The KB does not say\./);
  assert.match(page.turns()[0].textContent, /Pages read/);
  assert.match(page.turns()[0].textContent, /Alpha/);
  assert.equal(page.$("empty").hidden, false);
  assert.equal(page.$("empty").textContent, "This answer has no graph.");
  assert.deepEqual(page.graph.shown.at(-1), { nodes: [], edges: [], groups: 0 });

  page.ask("another question?");
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "a/1", title: "Alpha" }],
    queries: ["another"],
    rounds: 1,
    usage: USAGE,
  });
  await page.resolve(page.nextCall("answer"), {
    answer: "Some answer without citations.",
    pages: [{ id: "a/1", title: "Alpha" }],
    focus: [],
    focus_source: "none",
    discarded: [],
    truncated: false,
    usage: USAGE,
  });

  assert.equal(page.calls.some((c) => c.tool === "graph"), false);
  assert.match(
    page.turns()[1].textContent,
    /The model did not say which pages it used, or whether the KB has the answer\./,
  );
});

test("history sends up to 40 messages and drops the oldest first", async () => {
  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL] });

  const finishTurn = async (q, a) => {
    page.ask(q);
    const search = page.nextCall("search");
    await page.resolve(search, { pages: [], queries: [q], rounds: 1, usage: USAGE });
    await page.resolve(page.nextCall("answer"), {
      answer: a,
      pages: [],
      focus: [],
      focus_source: "empty",
      discarded: [],
      truncated: false,
      usage: USAGE,
    });
    return search.args.messages;
  };

  for (let i = 1; i <= 10; i++) await finishTurn(`Q${i}`, `A${i}`);

  const at11 = await finishTurn("Q11", "A11");
  assert.equal(at11.length, 21);
  assert.deepEqual(at11[0], { role: "user", content: "Q1" });
  assert.deepEqual(at11.at(-1), { role: "user", content: "Q11" });

  for (let i = 12; i <= 21; i++) await finishTurn(`Q${i}`, `A${i}`);
  const at22 = await finishTurn("Q22", "A22");
  assert.ok(at22.length <= 40);
  assert.equal(at22.length, 39);
  assert.deepEqual(at22[0], { role: "user", content: "Q3" });
  assert.deepEqual(at22[1], { role: "assistant", content: "A3" });
  assert.deepEqual(at22.at(-3), { role: "user", content: "Q21" });
  assert.deepEqual(at22.at(-2), { role: "assistant", content: "A21" });
  assert.deepEqual(at22.at(-1), { role: "user", content: "Q22" });
});

test("history drops oldest pairs to stay within MAX_BYTES", async () => {
  const finishTurn = async (page, q, a) => {
    page.ask(q);
    const search = page.nextCall("search");
    await page.resolve(search, { pages: [], queries: [q], rounds: 1, usage: USAGE });
    await page.resolve(page.nextCall("answer"), {
      answer: a,
      pages: [],
      focus: [],
      focus_source: "empty",
      discarded: [],
      truncated: false,
      usage: USAGE,
    });
    return search.args.messages;
  };

  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL] });
  for (let i = 1; i <= 5; i++) await finishTurn(page, `Q${i}`, `${i}:` + "a".repeat(18000));
  const messages = await finishTurn(page, "Q6", "A6");
  const bytes = new TextEncoder().encode(JSON.stringify(messages)).length;
  assert.ok(bytes <= 60 * 1024, `expected <= 60 KiB, got ${bytes}`);
  assert.deepEqual(
    messages.map((m) => m.content.slice(0, 2)),
    ["Q3", "3:", "Q4", "4:", "Q5", "5:", "Q6"],
  );

  // Multibyte UTF-8 characters are counted by bytes, not characters: 10,000 "€" is 30,000 bytes.
  const page2 = openPage();
  await page2.resolveModels({ ollama: [LOCAL_MODEL] });
  for (let i = 1; i <= 3; i++) await finishTurn(page2, `U${i}`, `${i}:` + "€".repeat(10000));
  const utf8 = await finishTurn(page2, "U4", "done");
  const utf8Bytes = new TextEncoder().encode(JSON.stringify(utf8)).length;
  assert.ok(utf8Bytes <= 60 * 1024, `expected <= 60 KiB, got ${utf8Bytes}`);
  assert.deepEqual(
    utf8.map((m) => m.content.slice(0, 2)),
    ["U2", "2:", "U3", "3:", "U4"],
  );
});

test("an answer with discarded citations or truncation shows its notice", async () => {
  const page = openPage();
  await page.resolveModels({ ollama: [LOCAL_MODEL] });

  page.ask("first question?");
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "auth/throttle", title: "Login throttle" }],
    queries: ["throttle"],
    rounds: 1,
    usage: USAGE,
  });
  await page.resolve(page.nextCall("answer"), {
    answer: "See [[auth/throttle]] and [[auth/invented]].",
    pages: [{ id: "auth/throttle", title: "Login throttle" }],
    focus: [{ id: "auth/throttle", title: "Login throttle", reason: "sets the limit" }],
    focus_source: "block",
    discarded: ["auth/invented"],
    truncated: false,
    usage: USAGE,
  });
  await page.resolve(page.nextCall("graph"), {
    nodes: [{ id: "auth/throttle", title: "Login throttle", type: "Decision", group: 0, seed: true, distance: 0, degree: 1 }],
    edges: [],
    groups: 1,
    truncated: false,
  });

  const turn1 = page.turns()[0];
  assert.match(turn1.textContent, /Cited, but not among the pages the model read: auth\/invented\./);
  assert.doesNotMatch(turn1.textContent, /The answer is cut off/);
  assert.equal(turn1.all("button").some((b) => b.className === "link" && b.textContent === "Login throttle"), true);
  assert.equal(turn1.all("span").some((s) => s.className === "discarded" && s.textContent === "auth/invented"), true);

  page.ask("second question?");
  await page.resolve(page.nextCall("search"), {
    pages: [{ id: "auth/throttle", title: "Login throttle" }],
    queries: ["throttle"],
    rounds: 1,
    usage: USAGE,
  });
  await page.resolve(page.nextCall("answer"), {
    answer: "Cut off mid-sentence about [[auth/throttle]]",
    pages: [{ id: "auth/throttle", title: "Login throttle" }],
    focus: [{ id: "auth/throttle", title: "Login throttle", reason: "" }],
    focus_source: "citations",
    discarded: [],
    truncated: true,
    usage: USAGE,
  });
  await page.resolve(page.nextCall("graph"), {
    nodes: [{ id: "auth/throttle", title: "Login throttle", type: "Decision", group: 0, seed: true, distance: 0, degree: 1 }],
    edges: [],
    groups: 1,
    truncated: false,
  });

  const turn2 = page.turns()[1];
  assert.match(turn2.textContent, /The answer is cut off: the model reached its length limit\./);
  assert.doesNotMatch(turn2.textContent, /Cited, but not among the pages the model read/);
});
