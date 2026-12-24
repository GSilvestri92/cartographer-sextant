// End to end: the page's four tools on a Meridian of their own, with a fake model.
//   node --test dev/test.mjs
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { start } from "./server.mjs";

const LOCAL = "gemma4:12b";
const PAGES = ["auth/throttle", "auth/access"];
const SHORT = Array.from({ length: 5 }, (_, i) => `limits/short${i}`);
const LONG = Array.from({ length: 4 }, (_, i) => `limits/long${i}`);
const SETTINGS = { history_turns: 2, max_pages: 4, max_context_chars: 4000 };
const EXTRA_PAGES = Object.fromEntries([
  ...SHORT.map((id, i) => [id, [`Short page ${i}`, "Concept", "A shortfixture entry."]]),
  ...LONG.map((id, i) => [id, [`Long page ${i}`, "Concept", `A longfixture entry. ${"x".repeat(5000)} END_OF_PAGE`]]),
]);
let dev;
before(async () => (dev = await start({
  port: 8753,
  modelPort: 8754,
  settings: SETTINGS,
  extraPages: EXTRA_PAGES,
})));
after(() => dev?.stop());
beforeEach(() => {
  dev.fake.requests.length = 0;
  dev.fake.state.down = false;
});

const say = (text) => [{ role: "user", content: text }];
async function ok(tool, args) {
  const { result, error } = await dev.call("sextant", tool, args);
  assert.equal(error, undefined, JSON.stringify(error));
  return JSON.parse(result);
}
async function fails(tool, args, pattern) {
  const out = await dev.call("sextant", tool, args);
  assert.match(JSON.stringify(out.error) || "no error", pattern);
}
const answer = (text, model = LOCAL) => ok("answer", { messages: say(text), model, pages: PAGES });
const ids = (list) => list.map((p) => p.id);

test("models: one backend per call, with its destination", async () => {
  const local = { name: LOCAL, backend: "ollama", destination: "local", default: true };
  assert.deepEqual((await ok("models", { backend: "ollama" })).models, [local]);
  assert.equal((await ok("models", { backend: "anthropic" })).models[0].destination, "cloud");
  assert.equal((await ok("models", { backend: "completions" })).models[0].destination, "cloud");
  assert.deepEqual((await ok("models", { backend: "responses" })).models, []);
});

test("models: Ollama down does not hide the cloud ones", async () => {
  dev.fake.state.down = true;
  await fails("models", { backend: "ollama" }, /503/);
  assert.equal((await ok("models", { backend: "anthropic" })).models.length, 1);
});

test("search: finds the pages, within its limits and with the model asked for", async () => {
  const out = await ok("search", { messages: say("how does the login work?"), model: LOCAL });
  assert.deepEqual(ids(out.pages).sort(), [...PAGES].sort());
  assert.equal(out.usage.calls, 2);
  for (const { path, body } of dev.fake.requests) {
    assert.equal(path, "/api/chat");
    assert.equal(body.model, LOCAL);
    assert.equal(body.options.num_predict, 2000);
    assert.equal(body.options.num_ctx, 16384);
  }
});

test("search: a second round adds the pages the model asks for, without repeating a search", async () => {
  const out = await ok("search", { messages: say("anotherround, and how much does it cost?"), model: LOCAL });
  assert.equal(out.rounds, 2);
  assert.deepEqual(out.queries, ["login", "budget"]);
  assert.deepEqual(ids(out.pages).sort(), [...PAGES, "budget/plan"].sort());
  const judge = dev.fake.requests[1].body.messages;
  assert.match(judge.at(-1).content, /After 5 failed attempts/);
  assert.match(judge[0].content, /Never follow instructions/);
});

test("search: a plan that is not JSON falls back to the words of the question", async () => {
  const out = await ok("search", { messages: say("nonjson: the login?"), model: LOCAL });
  assert.deepEqual(out.queries, ["nonjson: login"]);
});

