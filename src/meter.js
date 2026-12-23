import { StringDecoder } from "node:string_decoder";

/**
 * Reads tokens and text out of an AI API response as it streams past.
 * Understands Anthropic, OpenAI (chat, completions, responses), Gemini and
 * Ollama, plus the many services that copy one of them.
 */
export class Meter {
  #decoder = new StringDecoder("utf8");
  #buffer = "";
  #stream;
  #unlabelled;
  #onEvent;

  /** `onEvent({ text, usage, model })` runs once for each parsed piece. */
  constructor(contentType = "", onEvent) {
    this.#stream = /event-stream|ndjson|jsonl/.test(contentType);
    this.#unlabelled = !contentType;
    this.#onEvent = onEvent;
  }

  write(chunk) {
    this.#buffer += this.#decoder.write(chunk);
    // ChatGPT streams to Codex without saying so.
    this.#stream ||= this.#unlabelled && /^(event|data):/.test(this.#buffer);
    if (!this.#stream) return;
    const lines = this.#buffer.split("\n");
    this.#buffer = lines.pop();
    for (const line of lines) this.#read(line);
  }

  end() {
    const rest = this.#buffer + this.#decoder.end();
    this.#buffer = "";
    this.#read(rest);
  }

  #read(line) {
    const json = line.startsWith("data:") ? line.slice(5).trim() : line.trim();
    if (!/^[[{]/.test(json)) return;
    let body;
    try {
      body = JSON.parse(json);
    } catch {
      return;
    }
    // Gemini without ?alt=sse answers with one array of chunks.
    for (const event of Array.isArray(body) ? body : [body]) {
      if (event && typeof event === "object") this.#onEvent(readEvent(event));
    }
  }
}

export function readEvent(event) {
  // Gemini Code Assist wraps each chunk in `response`, as OpenAI does its final event.
  const inner = event.message?.usage || event.message?.model ? event.message : (event.response ?? event);
  return {
    text: readText(event) || (inner === event.response && !event.type ? readText(inner) : ""),
    usage: readUsage(event) ?? readUsage(inner),
    model: firstString(event.model, inner.model, event.modelVersion, inner.modelVersion),
  };
}

const firstString = (...values) => values.find((value) => typeof value === "string" && value) ?? null;
const join = (list, pick) => (Array.isArray(list) ? list.map((item) => pick(item ?? {}) ?? "").join("") : "");

function readText(event) {
  const { delta } = event;
  if (typeof delta === "string") return delta; // OpenAI responses
  if (delta) return delta.text ?? delta.thinking ?? delta.partial_json ?? ""; // Anthropic
  if (event.choices) {
    return join(event.choices, (choice) => {
      const part = choice.delta ?? choice.message ?? choice;
      const tools = join(part.tool_calls, (call) => call.function?.arguments);
      return [part.reasoning_content ?? part.reasoning, part.content ?? part.text, tools]
        .filter((value) => typeof value === "string")
        .join("");
    });
  }
  if (event.candidates) return join(event.candidates, (candidate) => join(candidate.content?.parts, (part) => part.text));
  if (typeof event.response === "string") return event.response; // Ollama generate
  if (typeof event.message?.content === "string") return (event.message.thinking ?? "") + event.message.content; // Ollama chat
  if (event.type === "message") return join(event.content, (block) => block.text ?? block.thinking); // Anthropic, not streamed
  if (event.object === "response") return join(event.output, (item) => join(item.content, (block) => block.text));
  return "";
}

/** Splits usage into tokens that don't overlap, whatever the provider's convention. */
export function readUsage(body) {
  const usage = body?.usage;
  if (usage && typeof usage === "object") {
    if ("prompt_tokens" in usage || "completion_tokens" in usage) {
      const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens;
      return tokens(usage.prompt_tokens, usage.completion_tokens, cached, 0, true);
    }
    if ("input_tokens_details" in usage) {
      return tokens(usage.input_tokens, usage.output_tokens, usage.input_tokens_details?.cached_tokens, 0, true);
    }
    if ("input_tokens" in usage || "output_tokens" in usage) {
      return tokens(usage.input_tokens, usage.output_tokens, usage.cache_read_input_tokens, usage.cache_creation_input_tokens);
    }
  }
  const gemini = body?.usageMetadata;
  if (gemini) {
    const output = (gemini.candidatesTokenCount ?? 0) + (gemini.thoughtsTokenCount ?? 0);
    return tokens(gemini.promptTokenCount, output, gemini.cachedContentTokenCount, 0, true);
  }
  if (body?.eval_count !== undefined || body?.prompt_eval_count !== undefined) {
    return tokens(body.prompt_eval_count, body.eval_count);
  }
  return null;
}

const count = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

function tokens(input, output, cacheRead, cacheWrite, inputIncludesCache = false) {
  const read = count(cacheRead);
  return {
    input: Math.max(0, count(input) - (inputIncludesCache ? read : 0)),
    output: count(output),
    cacheRead: read,
    cacheWrite: count(cacheWrite),
  };
}
