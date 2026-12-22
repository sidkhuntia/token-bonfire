import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const WORLD = process.env.BONFIRE_WORLD ?? "https://bonfire.sidkhuntia.in";
const CAMPER_FILE = join(homedir(), ".token-bonfire", "camper.json");
const KINDS = ["input", "output", "cacheRead", "cacheWrite"];

/** A random ID kept on this computer, so one person stays one camper. */
export async function loadCamper(file = CAMPER_FILE) {
  try {
    const { camper } = JSON.parse(await readFile(file, "utf8"));
    if (camper) return camper;
  } catch {}
  const camper = randomUUID();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ camper }, null, 2), { mode: 0o600 });
  return camper;
}

export async function forgetCamper(world = WORLD, file = CAMPER_FILE) {
  const result = await post(world, "/api/forget", { camper: await loadCamper(file) });
  await rm(file, { force: true });
  return result.forgotten;
}

async function post(world, path, body) {
  const response = await fetch(world + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? `${world} answered ${response.status}.`);
  return result;
}

/**
 * Tells the world fire how many tokens burned here. It sends numbers and agent
 * names, and nothing else: no prompts, replies, keys, models or file names.
 */
export class Sharing {
  #hearth;
  #world;
  #camper;
  #sent = new Map();
  #waiting = null;
  #timer = null;
  #sending = null;

  constructor(hearth, camper, { world = WORLD, everyMs = 5_000 } = {}) {
    this.#hearth = hearth;
    this.#camper = camper;
    this.#world = world;
    this.everyMs = everyMs;
  }

  /** Says hello and returns { name, country, tokens }. Nothing is stored until tokens burn. */
  async join() {
    const who = await post(this.#world, "/api/burn", { camper: this.#camper, batch: randomUUID(), burns: [] });
    this.#timer = setInterval(() => this.flush().catch(() => {}), this.everyMs);
    this.#timer.unref();
    return who;
  }

  #collect() {
    const burns = [];
    for (const source of this.#hearth.snapshot().sources) {
      const sent = this.#sent.get(source.id) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      const burn = { agent: source.name };
      // An estimate can shrink once the real count arrives. Wait for it to catch up.
      for (const kind of KINDS) burn[kind] = Math.max(0, source[kind] - sent[kind]);
      if (KINDS.every((kind) => burn[kind] === 0)) continue;
      this.#sent.set(source.id, Object.fromEntries(KINDS.map((kind) => [kind, sent[kind] + burn[kind]])));
      burns.push(burn);
    }
    return burns.length > 0 ? { camper: this.#camper, batch: randomUUID(), burns } : null;
  }

  /** Sends what burned since last time. A failed report is kept and sent again, under the same ID. */
  async flush() {
    if (this.#sending) await this.#sending.catch(() => {});
    this.#waiting ??= this.#collect();
    if (!this.#waiting) return;
    this.#sending = post(this.#world, "/api/burn", this.#waiting).then(() => (this.#waiting = null));
    try {
      await this.#sending;
    } finally {
      this.#sending = null;
    }
  }

  async leave() {
    clearInterval(this.#timer);
    await this.flush().catch(() => {});
    await this.flush().catch(() => {});
  }
}
