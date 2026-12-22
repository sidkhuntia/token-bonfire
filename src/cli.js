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
import { forgetCamper, loadCamper, Sharing, WORLD } from "./share.js";

const HELP = `Watch your AI tokens burn.

  bonfire                 light the fire at http://localhost:4242
  bonfire --demo          the same, with made-up agents
  bonfire join            the same, and add your count to the world fire
  bonfire join claude     run one agent and add its count to the world fire
  bonfire forget          remove yourself from the world fire
  bonfire claude          run Claude Code through the fire
  bonfire codex           run Codex through the fire (also: opencode, gemini)
  bonfire python app.py   run anything that uses an OpenAI, Anthropic or Google SDK

The world fire is at ${WORLD}. It gets token counts, agent names and
your country, and nothing else.

For everything else, put http://localhost:4242/to/ in front of its API address.
Set PORT to use another port.`;

const port = Number(process.env.PORT ?? 4242);
const base = `http://localhost:${port}`;

const countries = new Intl.DisplayNames("en", { type: "region" });

/** Joins the world fire. If it cannot be reached, the agent still runs. */
async function joinWorld(hearth) {
  const sharing = new Sharing(hearth, await loadCamper());
  try {
    const { name, country } = await sharing.join();
    const place = country === "XX" ? "somewhere on Earth" : countries.of(country);
    console.log(`You are ${name}, burning for ${place}. Watch at ${WORLD}`);
  } catch (error) {
    console.error(`Could not join the world fire: ${error.message} Carrying on without it.`);
    return null;
  }
  return sharing;
}

function light({ demo = false, share = false }) {
  const hearth = new Hearth();
  let sharing = null;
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
    await sharing?.leave();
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
  server.listen(port, "127.0.0.1", async () => {
    if (share) sharing = await joinWorld(hearth);
    console.log(`The fire is lit${demo ? " with made-up agents" : ""}. Watch it at ${base}`);
    if (demo) runDemo(hearth);
    else console.log("In another terminal, try: bonfire claude, bonfire codex, or bonfire <any command>");
  });
}

/** Runs one agent with its own private proxy, so nothing else has to be running. */
async function runForWorld(command, args) {
  const hearth = new Hearth();
  const server = createApp({ hearth });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const sharing = await joinWorld(hearth);
  launch(command, args, `http://localhost:${server.address().port}`, () => sharing?.leave());
}

async function run(command, args) {
  try {
    await fetch(base, { signal: AbortSignal.timeout(2_000) });
  } catch {
    console.error(`The fire isn't lit. Run bonfire in another terminal first, then try again.`);
    process.exit(1);
  }
  launch(command, args, base);
}

function launch(command, args, base, beforeExit = () => {}) {
  const wiring = connect(command, args, base, process.env);
  const child = spawn(command, wiring.args, { stdio: "inherit", env: { ...process.env, ...wiring.env } });
  // Ctrl+C belongs to the agent, not to this wrapper.
  process.on("SIGINT", () => {});
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  child.once("error", (error) => {
    console.error(error.code === "ENOENT" ? `Could not find ${command}. Is it installed?` : error.message);
    process.exit(127);
  });
  child.once("exit", async (code, signal) => {
    await beforeExit();
    process.exit(code ?? 128 + (constants.signals[signal] ?? 0));
  });
}

const [first, ...rest] = process.argv.slice(2);
if (!first || first === "--demo") light({ demo: first === "--demo" });
else if (first.startsWith("-") || first === "help") console.log(HELP);
else if (first === "join") rest.length > 0 ? runForWorld(rest[0], rest.slice(1)) : light({ share: true });
else if (first === "forget") {
  forgetCamper().then(
    (known) => console.log(known ? "Done. You are off the world fire." : "You were not on the world fire."),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
else run(first, rest);
