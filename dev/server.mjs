// Starts a Meridian of its own, with a small KB, the four plugins and the fake model.
// Everything lives in a temporary folder: the real server, its config and its KBs are not touched.
//
//   node dev/server.mjs     then open the printed address, page "Sextant"
//   node dev/server.mjs --demo     the made-up bookshop of the README, with scripted answers
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startModel } from "./model.mjs";

const repos = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// A name that resolves to 127.0.0.1: a manifest accepts neither an address nor "localhost".
// Docker Desktop adds this one to the hosts file; SEXTANT_DEV_HOST names another.
const HOST = process.env.SEXTANT_DEV_HOST || "kubernetes.docker.internal";
const SOURCES = {
  astrolabe: "cartographer-astrolabe",
  "cartographer-chatllm": "cartographer-chatllm",
  inset: "cartographer-inset/plugin",
  sextant: "cartographer-sextant/plugin",
};
const PAGES = {
  "auth/throttle": ["Throttle del login", "Decision", "Dopo 5 tentativi falliti il login si ferma per 15 minuti. Vedi [[auth/access]]."],
  "auth/access": ["Modello di accesso", "Concept", "Ogni ospite accede al login con un codice. Vedi [[auth/throttle]] e [[auth/codes]]."],
  "auth/codes": ["Codici degli ospiti", "Concept", "I codici si stampano sugli inviti. Vedi [[auth/access]]."],
  "budget/plan": ["Piano di spesa", "Concept", "Il budget si rivede ogni mese."],
};

export async function start({ port = 8743, modelPort = 8744, demo = false } = {}) {
  const script = demo && JSON.parse(readFileSync(new URL("./demo.json", import.meta.url), "utf8"));
  const kb = demo ? "bookshop" : "prova";
  const pages = demo ? Object.fromEntries(script.pages.map((p) => [p.id, [p.title, p.type, p.body]])) : PAGES;
  const dir = mkdtempSync(join(tmpdir(), "sextant-dev-"));
  const run = (...args) => execFileSync("cartographer", args, { encoding: "utf8" });
  const config = join(dir, "server.yaml");
  const data = join(dir, "data");
  const store = join(dir, "plugins");
  mkdirSync(data);
  mkdirSync(store);
  const head = `http: "127.0.0.1:${port}"\ndata: ${JSON.stringify(data)}\nauth:\n  mode: "off"\n`;
  writeFileSync(config, head);
  run("kb", "create", kb, "--no-remote", "--data", data, "--config", config);
  for (const [id, [title, type, body]] of Object.entries(pages)) {
    const file = join(data, kb, "data", `${id}.md`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `---\ntitle: ${title}\ntype: ${type}\ndescription: ${title}.\nstatus: active\n---\n\n# ${title}\n\n${body}\n`);
  }

  const pins = {};
  for (const [name, source] of Object.entries(SOURCES)) {
    const copy = join(dir, "source", name);
    cpSync(join(repos, source), copy, { recursive: true, filter: (path) => !/[\\/](\.git|examples|docs)$/.test(path) });
    if (name === "astrolabe") {
      const manifest = join(copy, "cartographer-plugin.yaml");
      writeFileSync(manifest, readFileSync(manifest, "utf8").replaceAll("[ollama.internal, openai.internal]", `[${HOST}]`));
    }
    const out = run("plugin", "vendor", copy, "--to", store);
    pins[name] = /digest: *([0-9a-f]{64})/.exec(out)[1];
  }
  const model = `http://${HOST}:${modelPort}`;
  writeFileSync(config, `${head}plugins_dir: ${JSON.stringify(store)}
plugins:
  sextant: {digest: ${pins.sextant}, kbs: [${kb}], atlas_page: true, call_timeout: 5m}
  cartographer-chatllm: {digest: ${pins["cartographer-chatllm"]}, kbs: [${kb}], atlas_page: true, call_timeout: 5m}
  inset: {digest: ${pins.inset}, kbs: [${kb}], call_timeout: 60s}
  astrolabe:
    digest: ${pins.astrolabe}
    kbs: [${kb}]
    call_timeout: 5m
    allow_private_hosts: [${HOST}]
    allow_insecure_http: true
    settings:
      base_url: ${model}
      models: "gemma4:12b"
      local_models: "gemma4:12b"
      anthropic_base_url: ${model}/claude
      anthropic_models: "claude-haiku-5-5"
      completions_base_url: ${model}/gemini
      completions_models: "gemini-prova"
`);

  const fake = await startModel(modelPort, script?.answers);
  const env = { ...process.env, ASTROLABE_ANTHROPIC_API_KEY: "prova", ASTROLABE_COMPLETIONS_AUTHORIZATION: "Bearer prova" };
  const meridian = spawn("cartographer", ["serve", "--config", config, "--update-check=false"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  for (const stream of [meridian.stdout, meridian.stderr]) stream.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  // What the Atlas does for the page: {result} with the tool's text, or {error}.
  const call = async (plugin, tool, args) => {
    const r = await fetch(`${base}/api/ui/v1/plugins/${plugin}/call`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base, "X-Cartographer-Relay": "1" },
      body: JSON.stringify({ kb, tool, args }),
    });
    const text = await r.text();
    return r.ok ? JSON.parse(text) : { error: text };
  };
  const stop = async () => {
    fake.server.close();
    fake.server.closeAllConnections();
    if (meridian.exitCode === null) {
      const gone = new Promise((done) => meridian.once("exit", done));
      meridian.kill();
      await gone;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  for (let i = 0, ready = null; ; i++) {
    if (meridian.exitCode !== null || i > 40) {
      await stop();
      throw new Error(`Meridian did not start: ${JSON.stringify(ready)}\n${log}`);
    }
    // Ready once a plugin call goes through: the KB mounts a little after the port opens.
    ready = await call("sextant", "models", { backend: "responses" }).catch((e) => ({ error: e.message }));
    if (ready.result) break;
    await new Promise((done) => setTimeout(done, 200));
  }
  return { base, fake, call, stop, log: () => log };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dev = await start({ demo: process.argv.includes("--demo") });
  console.log(`${dev.base}/ui/   (Ctrl-C to stop)`);
  process.on("SIGINT", async () => {
    await dev.stop();
    process.exit();
  });
}
