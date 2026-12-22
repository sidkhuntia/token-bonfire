import { EventEmitter } from "node:events";

export const LIMITS = { lanes: 4, minBudget: 1_000, maxBudget: 1_000_000 };

export const OPENERS = [
  "The last lighthouse keeper found a letter addressed to the fog.",
  "Every night at nine, the town's only vending machine asked for forgiveness.",
  "The mapmaker swore the river had moved since breakfast.",
  "Nobody had told the understudy that the play was real.",
];
const CHARS_PER_TOKEN = 4;
const MAX_FAILURES_PER_MODEL = 2;

const prompt = (line) =>
  `Continue this campfire story for at least 1,500 words. Do not end it; stop mid-adventure. Pick up right after this line:\n\n"${line}"`;

const lastLine = (text) => text.trim().split(/(?<=[.!?]["”’]?)\s+/).at(-1)?.slice(-300);

const totalOf = (tokens) =>
  tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write;

/**
 * Runs the loop: each log asks a model for a story, then feeds the story's last
 * line back in as the next prompt. The fire goes out when the budget is spent,
 * OpenCode reports its free limit, or someone stops it.
 *
 * Emits "text" ({ lane, text }) and "change".
 */
export class Furnace extends EventEmitter {
  #client;
  #stallMs;
  #retryMs;
  #rounds = new Map();
  #run = 0;

  constructor(client, { stallMs = 60_000, retryMs = 2_000 } = {}) {
    super();
    this.#client = client;
    this.#stallMs = stallMs;
    this.#retryMs = retryMs;
    this.limitedUntil = 0;
    this.#reset({ budget: 0 });
    this.burning = false;
  }

  #reset({ budget }) {
    this.burning = true;
    this.budget = budget;
    this.settled = 0;
    this.replies = 0;
    this.startedAt = Date.now();
    this.endedAt = null;
    this.ending = null;
    this.lanes = [];
  }

  /** Tokens reported by OpenCode, plus an estimate for replies still streaming. */
  get burned() {
    let burned = this.settled;
    for (const round of this.#rounds.values()) burned += round.chars / CHARS_PER_TOKEN;
    return Math.round(burned);
  }

  snapshot() {
    const { burning, budget, burned, replies, startedAt, endedAt, ending, limitedUntil, lanes } = this;
    return { burning, budget, burned, replies, startedAt, endedAt, ending, limitedUntil, lanes };
  }

  start({ models, lanes, budget }) {
    if (this.burning) throw new Error("The fire is already lit.");
    if (this.limitedUntil > Date.now()) throw new Error("OpenCode's free limit has not reset yet.");
    this.#reset({ budget });
    const run = ++this.#run;
    const pool = { models: [...models], failures: new Map(), next: 0 };
    this.lanes = Array.from({ length: lanes }, () => ({ model: null }));
    this.emit("change");
    for (let lane = 0; lane < lanes; lane++) {
      this.#burnLane(run, lane, pool).catch((error) => this.#finish(run, { reason: "error", message: error.message }));
    }
  }

  stop(ending = { reason: "stopped" }) {
    this.#finish(this.#run, ending);
  }

  #finish(run, ending) {
    if (!this.burning || run !== this.#run) return;
    // Settle estimates first: interrupted replies never report their usage.
    this.settled = this.burned;
    this.burning = false;
    this.endedAt = Date.now();
    this.ending = ending;
    for (const [sessionID, round] of this.#rounds) {
      this.#rounds.delete(sessionID);
      this.#client.interrupt(sessionID).catch(() => {});
      round.resolve({ stopped: true });
    }
    this.emit("change");
  }

  async #burnLane(run, lane, pool) {
    let line = OPENERS[lane % OPENERS.length];
    while (this.burning && run === this.#run) {
      const model = pool.models[pool.next++ % pool.models.length];
      this.lanes[lane].model = model;
      this.emit("change");

      const result = await this.#round(run, lane, model, prompt(line));
      if (result.stopped) return;
      if (result.error) {
        const failures = (pool.failures.get(model) ?? 0) + 1;
        pool.failures.set(model, failures);
        if (failures >= MAX_FAILURES_PER_MODEL) pool.models = pool.models.filter((id) => id !== model);
        if (pool.models.length === 0) {
          return this.#finish(run, { reason: "error", message: result.error });
        }
        await new Promise((resolve) => setTimeout(resolve, this.#retryMs));
        continue;
      }
      pool.failures.delete(model);
      this.replies++;
      line = lastLine(result.text) || OPENERS[lane % OPENERS.length];
    }
  }

  async #round(run, lane, model, text) {
    let sessionID;
    let stall;
    try {
      sessionID = await this.#client.createSession(model);
      if (!this.burning || run !== this.#run) return { stopped: true };

      const done = new Promise((resolve) => {
        const touch = () => {
          clearTimeout(stall);
          stall = setTimeout(() => {
            this.#client.interrupt(sessionID).catch(() => {});
            resolve({ error: `${model} stopped responding.` });
          }, this.#stallMs);
        };
        this.#rounds.set(sessionID, { lane, chars: 0, text: "", resolve, touch });
        touch();
      });
      await this.#client.prompt(sessionID, text);
      return await done;
    } catch (error) {
      return { error: error.message };
    } finally {
      clearTimeout(stall);
      const round = this.#rounds.get(sessionID);
      if (round) {
        this.settled += Math.round(round.chars / CHARS_PER_TOKEN);
        this.#rounds.delete(sessionID);
      }
      if (sessionID) this.#client.deleteSession(sessionID).catch(() => {});
    }
  }

  /** Feed every OpenCode event in here. */
  handle({ type, data }) {
    const round = this.#rounds.get(data?.sessionID);
    if (!round) return;
    round.touch();

    switch (type) {
      case "session.text.delta":
        round.text += data.delta;
      // falls through
      case "session.reasoning.delta":
        round.chars += data.delta.length;
        this.emit("text", { lane: round.lane, text: data.delta });
        this.#checkBudget();
        break;
      case "session.step.ended":
        this.settled += totalOf(data.tokens);
        round.chars = 0;
        this.#checkBudget();
        break;
      case "session.retry.scheduled":
      case "session.execution.failed":
        if (isLimit(data.error)) {
          this.limitedUntil = Date.now() + (data.error.retryAfterMs ?? 60_000);
          this.stop({ reason: "limit" });
        } else if (type === "session.execution.failed") {
          round.resolve({ error: data.error.message });
        }
        break;
      case "session.execution.interrupted":
        round.resolve({ error: "OpenCode interrupted the reply." });
        break;
      case "session.execution.succeeded":
        round.resolve({ text: round.text });
        break;
    }
  }

  #checkBudget() {
    if (this.burned >= this.budget) this.stop({ reason: "budget" });
  }
}

const isLimit = (error) => error.type === "provider.free-limit" || error.status === 429;