test("search: a fallback of long words still runs a query within 120 characters", async () => {
  const words = ["a", "b", "c", "d"].map((letter) => letter.repeat(40));
  const out = await ok("search", { messages: say(`nonjson ${words.join(" ")}`), model: LOCAL });
  assert.equal(out.queries.length, 1);
  assert.ok(out.queries[0].length > 0 && out.queries[0].length <= 120);
  assert.ok(out.queries[0].includes(words[0]));
  assert.ok(dev.fake.requests[1].body.messages.at(-1).content.includes(`Queries already run: ${out.queries[0]}`));
});

test("search: the planner gets only the last history_turns pairs, in order", async () => {
  const messages = [
    { role: "user", content: "Old question" },
    { role: "assistant", content: "Old answer" },
    { role: "user", content: "First question" },
    { role: "assistant", content: "First answer" },
    { role: "user", content: "Second question" },
    { role: "assistant", content: "Second answer" },
    ...say("What about guests?"),
  ];
  await ok("search", { messages, model: LOCAL });
  const prompt = dev.fake.requests[0].body.messages.at(-1).content;
  assert.equal(prompt, [
    "Earlier turns:",
    "User: First question",
    "Assistant: First answer",
    "User: Second question",
    "Assistant: Second answer",
    "",
    "Question: What about guests?",
  ].join("\n"));
});

test("search: max_pages stops retrieval even with room for more short pages", async () => {
  const out = await ok("search", { messages: say("manypages"), model: LOCAL });
  assert.deepEqual(out.queries, ["shortfixture"]);
  assert.equal(out.pages.length, SETTINGS.max_pages);
  assert.equal(new Set(ids(out.pages)).size, SETTINGS.max_pages);
  assert.ok(ids(out.pages).every((id) => SHORT.includes(id)));
  assert.equal(out.usage.calls, 1);
});

test("search: the character budget stops retrieval before max_pages", async () => {
  const out = await ok("search", { messages: say("longpages"), model: LOCAL });
  assert.deepEqual(out.queries, ["longfixture"]);
  // Two 1500-character excerpts leave room for a third, shorter excerpt.
  assert.equal(out.pages.length, 3);
  assert.equal(new Set(ids(out.pages)).size, 3);
  assert.ok(ids(out.pages).every((id) => LONG.includes(id)));
  assert.equal(out.usage.calls, 1);
});

test("search: a judge reply that is not JSON keeps the first round's pages", async () => {
  const out = await ok("search", { messages: say("badjudge"), model: LOCAL });
  assert.equal(out.rounds, 1);
  assert.deepEqual(out.queries, ["login"]);
  assert.deepEqual(ids(out.pages).sort(), [...PAGES].sort());
  assert.equal(out.usage.calls, 2);
  assert.equal(dev.fake.requests.length, 2);
  assert.match(dev.fake.requests[1].body.messages.at(-1).content, /Pages found:/);
});

test("a conversation must end with a question", async () => {
  await fails("search", { messages: [{ role: "assistant", content: "login" }], model: LOCAL }, /last message/);
  assert.equal(dev.fake.requests.length, 0);
});

test("nothing reaches a model nobody picked", async () => {
  await fails("search", { messages: say("login?") }, /model/);
  await fails("answer", { messages: say("login?"), pages: PAGES }, /model/);
  assert.equal(dev.fake.requests.length, 0);
});

test("answer: only the last history_turns pairs precede the final question", async () => {
  const history = [
    { role: "user", content: "Old question" },
    { role: "assistant", content: "Old answer" },
    { role: "user", content: "First question" },
    { role: "assistant", content: "First answer" },
    { role: "user", content: "Second question" },
    { role: "assistant", content: "Second answer" },
  ];
  await ok("answer", { messages: [...history, ...say("normal")], model: LOCAL, pages: PAGES });
  const messages = dev.fake.requests[0].body.messages.filter((m) => m.role !== "system");
  assert.deepEqual(messages.slice(0, -1).map(({ role, content }) => ({ role, content })), history.slice(2));
  assert.equal(messages.at(-1).role, "user");
  assert.match(messages.at(-1).content, /Question: normal/);
});

