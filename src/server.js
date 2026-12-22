import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { LIMITS } from "./furnace.js";
import { forward, parseTarget } from "./proxy.js";

const PUBLIC = join(import.meta.dirname, "..", "public");
const THREE = join(dirname(fileURLToPath(import.meta.resolve("three"))), "..");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

/** Returns an error message for a bad request, or the options to start with. */
export function parseStart(body, models) {
  const { model, lanes, budget } = body ?? {};
  if (model !== "all" && !models.includes(model)) return { error: "Pick one of the free models." };
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > LIMITS.lanes) {
    return { error: `Run between 1 and ${LIMITS.lanes} stories at once.` };
  }
  if (!Number.isInteger(budget) || budget < LIMITS.minBudget || budget > LIMITS.maxBudget) {
    return { error: "Set a budget between 1,000 and 1,000,000 tokens." };
  }
  return { options: { models: model === "all" ? models : [model], lanes, budget } };
}

/** Checks a hand-reported burn: { source, model?, input?, output?, text? }. */
export function parseBurn(body) {
  const { source, model = null, input = 0, output = 0, text = "" } = body ?? {};
  const isCount = (value) => Number.isInteger(value) && value >= 0 && value <= 1e9;
  if (typeof source !== "string" || !source.trim()) return { error: "Say who is burning: set source to a name." };
  if (!isCount(input) || !isCount(output)) return { error: "input and output must be whole numbers of tokens." };
  if (typeof text !== "string" || (model !== null && typeof model !== "string")) return { error: "text and model must be strings." };
  if (!input && !output && !text) return { error: "Report input, output or text." };
  return { burn: { source: source.trim().slice(0, 24), model: model?.slice(0, 80) ?? null, input, output, text } };
}

/**
 * `loop` starts OpenCode the first time someone asks for the free models:
 * { furnace(), models() } or null when the loop is unavailable.
 */
export function createApp({ hearth, loop, demo = false }) {
  const viewers = new Set();
  const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const broadcast = (event, data) => {
    for (const viewer of viewers) viewer.write(frame(event, data));
  };

  // Batch updates so the page redraws at most ~16 times a second.
  let texts = {};
  let changed = false;
  const flush = setInterval(() => {
    if (Object.keys(texts).length > 0) broadcast("text", texts);
    if (changed || Object.keys(texts).length > 0) broadcast("burn", hearth.snapshot());
    texts = {};
    changed = false;
  }, 60);
  flush.unref();
  hearth.on("text", ({ source, text }) => (texts[source] = ((texts[source] ?? "") + text).slice(-600)));
  hearth.on("toss", (toss) => broadcast("toss", toss));
  hearth.on("change", () => (changed = true));

  let furnace = null;
  const useLoop = async () => {
    const { furnace: next, models } = await loop();
    if (next !== furnace) {
      furnace = next;
      furnace.on("change", () => broadcast("loop", next.snapshot()));
    }
    return { furnace, models: await models() };
  };

  const server = createServer(async (request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      // Programs on this computer may use the proxy. Websites may not: this
      // stops DNS rebinding and other sites from reaching it through a browser.
      const { host, origin, "sec-fetch-site": site } = request.headers;
      const ownPage = !origin || origin === `http://${host}`;
      if (!/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host ?? "") || !ownPage || site === "cross-site" || site === "same-site") {
        return reply(403, { error: "Only programs on this computer can use the bonfire." });
      }

      if (/^\/(to|as)\//.test(request.url)) {
        const target = parseTarget(request.url, request.headers);
        if (!target) return reply(400, { error: "Use /to/ followed by an API address, like /to/api.openai.com/v1." });
        if (target.url.host === host) return reply(400, { error: "That address is the bonfire itself." });
        return forward(target, request, response, hearth);
      }

      const { pathname } = new URL(request.url, `http://${host}`);
      switch (`${request.method} ${pathname}`) {
        case "GET /events":
          response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
          response.write(frame("burn", hearth.snapshot()) + frame("setup", { demo }));
          if (furnace) response.write(frame("loop", furnace.snapshot()));
          viewers.add(response);
          response.on("close", () => {
            viewers.delete(response);
            // Nobody is watching, so stop the story loop. The delay allows a page reload.
            setTimeout(() => viewers.size === 0 && furnace?.stop(), 3_000).unref();
          });
          return;
        case "POST /burn": {
          const { error, burn } = parseBurn(await readJson(request));
          if (error) return reply(400, { error });
          const call = hearth.open(burn);
          call.text(burn.text);
          if (burn.input || burn.output) call.usage({ input: burn.input, output: burn.output, cacheRead: 0, cacheWrite: 0 });
          call.close();
          return reply(200, { burned: hearth.snapshot().burned });
        }
        case "GET /loop/models":
          return reply(200, { models: (await useLoop()).models });
        case "POST /loop/start": {
          const current = await useLoop();
          const { error, options } = parseStart(await readJson(request), current.models);
          if (error) return reply(400, { error });
          try {
            current.furnace.start(options);
          } catch (conflict) {
            return reply(409, { error: conflict.message });
          }
          return reply(200, current.furnace.snapshot());
        }
        case "POST /loop/stop":
          furnace?.stop();
          return reply(200, {});
      }
      if (request.method === "GET") return await sendFile(pathname, response, reply);
      reply(404, { error: "Not found." });
    } catch (error) {
      console.error(error.message);
      if (response.headersSent) response.destroy();
      else reply(500, { error: error.message });
    }
  });

  // Codex tries a websocket first and falls back to plain HTTP on this answer.
  server.on("upgrade", (_, socket) => {
    socket.on("error", () => {});
    socket.end("HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  });
  // Long agent replies must not be cut off.
  server.requestTimeout = 0;
  return server;
}

async function sendFile(pathname, response, reply) {
  const vendored = pathname.startsWith("/three/");
  // The page builds its connect commands with the same code as the launcher.
  const root = vendored ? THREE : pathname === "/agents.js" ? import.meta.dirname : PUBLIC;
  const path = pathname === "/" ? "index.html" : normalize(pathname.slice(vendored ? "/three/".length : 1));
  const type = TYPES[extname(path)];
  if (!type || path.startsWith("..")) return reply(404, { error: "Not found." });
  try {
    const body = await readFile(join(root, path));
    response.writeHead(200, { "content-type": type, "cache-control": "no-cache" });
    response.end(body);
  } catch {
    reply(404, { error: "Not found." });
  }
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) return null;
  }
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
