import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { FakeOpenCode } from "./fake-opencode.js";
import { Furnace } from "../src/furnace.js";
import { Hearth } from "../src/hearth.js";
import { createApp, parseStart } from "../src/server.js";

function setup(t, fake = {}, options = {}) {
  const client = new FakeOpenCode({ delayMs: 1, wordsPerReply: 40, ...fake });
  const hearth = new Hearth();
  const furnace = new Furnace(client, hearth, { retryMs: 1, ...options });
  const abort = new AbortController();
  (async () => {
    for await (const event of client.events(abort.signal)) furnace.handle(event);
  })();
  t.after(() => {
    furnace.stop();
    abort.abort();
  });
  return { client, furnace, hearth };
}

async function untilOut(furnace) {
  while (furnace.burning) await once(furnace, "change");
}

test("loops until the budget is spent, then stops prompting", async (t) => {
  const { client, furnace, hearth } = setup(t);
  furnace.start({ models: ["a"], lanes: 2, budget: 3_000 });
  await untilOut(furnace);
  assert.equal(furnace.ending.reason, "budget");
  assert.ok(furnace.burned >= 3_000 && furnace.burned < 4_000, `burned ${furnace.burned}`);
  assert.ok(furnace.replies > 2);
  assert.equal(hearth.snapshot().burned, furnace.burned);
  const prompts = client.prompts.length;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(client.prompts.length, prompts);
});

test("feeds the end of each story into the next prompt", async (t) => {
  const { client, furnace, hearth } = setup(t);
  let story = "";
  hearth.on("text", ({ text }) => (story += text));
  furnace.start({ models: ["a"], lanes: 1, budget: 1_500 });
  await untilOut(furnace);
  const seed = client.prompts[1].match(/"(.+)"$/)[1];
  assert.ok(story.includes(seed));
});

test("a free-limit error puts out every log and blocks relighting until it resets", async (t) => {
  const limit = { type: "provider.free-limit", status: 429, message: "Free usage limit reached.", retryAfterMs: 50_000 };
  const { client, furnace } = setup(t, { failWith: (_, count) => count >= 3 && limit });
  furnace.start({ models: ["a", "b"], lanes: 2, budget: 100_000 });
  await untilOut(furnace);
  assert.equal(furnace.ending.reason, "limit");
  assert.ok(furnace.limitedUntil > Date.now() + 40_000);
  assert.ok(client.prompts.length <= 4);
  assert.throws(() => furnace.start({ models: ["a"], lanes: 1, budget: 5_000 }), /not reset/);
});

test("drops a broken model and keeps burning the others", async (t) => {
  const broken = { type: "provider.error", status: 500, message: "boom" };
  const { furnace } = setup(t, { failWith: (model) => model === "bad" && broken });
  furnace.start({ models: ["bad", "good"], lanes: 1, budget: 2_000 });
  await untilOut(furnace);
  assert.equal(furnace.ending.reason, "budget");
});

test("goes out with the error when no model works", async (t) => {
  const { client, furnace } = setup(t, { failWith: () => ({ type: "provider.error", message: "boom" }) });
  furnace.start({ models: ["bad"], lanes: 1, budget: 2_000 });
  await untilOut(furnace);
  assert.deepEqual(furnace.ending, { reason: "error", message: "boom" });
  assert.equal(client.prompts.length, 2);
});

test("a silent model counts as a failure", async (t) => {
  const { furnace } = setup(t, { delayMs: 500 }, { stallMs: 20 });
  furnace.start({ models: ["slow"], lanes: 1, budget: 2_000 });
  await untilOut(furnace);
  assert.match(furnace.ending.message, /stopped responding/);
});

test("stopping interrupts replies, deletes sessions and keeps the count", async (t) => {
  const { client, furnace, hearth } = setup(t, { wordsPerReply: 4_000 });
  furnace.start({ models: ["a"], lanes: 3, budget: 100_000 });
  while (furnace.burned < 100) await once(hearth, "text");
  furnace.stop();
  const burned = furnace.burned;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(client.interrupted.length, 3);
  assert.equal(client.deleted.length, 3);
  assert.equal(furnace.burned, burned);
});

test("start options are validated", () => {
  const ok = { model: "all", lanes: 2, budget: 5_000 };
  assert.deepEqual(parseStart(ok, ["a", "b"]).options.models, ["a", "b"]);
  for (const bad of [null, { ...ok, model: "gpt-6-sol" }, { ...ok, lanes: 9 }, { ...ok, budget: 5e9 }, { ...ok, budget: "5000" }]) {
    assert.ok(parseStart(bad, ["a", "b"]).error);
  }
});

test("other websites cannot light the fire", async (t) => {
  const { client, furnace, hearth } = setup(t);
  const server = createApp({ hearth, loop: async () => ({ furnace, models: () => client.freeModels() }) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const body = JSON.stringify({ model: "all", lanes: 1, budget: 5_000 });
  const foreign = await fetch(`${url}/loop/start`, { method: "POST", body, headers: { origin: "https://evil.example" } });
  assert.equal(foreign.status, 403);
  assert.equal(furnace.burning, false);
  const own = await fetch(`${url}/loop/start`, { method: "POST", body, headers: { origin: url } });
  assert.equal(own.status, 200);
  assert.equal(furnace.burning, true);
});
