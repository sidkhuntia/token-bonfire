/** Agents shown by name. Everything else is "Other", so nobody can post words to the site. */
export const AGENTS = ["Claude Code", "Codex", "OpenCode", "Gemini CLI", "Aider", "OpenAI SDK", "Anthropic SDK", "Google SDK", "Python", "Node", "Story loop"];

const KINDS = ["input", "output", "cacheRead", "cacheWrite"];
const MAX_TOKENS_PER_REPORT = 20_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Checks a report from a bonfire: { camper, batch, burns: [{ agent, input, output, ... }] }. */
export function parseReport(body) {
  const { camper, batch, burns } = body ?? {};
  if (typeof camper !== "string" || !UUID.test(camper)) return { error: "camper must be a random UUID." };
  if (typeof batch !== "string" || !UUID.test(batch)) return { error: "batch must be a random UUID." };
  if (!Array.isArray(burns) || burns.length > 100) return { error: "burns must be a list." };
  let tokens = 0;
  let largest = { agent: null, tokens: 0 };
  for (const burn of burns) {
    let sum = 0;
    for (const kind of KINDS) {
      const count = burn?.[kind] ?? 0;
      if (!Number.isInteger(count) || count < 0) return { error: `${kind} must be a whole number of tokens.` };
      sum += count;
    }
    tokens += sum;
    if (sum > largest.tokens) largest = { agent: AGENTS.includes(burn.agent) ? burn.agent : "Other", tokens: sum };
  }
  if (tokens > MAX_TOKENS_PER_REPORT) return { error: "That is more tokens than one report can hold." };
  return { report: { camper, batch, tokens, agent: largest.agent } };
}

/** Lets `perMinute` tokens through on average, with room for one minute's burst. */
export class Allowance {
  #spent = new Map();

  constructor(perMinute) {
    this.perMinute = perMinute;
  }

  take(key, tokens, now) {
    const last = this.#spent.get(key) ?? { left: this.perMinute, at: now };
    const left = Math.min(this.perMinute, last.left + ((now - last.at) / 60_000) * this.perMinute);
    const taken = Math.min(tokens, Math.floor(left));
    this.#spent.delete(key);
    this.#spent.set(key, { left: left - taken, at: now });
    if (this.#spent.size > 5_000) this.#spent.delete(this.#spent.keys().next().value);
    return taken;
  }
}
