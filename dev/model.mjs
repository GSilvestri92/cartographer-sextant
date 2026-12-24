// A fake model behind three APIs: Ollama, Claude's Messages and chat completions.
// The question picks what it does, so that every row of "Focus" in docs/spec.md can be seen.
import { createServer } from "node:http";

const FOCUS = (...lines) => "\n\n```focus\n" + lines.join("\n") + (lines.length ? "\n" : "") + "```";
const A = "[[auth/throttle]]";
const B = "[[auth/access]]";

// The first word of the question chooses the answer; any other question gets "normal".
export const ANSWERS = {
  normal: { text: `After 5 attempts the login stops ${A}, and this holds for every **guest** ${B}.` + FOCUS(`${A}: sets the limit`, `${B}: says who has access`) },
  invented: { text: `The limit is 5 ${A}, as [[auth/invented]] explains.` + FOCUS(`${A}: sets the limit`, "[[auth/other]]: does not exist") },
  noblock: { text: `The limit is 5 ${A}.` },
  cut: { text: `The limit is 5 ${A} and then`, cut: true },
  cutblock: { text: `The limit is 5.\n\n\`\`\`focus\n${A}: sets the lim`, cut: true },
  empty: { text: `The KB does not say; the closest page is ${A}.` + FOCUS() },
  none: { text: `The KB does not say; the closest page is ${A}.` + FOCUS("none") },
  nosources: { text: "The limit is usually 5." },
  slow: { text: `The limit is 5 ${A}.` + FOCUS(`${A}: sets the limit`), wait: 12000 },
};

// script: [{question, queries, text}] of the demo; without it, ANSWERS.
export function startModel(port, script) {
  const requests = []; // {path, headers, body} of every call, for the tests
  const state = { down: false }; // down: Ollama answers 503

  function reply(system, messages, wantsJSON) {
    const last = messages.at(-1).content;
    if (script) {
      const asked = script.find((a) => last.endsWith(a.question) || last.includes(`Question: ${a.question}`)) || script[0];
      if (!wantsJSON) return { text: asked.text, wait: 3500 };
      return { text: JSON.stringify(system.includes("prepare searches") ? { queries: asked.queries } : { enough: true, queries: [] }), wait: 700 };
    }
    if (wantsJSON && system.includes("prepare searches")) {
      if (last.startsWith("nonjson")) return { text: "no idea" };
      if (last.startsWith("manypages")) return { text: JSON.stringify({ queries: ["shortfixture"] }) };
      if (last.startsWith("longpages")) return { text: JSON.stringify({ queries: ["longfixture"] }) };
      return { text: JSON.stringify({ queries: ["login"] }) };
    }
    if (wantsJSON && last.includes("Question: badjudge")) return { text: "no idea" };
    if (wantsJSON) return { text: JSON.stringify(last.includes("Question: anotherround") ? { enough: false, queries: ["login", "budget"] } : { enough: true, queries: [] }) };
    const question = last.split("Question: ").at(-1);
    return ANSWERS[question.split(/\W/)[0].toLowerCase()] || ANSWERS.normal;
  }

  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    const path = req.url;
    requests.push({ path, headers: req.headers, body });
    const send = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const system = (body?.messages || []).filter((m) => m.role === "system").map((m) => m.content).join("\n");

    if (path.startsWith("/api/") && state.down) return send(503, { error: "off" });
    if (path === "/api/tags") return send(200, { models: [{ name: "gemma4:12b" }, { name: "nomic-embed-text" }] });
    if (path === "/api/chat") {
      const r = reply(system, body.messages, !!body.format);
      await new Promise((done) => setTimeout(done, r.wait || 0));
      return send(200, { model: body.model, message: { role: "assistant", content: r.text }, done_reason: r.cut ? "length" : "stop", prompt_eval_count: 1000, eval_count: 50 });
    }
    if (path === "/claude/v1/messages") {
      const r = reply(body.system || "", body.messages, !!body.output_config?.format);
      return send(200, { model: body.model, content: [{ type: "thinking", thinking: "" }, { type: "text", text: r.text }], stop_reason: r.cut ? "max_tokens" : "end_turn", usage: { input_tokens: 1000, output_tokens: 50 } });
    }
    if (path === "/gemini/chat/completions") {
      const r = reply(system, body.messages, !!body.response_format);
      return send(200, { model: body.model, choices: [{ message: { role: "assistant", content: r.text }, finish_reason: r.cut ? "length" : "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 50 } });
    }
    send(404, { error: req.url });
  });
  return new Promise((ready) => server.listen(port, "127.0.0.1", () => ready({ server, requests, state })));
}
