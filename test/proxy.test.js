import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { connect } from "../src/agents.js";
import { Hearth } from "../src/hearth.js";
import { nameAgent, parseTarget } from "../src/proxy.js";
import { createApp, parseBurn } from "../src/server.js";
import { fakeUpstream } from "./fake-upstream.js";

const sse = (...events) => events.map((event) => `data: ${JSON.stringify(event)}\n\n`);

async function bonfire(t, routes) {
  const hearth = new Hearth();
  const server = createApp({ hearth });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const upstream = await fakeUpstream(t, routes);
  const base = `http://127.0.0.1:${server.address().port}`;
  let text = "";
  hearth.on("text", (piece) => (text += piece.text));
  return { hearth, base, upstream, to: `${base}/to/${upstream.host}`, text: () => text };
}

const post = (url, options = {}) => fetch(url, { method: "POST", body: "{}", ...options });
const kinds = ({ input, output, cacheRead, cacheWrite }) => ({ input, output, cacheRead, cacheWrite });

const FORMATS = {
  "Anthropic stream": {
    type: "text/event-stream",
    chunks: sse(
      { type: "message_start", message: { model: "claude-x", usage: { input_tokens: 10, cache_read_input_tokens: 500, cache_creation_input_tokens: 40, output_tokens: 1 } } },
      { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hm " } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "hello" } },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } },
    ),
    expect: { input: 10, output: 7, cacheRead: 500, cacheWrite: 40 }, text: "hm hello", model: "claude-x",
  },
  "OpenAI responses stream": {
    type: "text/event-stream",
    chunks: sse(
      { type: "response.created", response: { model: "gpt-x", usage: null } },
      { type: "response.output_text.delta", delta: "hello" },
      { type: "response.completed", response: { model: "gpt-x", object: "response", output: [{ content: [{ text: "hello" }] }], usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 60 }, output_tokens: 9 } } },
    ),
    expect: { input: 40, output: 9, cacheRead: 60, cacheWrite: 0 }, text: "hello", model: "gpt-x",
  },
  "OpenAI chat stream": {
    type: "text/event-stream",
    chunks: [...sse(
      { model: "gpt-x", choices: [{ delta: { content: "hel" } }] },
      { model: "gpt-x", choices: [{ delta: { content: "lo" } }] },
      { model: "gpt-x", choices: [], usage: { prompt_tokens: 20, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 4 } } },
    ), "data: [DONE]\n\n"],
    expect: { input: 16, output: 5, cacheRead: 4, cacheWrite: 0 }, text: "hello", model: "gpt-x",
  },
  "OpenAI chat, not streamed": {
    type: "application/json",
    chunks: [JSON.stringify({ model: "gpt-x", choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 3, completion_tokens: 2 } })],
    expect: { input: 3, output: 2, cacheRead: 0, cacheWrite: 0 }, text: "hello", model: "gpt-x",
  },
  "Gemini stream": {
    type: "text/event-stream",
    chunks: sse(
      { modelVersion: "gemini-x", candidates: [{ content: { parts: [{ text: "hel" }] } }], usageMetadata: { promptTokenCount: 30 } },
      { modelVersion: "gemini-x", candidates: [{ content: { parts: [{ text: "lo" }] } }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 4, thoughtsTokenCount: 6, cachedContentTokenCount: 10 } },
    ),
    expect: { input: 20, output: 10, cacheRead: 10, cacheWrite: 0 }, text: "hello", model: "gemini-x",
  },
  "Gemini Code Assist stream": {
    type: "text/event-stream",
    chunks: sse({ response: { modelVersion: "gemini-x", candidates: [{ content: { parts: [{ text: "hello" }] } }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2 } } }),
    expect: { input: 8, output: 2, cacheRead: 0, cacheWrite: 0 }, text: "hello", model: "gemini-x",
  },
  "Ollama stream": {
    type: "application/x-ndjson",
    chunks: ['{"model":"llama","message":{"content":"hello"}}\n', '{"model":"llama","message":{"content":""},"done":true,"prompt_eval_count":12,"eval_count":3}\n'],
    expect: { input: 12, output: 3, cacheRead: 0, cacheWrite: 0 }, text: "hello", model: "llama",
  },
};

