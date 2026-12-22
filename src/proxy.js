import http from "node:http";
import https from "node:https";
import { createBrotliDecompress, createGunzip, createInflate, createZstdDecompress } from "node:zlib";
import { Meter } from "./meter.js";

const HOP_BY_HOP = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade",
]);
const DECODERS = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate, zstd: createZstdDecompress };
const MAX_BODY_SAMPLE = 4_000_000;

const AGENTS = [
  [/claude-(cli|code)/i, "Claude Code"],
  [/codex/i, "Codex"],
  [/gemini-?cli/i, "Gemini CLI"],
  [/opencode/i, "OpenCode"],
  [/aider|litellm/i, "Aider"],
  [/^openai\//i, "OpenAI SDK"],
  [/^anthropic\//i, "Anthropic SDK"],
  [/google-genai/i, "Google SDK"],
  [/python|httpx|aiohttp/i, "Python"],
  [/^(node|undici|axios)/i, "Node"],
];

export function nameAgent(userAgent = "", host = "") {
  for (const [pattern, name] of AGENTS) if (pattern.test(userAgent)) return name;
  return userAgent.match(/^[\w .-]{2,24}(?=\/|$)/)?.[0].trim() || host;
}

const isLocal = (host) => /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(host);

/**
 * Reads `/to/<api address>` or `/as/<name>/to/<api address>`. The address may
 * have a scheme; without one, local servers get http and the rest get https.
 */
export function parseTarget(path, headers = {}) {
  const match = path.match(/^(?:\/as\/([^/]+))?\/to\/(?:(https?):\/+)?([^/?#]+)(.*)$/);
  if (!match) return null;
  const [, name, scheme, host, rest] = match;
  let url;
  try {
    url = new URL(`${scheme ?? (isLocal(host) ? "http" : "https")}://${host}${rest}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  // Codex signed in with ChatGPT talks to a different server than Codex with an API key.
  if (url.host === "api.openai.com" && headers["chatgpt-account-id"]) {
    url = new URL(`https://chatgpt.com/backend-api/codex${url.pathname.replace(/^\/v1/, "")}${url.search}`);
  }
  let label = null;
  try {
    label = name && decodeURIComponent(name).replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 24).trim();
  } catch {}
  return { url, source: label || nameAgent(headers["user-agent"], url.hostname) };
}

const forwardable = (raw, drop = []) => {
  const headers = [];
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i].toLowerCase();
    if (!HOP_BY_HOP.has(name) && !drop.includes(name)) headers.push(raw[i], raw[i + 1]);
  }
  return headers;
};

/**
 * Passes one request through unchanged and meters the reply on its way back.
 * Keys and prompts are never logged or stored.
 */
export function forward({ url, source }, request, response, hearth) {
  const headers = forwardable(request.rawHeaders, ["host", "accept-encoding"]);
  headers.push("host", url.host, "accept-encoding", "identity");
  const send = url.protocol === "http:" ? http.request : https.request;
  const upstream = send(url, { method: request.method, headers });

  const sample = [];
  let sampled = 0;
  if (request.method === "POST" && !request.headers["content-encoding"]) {
    request.on("data", (chunk) => {
      if (sampled < MAX_BODY_SAMPLE) sample.push(chunk);
      sampled += chunk.length;
    });
  }

  upstream.on("response", (reply) => {
    response.writeHead(reply.statusCode, reply.statusMessage, forwardable(reply.rawHeaders));
    response.flushHeaders();
    reply.pipe(response);
    reply.on("error", () => response.destroy());
    if (request.method !== "POST" || reply.statusCode >= 300) return;

    const call = hearth.open({ source });
    // Attached images are base64, which would badly inflate a guess made from length.
    call.guessInput = () => Buffer.concat(sample).toString().replace(/[A-Za-z0-9+/=]{500,}/g, "").length;
    const meter = new Meter(reply.headers["content-type"], ({ text, usage, model }) => {
      if (model) call.setModel(model);
      call.text(text);
      if (usage) call.usage(usage);
    });
    const decoder = DECODERS[reply.headers["content-encoding"]]?.();
    const body = decoder ? reply.pipe(decoder) : reply;
    body.on("data", (chunk) => meter.write(chunk));
    body.on("end", () => {
      meter.end();
      call.close();
    });
    body.on("error", () => call.close({ complete: false }));
    reply.on("close", () => !reply.complete && call.close({ complete: false }));
  });

  upstream.on("error", (error) => {
    if (response.headersSent) return response.destroy();
    response.writeHead(502, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { type: "bonfire_error", message: `Token bonfire could not reach ${url.host}: ${error.message}` } }));
  });
  response.on("close", () => !response.writableFinished && upstream.destroy());
  request.pipe(upstream);
}
