import { spawn } from "node:child_process";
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

const LIMIT = /(usage|session|weekly|spend|rate)[ _-]?limit|hit your limit|limit reached|quota|credit balance|\b429\b/i;
const MAX_FAILURES = 3;
const ROUND_MS = 15 * 60_000;
const KEPT_CHARS = 20_000;

/**
 * Asks for one story after another until `signal` aborts or the provider refuses.
 * `run(text)` resolves to { code, output, errors }. `counted()` is the number of
 * tokens burned so far, so a reply that burned nothing counts as a failure.
 */
export async function burn({ run, counted, signal, log = () => {}, retryMs = 10_000 }) {
  let line = OPENERS[0];
  let rounds = 0;
  let failures = 0;
  while (!signal.aborted) {
    const before = counted();
    const { code, output, errors } = await run(prompt(line));
    if (signal.aborted) break;
    const total = counted();
    if (code === 0 && total > before) {
      failures = 0;
      rounds++;
      log(`Story ${rounds} burned. ${total.toLocaleString("en")} tokens so far.`);
      line = lastLine(output) || OPENERS[rounds % OPENERS.length];
      continue;
    }
    const said = `${errors}\n${output}`.trim().slice(-600);
    if (LIMIT.test(said)) return { reason: "limit", message: said };
    if (++failures >= MAX_FAILURES) return { reason: "error", message: said || "The agent replied, but no tokens were counted." };
    log("That one did not burn. Trying again.");
    await sleep(retryMs, null, { signal }).catch(() => {});
  }
  return { reason: "stopped" };
}

/** Runs the agent once. Aborting `signal` kills it. */
export function runner(command, args, { env, cwd, signal }) {
  return (text) =>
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