for (const [name, format] of Object.entries(FORMATS)) {
  test(`meters ${name}`, async (t) => {
    // One byte-ish split per format proves events survive arbitrary chunk boundaries.
    const whole = Buffer.from(format.chunks.join(""));
    const split = [whole.subarray(0, 25), whole.subarray(25, 61), whole.subarray(61)];
    const fire = await bonfire(t, { "/v1/x": { type: format.type, chunks: split } });
    const body = await (await post(`${fire.to}/v1/x`)).text();
    assert.equal(body, whole.toString(), "the reply must pass through unchanged");
    const [source] = fire.hearth.snapshot().sources;
    assert.deepEqual(kinds(source), format.expect);
    assert.equal(source.model, format.model);
    assert.equal(source.estimated, false);
    assert.equal(source.active, 0);
    assert.equal(fire.text(), format.text);
  });
}

test("forwards the key, body and query, and asks for an uncompressed reply", async (t) => {
  const fire = await bonfire(t, { "/v1/x": FORMATS["OpenAI chat, not streamed"] });
  await (await post(`${fire.to}/v1/x?beta=true`, { body: '{"hi":1}', headers: { authorization: "Bearer k", "anthropic-beta": "a,b" } })).text();
  const [{ url, body, headers }] = fire.upstream.seen;
  assert.equal(url, "/v1/x?beta=true");
  assert.equal(body, '{"hi":1}');
  assert.equal(headers.authorization, "Bearer k");
  assert.equal(headers["anthropic-beta"], "a,b");
  assert.equal(headers.host, fire.upstream.host);
  assert.equal(headers["accept-encoding"], "identity");
});

test("meters a reply that is compressed anyway", async (t) => {
  const format = FORMATS["OpenAI chat, not streamed"];
  const fire = await bonfire(t, { "/v1/x": { ...format, headers: { "content-encoding": "gzip" }, chunks: [gzipSync(format.chunks[0])] } });
  assert.equal(await (await post(`${fire.to}/v1/x`)).text(), format.chunks[0]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fire.hearth.snapshot().burned, 5);
});

test("estimates when the provider reports no usage, ignoring attached images", async (t) => {
  const fire = await bonfire(t, { "/v1/x": { type: "text/event-stream", chunks: sse({ choices: [{ delta: { content: "x".repeat(40) } }] }) } });
  const body = JSON.stringify({ image: "A".repeat(100_000), prompt: "p".repeat(80) + " " });
  await (await post(`${fire.to}/v1/x`, { body })).text();
  const [source] = fire.hearth.snapshot().sources;
  assert.equal(source.output, 10);
  assert.ok(source.input > 15 && source.input < 60, `guessed ${source.input}`);
  assert.equal(source.estimated, true);
});

test("ignores replies that burn nothing", async (t) => {
  const fire = await bonfire(t, {
    "/count": { type: "application/json", chunks: ['{"input_tokens":500}'] },
    "/error": { status: 429, type: "application/json", chunks: ['{"error":"slow down"}'] },
  });
  await (await post(`${fire.to}/count`)).text();
  assert.equal((await post(`${fire.to}/error`)).status, 429);
  assert.deepEqual(fire.hearth.snapshot().sources, []);
});

test("keeps the count when the agent hangs up mid-reply", async (t) => {
  const { chunks, type } = FORMATS["Anthropic stream"];
  const fire = await bonfire(t, { "/v1/x": { type, chunks: chunks.slice(0, 3), hang: true } });
  const abort = new AbortController();
  const reply = await post(`${fire.to}/v1/x`, { signal: abort.signal });
  while (!fire.text().includes("hello")) await new Promise((resolve) => setTimeout(resolve, 2));
  abort.abort();
  await reply.text().catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 30));
  const [source] = fire.hearth.snapshot().sources;
  assert.equal(source.active, 0);
  assert.equal(source.input, 10);
  assert.equal(source.output, 2);
});