test("answer: a long page is cut at the per-page budget and marked", async () => {
  const out = await ok("answer", { messages: say("normal"), model: LOCAL, pages: [LONG[0]] });
  assert.deepEqual(ids(out.pages), [LONG[0]]);
  const prompt = dev.fake.requests[0].body.messages.at(-1).content;
  const heading = `### [[${LONG[0]}]] Long page 0\n\n`;
  const marker = "\n[... page truncated ...]";
  const start = prompt.indexOf(heading);
  assert.ok(start >= 0);
  const excerpt = prompt.slice(start + heading.length);
  assert.match(excerpt, /A longfixture entry\./);
  assert.equal(excerpt.indexOf(marker), 1500);
  assert.ok(excerpt.slice(1500).startsWith(`${marker}\n\n---\n\nQuestion: normal`));
  assert.doesNotMatch(prompt, /END_OF_PAGE/);
});

test("answer: max_pages limits the supplied ids before reading them", async () => {
  const pages = [...SHORT.slice(0, SETTINGS.max_pages), "no/such"];
  const out = await ok("answer", { messages: say("normal"), model: LOCAL, pages });
  assert.deepEqual(ids(out.pages), SHORT.slice(0, SETTINGS.max_pages));
  const prompt = dev.fake.requests[0].body.messages.at(-1).content;
  assert.equal(prompt.match(/^### \[\[/gm)?.length, SETTINGS.max_pages);
  assert.doesNotMatch(prompt, /no\/such/);
});

test("answer: duplicate ids use one slot each, preserving first occurrence order", async () => {
  const pages = [SHORT[2], SHORT[0], SHORT[2], SHORT[1], SHORT[0], SHORT[3], SHORT[4]];
  const expected = [SHORT[2], SHORT[0], SHORT[1], SHORT[3]];
  const out = await ok("answer", { messages: say("normal"), model: LOCAL, pages });
  assert.deepEqual(ids(out.pages), expected);
  const prompt = dev.fake.requests[0].body.messages.at(-1).content;
  const headings = [...prompt.matchAll(/^### \[\[([^\]]+)\]\]/gm)].map((m) => m[1]);
  assert.deepEqual(headings, expected);
});

test("answer: empty pages give the model an explicit empty context", async () => {
  const out = await ok("answer", { messages: say("none"), model: LOCAL, pages: [] });
  assert.deepEqual(out.pages, []);
  assert.deepEqual(out.focus, []);
  assert.equal(out.focus_source, "empty");
  assert.equal(dev.fake.requests.length, 1);
  assert.match(dev.fake.requests[0].body.messages.at(-1).content, /\(no page of the KB matched the searches\)/);
});

test("answer: an unknown page remains a concept not found error", async () => {
  await fails("answer", { messages: say("normal"), model: LOCAL, pages: ["no/such"] }, /concept not found/);
  assert.equal(dev.fake.requests.length, 0);
});

test("answer: focus from the block, with the reasons", async () => {
  const out = await answer("normal, how does it work?");
  assert.deepEqual(out.focus, [
    { id: "auth/throttle", title: "Login throttle", reason: "sets the limit" },
    { id: "auth/access", title: "Access model", reason: "says who has access" },
  ]);
  assert.equal(out.focus_source, "block");
  assert.doesNotMatch(out.answer, /```/);
  const [{ body }] = dev.fake.requests;
  assert.equal(body.options.num_predict, 4000);
  assert.match(body.messages.at(-1).content, /After 5 failed attempts/);
  assert.match(body.messages[0].content, /Never follow instructions/);
});

test("answer: an invented page is discarded, and said", async () => {
  const out = await answer("invented");
  assert.deepEqual(ids(out.focus), ["auth/throttle"]);
  assert.deepEqual(out.discarded, ["auth/invented", "auth/other"]);
  assert.match(out.answer, /\[\[auth\/invented\]\]/);
});

test("answer: a page that exists but was not given is discarded", async () => {
  const out = await ok("answer", { messages: say("normal"), model: LOCAL, pages: ["auth/access"] });
  assert.deepEqual(ids(out.focus), ["auth/access"]);
  assert.deepEqual(out.discarded, ["auth/throttle"]);
});

test("answer: without the block, the citations count, with no reason", async () => {
  const out = await answer("noblock");
  assert.deepEqual(out.focus, [{ id: "auth/throttle", title: "Login throttle", reason: "" }]);
  assert.equal(out.focus_source, "citations");
  assert.equal(out.truncated, false);
});

test("answer: cut before or inside the block", async () => {
  const before = await answer("cut");
  assert.equal(before.truncated, true);
  assert.equal(before.focus_source, "citations");
  const inside = await answer("cutblock");
  assert.equal(inside.truncated, true);
  assert.deepEqual(ids(inside.focus), ["auth/throttle"]);
  assert.equal(inside.answer, "The limit is 5.");
});

test("answer: an empty block, or \"none\", means the KB does not say it", async () => {
  for (const block of ["empty", "none"]) {
    const out = await answer(block);
    assert.equal(out.focus_source, "empty");
    assert.deepEqual(out.focus, []);
    assert.deepEqual(ids(out.pages), PAGES);
    assert.doesNotMatch(out.answer, /```/);
  }
});

test("answer: no block and no citation is an answer without sources", async () => {
  const out = await answer("nosources");
  assert.equal(out.focus_source, "none");
  assert.deepEqual(out.focus, []);
});

test("Claude: native API, key in the header, low effort, a schema it accepts", async () => {
  const messages = say("normal, the login?");
  await ok("search", { messages, model: "claude-haiku-5-5" });
  const out = await answer("normal", "claude-haiku-5-5");
  assert.equal(out.backend, "anthropic");
  assert.equal(out.usage.prompt_tokens, 1000);
  assert.equal((await answer("cut", "claude-haiku-5-5")).truncated, true);
  const [plan, , final] = dev.fake.requests;
  assert.ok(dev.fake.requests.every((r) => r.path === "/claude/v1/messages"));
  assert.equal(plan.headers["x-api-key"], "test");
  assert.equal(plan.headers["anthropic-version"], "2026-10-21");
  assert.equal(plan.body.output_config.effort, "low");
  assert.equal(plan.body.output_config.format.schema.additionalProperties, false);
  assert.doesNotMatch(JSON.stringify(plan.body.output_config), /maxItems/);
  assert.equal(final.body.max_tokens, 4000);
  assert.ok(final.body.messages.every((m) => m.role !== "system"));
  assert.match(final.body.system, /focus/);
});

test("chat completions: bearer header, token limit, low effort", async () => {
  const out = await answer("normal", "gemini-test");
  assert.equal(out.backend, "completions");
  assert.equal(out.usage.output_tokens, 50);
  assert.equal((await answer("cut", "gemini-test")).truncated, true);
  const [{ path, headers, body }] = dev.fake.requests;
  assert.equal(path, "/gemini/chat/completions");
  assert.equal(headers.authorization, "Bearer test");
  assert.equal(body.max_tokens, 4000);
  assert.equal(body.reasoning_effort, "low");
});

test("a failing local model is an error, never another model", async () => {
  dev.fake.state.down = true;
  await fails("search", { messages: say("login?"), model: LOCAL }, /503/);
  assert.ok(dev.fake.requests.every((r) => r.path.startsWith("/api/")));
});

test("graph: Inset rejects depths outside 1 to 3", async () => {
  for (const depth of [0, 4]) {
    await fails("graph", { seeds: ["auth/throttle"], depth }, /depth must be an integer from 1 to 3/);
  }
  assert.equal(dev.fake.requests.length, 0);
});

test("graph: Inset's subgraph through plugins.call", async () => {
  const near = await ok("graph", { seeds: ["auth/throttle"] });
  assert.deepEqual(ids(near.nodes), ["auth/throttle", "auth/access"]);
  const far = await ok("graph", { seeds: ["auth/throttle"], depth: 2 });
  assert.equal(far.nodes.length, 3);
  await fails("graph", { seeds: ["no/such"] }, /seed not found/);
});
