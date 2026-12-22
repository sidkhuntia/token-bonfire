import { EventEmitter } from "node:events";

const CHARS_PER_TOKEN = 4;
const MAX_SOURCES = 100;
const KINDS = ["input", "output", "cacheRead", "cacheWrite"];

/**
 * Keeps the running total for everything that burns tokens here.
 *
 * Emits "text" ({ source, text }), "toss" ({ source, tokens }) when a prompt
 * lands on the fire, and "change".
 */
export class Hearth extends EventEmitter {
  #sources = new Map();
  #calls = new Set();

  /** Start one AI request. Report on it with the returned call, then close it. */
  open({ source, model = null }) {
    const call = new Call(this, this.#source(source), model);
    this.#calls.add(call);
    call.source.active++;
    if (model) call.source.model = model;
    this.emit("change");
    return call;
  }

  #source(name) {
    let source = this.#sources.get(name);
    if (!source) {
      if (this.#sources.size >= MAX_SOURCES) return this.#source([...this.#sources.keys()].at(-1));
      source = { id: this.#sources.size, name, model: null, active: 0, requests: 0, estimated: false };
      for (const kind of KINDS) source[kind] = 0;
      this.#sources.set(name, source);
    }
    return source;
  }

  settle(call) {
    if (!this.#calls.delete(call)) return;
    call.source.active--;
    if (call.used) {
      call.source.requests++;
      call.source.estimated ||= call.estimated;
      for (const kind of KINDS) call.source[kind] += call.tokens[kind];
    }
    this.emit("change");
  }

  snapshot() {
    const sources = [...this.#sources.values()].map((source) => ({ ...source }));
    for (const call of this.#calls) for (const kind of KINDS) sources[call.source.id][kind] += call.tokens[kind];
    const totals = Object.fromEntries(KINDS.map((kind) => [kind, sources.reduce((sum, source) => sum + source[kind], 0)]));
    return { ...totals, burned: sum(totals), sources: sources.filter((source) => source.active || source.requests) };
  }
}

const sum = (tokens) => KINDS.reduce((total, kind) => total + tokens[kind], 0);
const promptSize = (tokens) => tokens.input + tokens.cacheRead + tokens.cacheWrite;

class Call {
  #hearth;
  #chars = 0;
  #reported = null;
  #tossed = false;
  #final = false;

  constructor(hearth, source, model) {
    this.#hearth = hearth;
    this.source = source;
    this.model = model;
    this.guessInput = () => 0;
  }

  /** What the provider reported, with output estimated from the text until it catches up. */
  get tokens() {
    const reported = this.#reported ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    return { ...reported, output: this.#final ? reported.output : Math.max(reported.output, Math.round(this.#chars / CHARS_PER_TOKEN)) };
  }

  get burned() {
    return sum(this.tokens);
  }

  get used() {
    return this.burned > 0;
  }

  get estimated() {
    return !this.#final;
  }

  setModel(model) {
    if (model === this.model) return;
    this.model = this.source.model = model;
    this.#hearth.emit("change");
  }

  text(text) {
    if (!text) return;
    this.#chars += text.length;
    this.#hearth.emit("text", { source: this.source.id, text });
  }

  /**
   * Providers repeat running totals, and some only say late in the reply how much
   * of the prompt was cached. So take the fullest prompt as a whole, never by part.
   */
  usage(usage) {
    const last = this.#reported;
    const prompt = last && promptSize(last) > promptSize(usage) ? last : usage;
    this.#reported = { ...prompt, output: Math.max(usage.output, last?.output ?? 0) };
    this.#toss(promptSize(this.#reported));
    this.#hearth.emit("change");
  }

  #toss(tokens) {
    if (this.#tossed || tokens <= 0) return;
    this.#tossed = true;
    this.#hearth.emit("toss", { source: this.source.id, tokens });
  }

  /** `complete` means the reply finished, so the provider's output count is the real one. */
  close({ complete = true } = {}) {
    if (complete && (this.#reported?.output || (this.#reported && this.#chars === 0))) this.#final = true;
    else if (this.#chars > 0 && !this.#reported) {
      const input = Math.round(this.guessInput() / CHARS_PER_TOKEN);
      this.#reported = { input, output: 0, cacheRead: 0, cacheWrite: 0 };
      this.#toss(input);
    }
    this.#hearth.settle(this);
  }
}
