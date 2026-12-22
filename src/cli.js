#!/usr/bin/env node
import { spawn } from "node:child_process";
import { constants, homedir } from "node:os";
import { join } from "node:path";
import { connect } from "./agents.js";
import { runDemo } from "./demo.js";
import { Furnace } from "./furnace.js";
import { Hearth } from "./hearth.js";
import { launchOpenCode } from "./opencode.js";
import { createApp } from "./server.js";

const HELP = `Watch your AI tokens burn.

  bonfire                 light the fire at http://localhost:4242
  bonfire --demo          the same, with made-up agents
  bonfire claude          run Claude Code through the fire
  bonfire codex           run Codex through the fire (also: opencode, gemini)
  bonfire python app.py   run anything that uses an OpenAI, Anthropic or Google SDK

For everything else, put http://localhost:4242/to/ in front of its API address.
Set PORT to use another port.`;

const port = Number(process.env.PORT ?? 4242);
const base = `http://localhost:${port}`;

function light({ demo }) {
  const hearth = new Hearth();
  const abort = new AbortController();
  let opencode = null;

  const startLoop = async () => {
    const { client, close } = await launchOpenCode(join(homedir(), ".token-bonfire"));
    const furnace = new Furnace(client, hearth);
    const lost = (error) => {
      if (abort.signal.aborted) return;
      furnace.stop({ reason: "error", message: error?.message ?? "OpenCode closed its event stream." });
      close();
      opencode = null;
    };
    (async () => {
      for await (const event of client.events(abort.signal)) furnace.handle(event);
    })().then(lost, lost);
    return { furnace, close, models: () => client.freeModels() };
  };
  // Started on first use. A failed start is forgotten so the next try can succeed.
  const loop = () =>
    (opencode ??= startLoop().catch((error) => {
      opencode = null;
      throw error;
    }));

  const shutdown = async (code = 0) => {
    abort.abort();
    (await opencode?.catch(() => null))?.close();
    process.exit(code);
  };
  process.on("SIGINT", () => shutdown());
  process.on("SIGTERM", () => shutdown());

  const server = createApp({ hearth, loop, demo });
  server.once("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is taken. Try PORT=${port + 1} bonfire.` : error.message);
    shutdown(1);
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`The fire is lit${demo ? " with made-up agents" : ""}. Watch it at ${base}`);
    if (demo) runDemo(hearth);
    else console.log("In another terminal, try: bonfire claude, bonfire codex, or bonfire <any command>");
  });
}

async function run(command, args) {
  try {
    await fetch(base, { signal: AbortSignal.timeout(2_000) });
  } catch {
    console.error(`The fire isn't lit. Run bonfire in another terminal first, then try again.`);
    process.exit(1);
  }
  const wiring = connect(command, args, base, process.env);
  const child = spawn(command, wiring.args, { stdio: "inherit", env: { ...process.env, ...wiring.env } });
  // Ctrl+C belongs to the agent, not to this wrapper.
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  child.once("error", (error) => {
    console.error(error.code === "ENOENT" ? `Could not find ${command}. Is it installed?` : error.message);
    process.exit(127);
  });
  child.once("exit", (code, signal) => process.exit(code ?? 128 + (constants.signals[signal] ?? 0)));
}

const [first, ...rest] = process.argv.slice(2);
if (!first || first === "--demo") light({ demo: first === "--demo" });
else if (first.startsWith("-")) console.log(HELP);
else run(first, rest);