test("explains an unreachable API", async (t) => {
  const fire = await bonfire(t, {});
  const reply = await post(`${fire.base}/to/127.0.0.1:1/v1`);
  assert.equal(reply.status, 502);
  assert.match((await reply.json()).error.message, /could not reach 127\.0\.0\.1:1/);
});

test("refuses websites, other hosts and itself", async (t) => {
  const fire = await bonfire(t, {});
  assert.equal((await post(`${fire.to}/v1/x`, { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await fetch(`${fire.to}/v1/x`, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await post(`${fire.base}/to/${new URL(fire.base).host}/burn`)).status, 400);
  assert.equal(fire.upstream.seen.length, 0);
  assert.equal((await fetch(`${fire.base}/three/..%2f..%2fpackage.json`)).status, 404);
});

test("reads target addresses in every shape clients send", () => {
  const url = (path, headers) => parseTarget(path, headers)?.url.href;
  assert.equal(url("/to/api.openai.com/v1/responses?a=1"), "https://api.openai.com/v1/responses?a=1");
  assert.equal(url("/to/https://openrouter.ai/api/v1/chat"), "https://openrouter.ai/api/v1/chat");
  assert.equal(url("/to/https:/openrouter.ai/api/v1/chat"), "https://openrouter.ai/api/v1/chat");
  assert.equal(url("/to/localhost:11434/api/chat"), "http://localhost:11434/api/chat");
  assert.equal(url("/to/api.openai.com/v1/responses", { "chatgpt-account-id": "x" }), "https://chatgpt.com/backend-api/codex/responses");
  assert.equal(url("/to/"), undefined);
  assert.equal(url("/to/user:pass@host/x"), undefined);
  assert.equal(parseTarget("/as/My%20bot/to/a.com/x").source, "My bot");
});

test("names agents from their user agent", () => {
  assert.equal(nameAgent("claude-cli/2.1 (external, cli)"), "Claude Code");
  assert.equal(nameAgent("codex_exec/0.179.0 (Mac OS)"), "Codex");
  assert.equal(nameAgent("OpenAI/Python 2.0"), "OpenAI SDK");
  assert.equal(nameAgent("my-tool/3"), "my-tool");
  assert.equal(nameAgent("", "api.x.ai"), "api.x.ai");
});

test("anything can report its own burn", async (t) => {
  const fire = await bonfire(t, {});
  const reply = await post(`${fire.base}/burn`, { body: JSON.stringify({ source: "my bot", input: 5, output: 6 }) });
  assert.deepEqual(await reply.json(), { burned: 11 });
  for (const bad of [null, {}, { source: "x" }, { source: "x", input: -1 }, { source: "x", output: 1.5 }]) assert.ok(parseBurn(bad).error);
});

test("wires each agent, in front of any gateway already set", () => {
  const base = "http://localhost:4242";
  assert.equal(connect("claude", [], base, {}).env.ANTHROPIC_BASE_URL, `${base}/to/api.anthropic.com`);
  assert.equal(connect("claude", [], base, { ANTHROPIC_BASE_URL: "https://gw.corp/a/" }).env.ANTHROPIC_BASE_URL, `${base}/to/https://gw.corp/a`);
  assert.deepEqual(connect("codex", ["exec"], base, {}).args, ["-c", `openai_base_url="${base}/to/api.openai.com/v1"`, "exec"]);
  const config = JSON.parse(connect("opencode", [], base, { OPENCODE_CONFIG_CONTENT: '{"theme":"x","providers":{"openai":{"settings":{"baseURL":"http://gw/v1"}}}}' }).env.OPENCODE_CONFIG_CONTENT);
  assert.equal(config.theme, "x");
  assert.equal(config.providers.openai.settings.baseURL, `${base}/to/http://gw/v1`);
  assert.equal(config.providers.anthropic.settings.baseURL, `${base}/to/api.anthropic.com/v1`);
});
