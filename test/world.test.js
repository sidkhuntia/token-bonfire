import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Hearth } from "../src/hearth.js";
import { loadCamper, Sharing } from "../src/share.js";
import { KINDS, kindFor } from "../public/kinds.js";
import { LAST, nameFor } from "../worker/names.js";
import { Allowance, parseReport } from "../worker/report.js";

const PORT = 8799;
const WORLD = `http://localhost:${PORT}`;
let wrangler;
let folder;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "bonfire-test-"));
  wrangler = spawn("node_modules/.bin/wrangler", ["dev", "--port", String(PORT), "--inspector-port", "0", "--var", "DEV:1", "--persist-to", folder], { stdio: "ignore", detached: true });
  for (let i = 0; i < 150; i++) {
    if (await fetch(WORLD).then((response) => response.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("wrangler dev did not start");
});
after(async () => {
  try {
    process.kill(-wrangler.pid);
  } catch {}
  await rm(folder, { recursive: true, force: true });
});

const burn = (camper, country, tokens, extra = {}) =>
  fetch(`${WORLD}/api/burn`, {
    method: "POST",
    headers: { "x-dev-country": country, ...extra.headers },
    body: JSON.stringify({ camper, batch: extra.batch ?? randomUUID(), burns: [{ agent: extra.agent ?? "Codex", input: tokens }] }),
  });

function watch() {
  const socket = new WebSocket(`${WORLD.replace("http", "ws")}/api/live`);
  const seen = [];
  socket.addEventListener("message", ({ data }) => seen.push(JSON.parse(data)));
  return {
    socket,
    async until(check) {
      for (let i = 0; i < 100; i++) {
        const match = seen.findLast(check);
        if (match) return match;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`never saw it: ${JSON.stringify(seen.at(-1))}`);
    },
  };
}

test("the world adds up burns by country and camper, live", async () => {
  const viewer = watch();
  await viewer.until((state) => state.totals.tokens === 0);
  const [ana, bo, cy] = [randomUUID(), randomUUID(), randomUUID()];
  const batch = randomUUID();
  await burn(ana, "IN", 1_000);
  await burn(ana, "IN", 500, { batch });
  await burn(ana, "IN", 500, { batch }); // the same report, retried
  await burn(bo, "IN", 200, { agent: "<b>rude words</b>" });
  await burn(cy, "BR", 5_000);
  await burn(cy, "XX", 0);

  const state = await viewer.until(({ totals }) => totals.tokens === 6_700);
  assert.deepEqual({ ...state.totals, watching: 0 }, { tokens: 6_700, people: 3, countries: 2, watching: 0 });
  assert.deepEqual(state.countries, [{ code: "BR", tokens: 5_000, people: 1 }, { code: "IN", tokens: 1_700, people: 2 }]);
  assert.deepEqual(state.campers.map(({ tokens }) => tokens), [5_000, 1_500, 200]);
  assert.equal(state.campers[2].agent, "Other");
  assert.equal(state.here.length, 3);
  assert.ok(!JSON.stringify(state).includes(ana), "a camper's secret ID must never be shown");

  // Moving country moves the person, and leaves the tokens where they burned.
  await burn(bo, "JP", 100);
  const moved = await viewer.until(({ totals }) => totals.tokens === 6_800);
  assert.deepEqual(moved.countries.map(({ code, people }) => [code, people]), [["BR", 1], ["IN", 1], ["JP", 1]]);

  await fetch(`${WORLD}/api/forget`, { method: "POST", body: JSON.stringify({ camper: cy }) });
  const forgotten = await viewer.until(({ totals }) => totals.people === 2);
  assert.equal(forgotten.totals.tokens, 6_800);
  assert.equal(forgotten.totals.countries, 2);
  viewer.socket.close();
});

test("the world refuses web pages, nonsense and other methods", async () => {
  assert.equal((await burn(randomUUID(), "IN", 5, { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await burn("me", "IN", 5)).status, 400);
  assert.equal((await burn(randomUUID(), "IN", -5)).status, 400);
  assert.equal((await burn(randomUUID(), "IN", 1e12)).status, 400);
  assert.equal((await fetch(`${WORLD}/api/burn`)).status, 405);
  assert.equal((await fetch(`${WORLD}/api/other`)).status, 404);
});

test("a bonfire shares counts only, and sends a failed report again", async (t) => {
  const bodies = [];
  let fail = true;
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    bodies.push(JSON.parse(options.body));
    if (bodies.at(-1).burns.length > 0 && fail) {
      fail = false;
      throw new Error("offline");
    }
    return real(url, options);
  });
  const hearth = new Hearth();
  const file = join(folder, "camper.json");
  const camper = await loadCamper(file);
  assert.equal(await loadCamper(file), camper);
  const sharing = new Sharing(hearth, camper, { world: WORLD, everyMs: 60_000 });
  const who = await sharing.join();
  assert.ok(who.name && who.country);

  const call = hearth.open({ source: "Codex", model: "secret-model" });
  call.text("a private reply that must stay here");
  call.usage({ input: 10, output: 20, cacheRead: 30, cacheWrite: 0 });
  call.close();
  await assert.rejects(sharing.flush(), /offline/);
  await sharing.leave();
  const [, first, second] = bodies;
  assert.deepEqual(first, second);
  assert.deepEqual(first.burns, [{ agent: "Codex", input: 10, output: 20, cacheRead: 30, cacheWrite: 0 }]);
  assert.doesNotMatch(JSON.stringify(bodies), /private|secret/);
  assert.equal(bodies.length, 3, "nothing new burned, so nothing more is sent");
  assert.equal((await sharing.join()).tokens, 60);
  await sharing.leave();
});

test("allowances cap a flood and refill with time", () => {
  const allowance = new Allowance(1_000);
  assert.equal(allowance.take("a", 700, 0), 700);
  assert.equal(allowance.take("a", 700, 0), 300);
  assert.equal(allowance.take("b", 700, 0), 700);
  assert.equal(allowance.take("a", 700, 30_000), 500);
});

test("every camper name has an animal to match", () => {
  assert.deepEqual(LAST.filter((name) => !KINDS[name]), []);
  assert.equal(kindFor("Toasty Otter", 3), "Otter");
  assert.equal(kindFor("Claude Code", 0), "Fox");
});

test("reports are checked and names stay the same", () => {
  assert.ok(parseReport(null).error);
  assert.equal(nameFor("00000000ff"), nameFor("00000000aa"));
  assert.match(nameFor("deadbeef00"), /^[A-Z]\w+ [A-Z]\w+$/);
});
