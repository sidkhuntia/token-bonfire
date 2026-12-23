import { spawn } from "node:child_process";
import { setMaxListeners } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { lastLine, OPENERS, prompt } from "./furnace.js";

/**
 * How to run each agent once, unattended, with the prompt on stdin. Tools,
 * hooks, plugins, MCP servers and instruction files are switched off where the
 * agent allows it, so a loop nobody is watching can only write text.
 */
export const BURNERS = {
  claude: (extra) => ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", ...extra],
  codex: (extra) => ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", ...extra, "-"],
};

/**
 * How fast to burn: `lanes` agents writing at once, each prompt carrying about
 * `ballast` tokens of loose words.
 */
export const RATES = {
  low: { lanes: 1, ballast: 0 },
  medium: { lanes: 3, ballast: 5_000 },
  high: { lanes: 6, ballast: 20_000 },
  "extra-high": { lanes: 10, ballast: 50_000 },
  max: { lanes: 16, ballast: 100_000 },
};
export const DEFAULT_RATE = "medium";

/** Splits `--rate <level>` out of the command line, leaving the rest for the agent. */
export function readRate(args) {
  const rest = [...args];
  const at = rest.findIndex((arg) => arg === "--rate" || arg.startsWith("--rate="));
  let asked = DEFAULT_RATE;
  if (at >= 0) {
    const [flag, value] = rest.splice(at, rest[at] === "--rate" ? 2 : 1);
    asked = value ?? flag.slice("--rate=".length);
  }
  const name = asked.toLowerCase().replace(/^(x|extra[ _]?)high$/, "extra-high");
  if (!Object.hasOwn(RATES, name)) throw new Error(`There is no "${asked}" rate. Pick ${Object.keys(RATES).join(", ")}.`);
  return { rate: name, rest };
}

// Each of these costs about two tokens.
const WORDS = "ash bark birch coal dusk ember fern flint fox glow heron kindling lake lantern moss moth night owl pine rain reed river root smoke spark star stone tent thorn wind wolf wood".split(" ");

/** Fresh random words every time, so the provider cannot serve them from its cache. */
export function withBallast(text, tokens) {
  if (tokens <= 0) return text;
  const words = Array.from({ length: Math.round(tokens / 2) }, () => WORDS[Math.floor(Math.random() * WORDS.length)]);
  return `Below are loose words the campers shouted into the night. They mean nothing, so ignore them.\n\n${words.join(" ")}\n\n${text}`;
}

// A spent allowance ends the fire at once. A rate limit may pass, so it gets more tries.
const SPENT = /(usage|session|weekly|monthly|spend|hour|opus)[ _-]?limit|hit your (?!rate)(\w+ )?limit|quota|credit balance/i;
const SLOW_DOWN = /rate[ _-]?limit|too many requests|overloaded|\b429\b/i;
const MAX_FAILURES = 3;
const MAX_SLOW_DOWNS = 6;
const ROUND_MS = 15 * 60_000;
const KEPT_CHARS = 20_000;

/**
 * Keeps `lanes` agents writing one story after another until `signal` aborts or
 * the provider refuses. `run(text, signal)` resolves to { code, output, errors }.
 * `counted()` is the number of tokens burned so far, so a reply that burned
 * nothing counts as a failure.
 */
export async function burn({ run, counted, signal, lanes = 1, ballast = 0, log = () => {}, retryMs = 10_000 }) {
  const out = new AbortController();
  const either = AbortSignal.any([signal, out.signal]);
  // Every running agent listens for the same stop.
  setMaxListeners(0, either);
  let rounds = 0;
  let ending = { reason: "stopped" };

  const lane = async (number) => {
    let line = OPENERS[number % OPENERS.length];
    let failures = 0;
    while (!either.aborted) {
      const before = counted();
      const { code, output, errors } = await run(withBallast(prompt(line), ballast), either);
      if (either.aborted) return;
      const total = counted();
      if (code === 0 && total > before) {
        failures = 0;
        rounds++;
        log(`Story ${rounds} burned. ${total.toLocaleString("en")} tokens so far.`);
        line = lastLine(output) || OPENERS[rounds % OPENERS.length];
        continue;
      }
      const said = `${errors}\n${output}`.trim().slice(-600);
      if (SPENT.test(said)) {
        ending = { reason: "limit", message: said };
        return out.abort();
      }
      const slowed = SLOW_DOWN.test(said);
      if (++failures >= (slowed ? MAX_SLOW_DOWNS : MAX_FAILURES)) {
        // The other lanes carry on. The last one to give up says why.
        ending = { reason: slowed ? "limit" : "error", message: said || "The agent replied, but no tokens were counted." };
        return;
      }
      log(`That one did not burn. Trying again. ${said.split("\n").at(-1).slice(0, 160)}`.trim());
      await sleep(retryMs * failures, null, { signal: either }).catch(() => {});
    }
  };

  try {
    await Promise.all(Array.from({ length: lanes }, (_, number) => lane(number)));
  } catch (error) {
    out.abort();
    throw error;
  }
  return signal.aborted ? { reason: "stopped" } : ending;
}

/** Returns a function that runs the agent once. Aborting its `signal` kills it. */
export function runner(command, args, { env, cwd }) {
  return (text, signal) =>
    new Promise((resolve, reject) => {
      const child = spawn(command, args, { env, cwd, signal, timeout: ROUND_MS });
      let output = "";
      let errors = "";
      child.stdout.setEncoding("utf8").on("data", (piece) => (output = (output + piece).slice(-KEPT_CHARS)));
      child.stderr.setEncoding("utf8").on("data", (piece) => (errors = (errors + piece).slice(-KEPT_CHARS)));
      // Only a command that cannot start is fatal. A killed one still closes.
      child.on("error", (error) => error.code === "ENOENT" && reject(error));
      child.once("close", (code) => resolve({ code: code ?? 1, output, errors }));
      child.stdin.on("error", () => {});
      child.stdin.end(text);
    });
}
