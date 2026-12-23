import assert from "node:assert/strict";
import { test } from "node:test";
import { burn, BURNERS, runner } from "../src/burn.js";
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
  const echo = runner(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { signal });
  assert.deepEqual(await echo("hello"), { code: 0, output: "hello", errors: "" });

  const stop = new AbortController();
  const hang = runner(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { signal: stop.signal });
  const reply = hang("hello");
  setTimeout(() => stop.abort(), 100);
  assert.notEqual((await reply).code, 0);

  await assert.rejects(runner("no-such-agent", [], { signal })("hello"), { code: "ENOENT" });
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
