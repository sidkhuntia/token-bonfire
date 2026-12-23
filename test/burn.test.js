import assert from "node:assert/strict";
import { test } from "node:test";
import { burn, BURNERS, RATES, readRate, runner, withBallast } from "../src/burn.js";
import { Meter } from "../src/meter.js";

const signal = new AbortController().signal;

/** A fake agent that gives each reply in turn and burns ten tokens for the good ones. */
function fake(...replies) {
  const asked = [];
  let total = 0;
  const run = async (text) => {
    asked.push(text);
    const { code = 0, output = "", errors = "", tokens = 10 } = replies.shift();
    total += tokens;
    return { code, output, errors };
  };
  return { run, counted: () => total, asked, signal, retryMs: 0 };
}

test("keeps burning, story to story, until the limit is reached", async () => {
  const agent = fake({ output: "One. The fox ran." }, { output: "Two." }, { code: 1, output: "You've hit your limit · resets 5pm", tokens: 0 });
  const ending = await burn(agent);
  assert.equal(ending.reason, "limit");
  assert.equal(agent.asked.length, 3);
  assert.match(agent.asked[1], /"The fox ran\."$/);
});

test("gives up after three replies that burn nothing", async () => {
  const broken = { code: 1, errors: "not signed in", tokens: 0 };
  const agent = fake({ output: "Fine." }, broken, { tokens: 0 }, broken);
  const ending = await burn(agent);
  assert.equal(ending.reason, "error");
  assert.equal(agent.asked.length, 4);
});

test("a story that mentions a limit does not stop the fire", async () => {
  const stop = new AbortController();
  const agent = fake({ output: "The wizard hit his rate limit." });
  const ending = await burn({ ...agent, signal: stop.signal, log: () => stop.abort() });
  assert.equal(ending.reason, "stopped");
});

test("the agent reads its prompt from stdin, and aborting kills it", async () => {
  const echo = runner(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], {});
  assert.deepEqual(await echo("hello", signal), { code: 0, output: "hello", errors: "" });

  const stop = new AbortController();
  const hang = runner(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {});
  const reply = hang("hello", stop.signal);
  setTimeout(() => stop.abort(), 100);
  assert.notEqual((await reply).code, 0);

  await assert.rejects(runner("no-such-agent", [], {})("hello", signal), { code: "ENOENT" });
});

test("unattended agents get no tools", () => {
  assert.ok(BURNERS.claude([]).join(" ").includes("--safe-mode --tools  --strict-mcp-config"));
  assert.ok(BURNERS.codex(["--model", "x"]).join(" ").endsWith("--model x -"));
  assert.ok(BURNERS.codex([]).includes("read-only"));
});

test("counts a stream that arrives without a content type, as ChatGPT's does", () => {
  let usage = null;
  const meter = new Meter(undefined, (event) => (usage = event.usage ?? usage));
  meter.write('event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":100,"input_tokens_details":{"cached_tokens":60},"output_tokens":9}}}\n\n');
  meter.end();
  assert.deepEqual(usage, { input: 40, output: 9, cacheRead: 60, cacheWrite: 0 });
});

test("a rate runs that many agents at once, and one spent limit stops them all", async () => {
  let total = 0;
  let running = 0;
  let most = 0;
  let asked = 0;
  const run = async (text, stop) => {
    most = Math.max(most, ++running);
    const turn = ++asked;
    await new Promise((resolve) => setImmediate(resolve));
    if (turn > 6 && !stop.aborted) await new Promise((resolve) => stop.addEventListener("abort", resolve, { once: true }));
    running--;
    if (turn > 6) return { code: 1, output: "", errors: "" };
    if (turn === 6) return { code: 1, output: "You've hit your session limit", errors: "" };
    total += 10;
    return { code: 0, output: "Then.", errors: "" };
  };
  const ending = await burn({ run, counted: () => total, signal, lanes: 4 });
  assert.equal(ending.reason, "limit");
  assert.equal(most, 4);
  assert.equal(running, 0);
});

test("a rate limit that does not pass ends the fire after six tries", async () => {
  const limited = { code: 1, errors: "API Error: 429 rate_limit_error", tokens: 0 };
  const agent = fake(...Array(6).fill(limited));
  assert.equal((await burn(agent)).reason, "limit");
  assert.equal(agent.asked.length, 6);
});

test("reads the rate and leaves other options for the agent", () => {
  assert.deepEqual(readRate(["claude", "--rate", "max", "--model", "x"]), { rate: "max", rest: ["claude", "--model", "x"] });
  assert.equal(readRate(["--rate=xhigh"]).rate, "extra-high");
  assert.equal(readRate(["--rate", "Extra High"]).rate, "extra-high");
  assert.equal(readRate(["codex"]).rate, "medium");
  assert.throws(() => readRate(["--rate", "turbo"]), /Pick low/);
  assert.throws(() => readRate(["--rate"]));
});

test("ballast makes a prompt bigger and different every time", () => {
  assert.equal(withBallast("Go.", RATES.low.ballast), "Go.");
  const [one, two] = [withBallast("Go.", 1_000), withBallast("Go.", 1_000)];
  assert.ok(one.endsWith("Go.") && one.split(" ").length > 500 && one.split(" ").length < 600);
  assert.notEqual(one, two);
});
