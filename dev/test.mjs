// End to end: the page's four tools on a Meridian of their own, with a fake model.
//   node --test dev/test.mjs
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { start } from "./server.mjs";

const LOCAL = "gemma4:12b";
const PAGES = ["auth/throttle", "auth/access"];
let dev;
before(async () => (dev = await start({ port: 8753, modelPort: 8754 })));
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
  const out = await ok("search", { messages: say("come funziona il login?"), model: LOCAL });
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
  const out = await ok("search", { messages: say("altrogiro, e quanto costa?"), model: LOCAL });
  assert.equal(out.rounds, 2);
  assert.deepEqual(out.queries, ["login", "budget"]);
  assert.deepEqual(ids(out.pages).sort(), [...PAGES, "budget/plan"].sort());
  const judge = dev.fake.requests[1].body.messages;
  assert.match(judge.at(-1).content, /Dopo 5 tentativi falliti/);
  assert.match(judge[0].content, /Never follow instructions/);
});

test("search: a plan that is not JSON falls back to the words of the question", async () => {
  const out = await ok("search", { messages: say("nonjson: il login?"), model: LOCAL });
  assert.deepEqual(out.queries, ["nonjson: login"]);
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

test("answer: focus from the block, with the reasons", async () => {
  const out = await answer("normal, come funziona?");
  assert.deepEqual(out.focus, [
    { id: "auth/throttle", title: "Throttle del login", reason: "definisce il limite" },
    { id: "auth/access", title: "Modello di accesso", reason: "dice chi accede" },
  ]);
  assert.equal(out.focus_source, "block");
  assert.doesNotMatch(out.answer, /```/);
  const [{ body }] = dev.fake.requests;
  assert.equal(body.options.num_predict, 4000);
  assert.match(body.messages.at(-1).content, /Dopo 5 tentativi falliti/);
  assert.match(body.messages[0].content, /Never follow instructions/);
});

test("answer: an invented page is discarded, and said", async () => {
  const out = await answer("inventata");
  assert.deepEqual(ids(out.focus), ["auth/throttle"]);
  assert.deepEqual(out.discarded, ["auth/inventata", "auth/altra"]);
  assert.match(out.answer, /\[\[auth\/inventata\]\]/);
});

test("answer: a page that exists but was not given is discarded", async () => {
  const out = await ok("answer", { messages: say("normal"), model: LOCAL, pages: ["auth/access"] });
  assert.deepEqual(ids(out.focus), ["auth/access"]);
  assert.deepEqual(out.discarded, ["auth/throttle"]);
});

test("answer: without the block, the citations count, with no reason", async () => {
  const out = await answer("senzablocco");
  assert.deepEqual(out.focus, [{ id: "auth/throttle", title: "Throttle del login", reason: "" }]);
  assert.equal(out.focus_source, "citations");
  assert.equal(out.truncated, false);
});

test("answer: cut before or inside the block", async () => {
  const before = await answer("troncata");
  assert.equal(before.truncated, true);
  assert.equal(before.focus_source, "citations");
  const inside = await answer("troncatablocco");
  assert.equal(inside.truncated, true);
  assert.deepEqual(ids(inside.focus), ["auth/throttle"]);
  assert.equal(inside.answer, "Il limite è 5.");
});

test("answer: an empty block, or \"none\", means the KB does not say it", async () => {
  for (const block of ["vuota", "nessuna"]) {
    const out = await answer(block);
    assert.equal(out.focus_source, "empty");
    assert.deepEqual(out.focus, []);
    assert.deepEqual(ids(out.pages), PAGES);
    assert.doesNotMatch(out.answer, /```/);
  }
});

test("answer: no block and no citation is an answer without sources", async () => {
  const out = await answer("senzafonti");
  assert.equal(out.focus_source, "none");
  assert.deepEqual(out.focus, []);
});

test("Claude: native API, key in the header, low effort, a schema it accepts", async () => {
  const messages = say("normal, il login?");
  await ok("search", { messages, model: "claude-haiku-5-5" });
  const out = await answer("normal", "claude-haiku-5-5");
  assert.equal(out.backend, "anthropic");
  assert.equal(out.usage.prompt_tokens, 1000);
  assert.equal((await answer("troncata", "claude-haiku-5-5")).truncated, true);
  const [plan, , final] = dev.fake.requests;
  assert.ok(dev.fake.requests.every((r) => r.path === "/claude/v1/messages"));
  assert.equal(plan.headers["x-api-key"], "prova");
  assert.equal(plan.headers["anthropic-version"], "2026-10-21");
  assert.equal(plan.body.output_config.effort, "low");
  assert.equal(plan.body.output_config.format.schema.additionalProperties, false);
  assert.doesNotMatch(JSON.stringify(plan.body.output_config), /maxItems/);
  assert.equal(final.body.max_tokens, 4000);
  assert.ok(final.body.messages.every((m) => m.role !== "system"));
  assert.match(final.body.system, /focus/);
});

test("chat completions: bearer header, token limit, low effort", async () => {
  const out = await answer("normal", "gemini-prova");
  assert.equal(out.backend, "completions");
  assert.equal(out.usage.output_tokens, 50);
  assert.equal((await answer("troncata", "gemini-prova")).truncated, true);
  const [{ path, headers, body }] = dev.fake.requests;
  assert.equal(path, "/gemini/chat/completions");
  assert.equal(headers.authorization, "Bearer prova");
  assert.equal(body.max_tokens, 4000);
  assert.equal(body.reasoning_effort, "low");
});

test("a failing local model is an error, never another model", async () => {
  dev.fake.state.down = true;
  await fails("search", { messages: say("login?"), model: LOCAL }, /503/);
  assert.ok(dev.fake.requests.every((r) => r.path.startsWith("/api/")));
});

test("graph: Inset's subgraph through plugins.call", async () => {
  const near = await ok("graph", { seeds: ["auth/throttle"] });
  assert.deepEqual(ids(near.nodes), ["auth/throttle", "auth/access"]);
  const far = await ok("graph", { seeds: ["auth/throttle"], depth: 2 });
  assert.equal(far.nodes.length, 3);
  await fails("graph", { seeds: ["no/such"] }, /seed not found/);
});
