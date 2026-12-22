import { setTimeout as sleep } from "node:timers/promises";

const WORDS =
  "the fire leaned closer and the old fox said nothing while rain crossed the valley carrying seven borrowed lanterns past a door nobody remembered building so she counted the sparks twice and whispered that morning was only a rumour told by owls to keep the river moving".split(" ");

/**
 * Stands in for OpenCodeClient without touching the network. It sends the same
 * events a real OpenCode server does. Used by `pnpm demo` and the tests.
 */
export class FakeOpenCode {
  #listeners = new Set();
  #sessions = new Map();
  #nextId = 1;

  constructor({ wordsPerReply = 900, delayMs = 25, failWith } = {}) {
    Object.assign(this, { wordsPerReply, delayMs, failWith });
    this.prompts = [];
    this.interrupted = [];
    this.deleted = [];
  }

  async freeModels() {
    return ["demo-pine", "demo-birch", "demo-oak"];
  }

  async createSession(model) {
    const id = `ses_fake${this.#nextId++}`;
    this.#sessions.set(id, { model, live: true });
    return id;
  }

  async prompt(sessionID, text) {
    this.prompts.push(text);
    this.#reply(sessionID, text);
  }

  async interrupt(sessionID) {
    this.interrupted.push(sessionID);
    const session = this.#sessions.get(sessionID);
    if (session) session.live = false;
  }

  async deleteSession(sessionID) {
    this.deleted.push(sessionID);
    this.#sessions.delete(sessionID);
  }

  async #reply(sessionID, text) {
    const session = this.#sessions.get(sessionID);
    const send = (type, data) => {
      for (const listener of this.#listeners) listener({ type, data: { sessionID, ...data } });
    };
    await sleep(this.delayMs);
    const error = this.failWith?.(session.model, this.prompts.length);
    if (error) return send("session.execution.failed", { error });

    let output = 0;
    for (let word = 0; word < this.wordsPerReply; word += 4) {
      if (!session.live) return send("session.execution.interrupted", { reason: "user" });
      const chunk = Array.from({ length: 4 }, () => WORDS[Math.floor(Math.random() * WORDS.length)]).join(" ");
      const end = word % 40 === 36 ? ". " : " ";
      output += Math.ceil((chunk.length + end.length) / 4);
      send("session.text.delta", { delta: chunk + end });
      await sleep(this.delayMs * (0.5 + Math.random()));
    }
    const tokens = { input: Math.ceil(text.length / 4) + 220, output, reasoning: 0, cache: { read: 0, write: 0 } };
    send("session.step.ended", { finish: "stop", cost: 0, tokens });
    send("session.execution.succeeded", {});
  }

  async *events(signal) {
    const queue = [];
    let wake = () => {};
    const listener = (event) => {
      queue.push(event);
      wake();
    };
    this.#listeners.add(listener);
    signal?.addEventListener("abort", () => wake(), { once: true });
    try {
      while (!signal?.aborted) {
        if (queue.length === 0) await new Promise((resolve) => (wake = resolve));
        while (queue.length > 0) yield queue.shift();
      }
    } finally {
      this.#listeners.delete(listener);
    }
  }
}
