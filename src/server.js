import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { FakeOpenCode } from "./fake-opencode.js";
import { Furnace, LIMITS, OPENERS } from "./furnace.js";
import { launchOpenCode } from "./opencode.js";

const ROOT = join(import.meta.dirname, "..");
const PAGES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/fire.js": ["fire.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
};

/** Returns an error message for a bad request, or the options to start with. */
export function parseStart(body, models) {
  const { model, lanes, budget } = body ?? {};
  if (model !== "all" && !models.includes(model)) return { error: "Pick one of the free models." };
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > LIMITS.lanes) {
    return { error: `Use between 1 and ${LIMITS.lanes} logs.` };
  }
  if (!Number.isInteger(budget) || budget < LIMITS.minBudget || budget > LIMITS.maxBudget) {
    return { error: "Set a budget between 1,000 and 1,000,000 tokens." };
  }
  return { options: { models: model === "all" ? models : [model], lanes, budget } };
}

export function createApp({ client, furnace, demo }) {
  const viewers = new Set();
  const broadcast = (event, data) => {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const viewer of viewers) viewer.write(frame);
  };

  // Batch the token stream so the page gets at most ~16 updates a second.
  let pending = [];
  const flush = setInterval(() => {
    if (pending.length === 0) return;
    const text = [];
    for (const piece of pending) text[piece.lane] = (text[piece.lane] ?? "") + piece.text;
    pending = [];
    broadcast("text", { text, burned: furnace.burned });
  }, 60);
  flush.unref();
  furnace.on("text", (piece) => pending.push(piece));
  furnace.on("change", () => broadcast("state", furnace.snapshot()));

  const server = createServer(async (request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      // Only this page may control the fire: reject DNS rebinding and other sites.
      const { host, origin } = request.headers;
      if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host ?? "") || (origin && origin !== `http://${host}`)) {
        return reply(403, { error: "Open this page from localhost." });
      }
      const { pathname } = new URL(request.url, `http://${host}`);
      const route = `${request.method} ${pathname}`;

      if (route === "GET /events") {
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        response.write(`event: state\ndata: ${JSON.stringify(furnace.snapshot())}\n\n`);
        viewers.add(response);
        response.on("close", () => {
          viewers.delete(response);
          // Nobody is watching, so stop spending tokens. The delay allows a page reload.
          setTimeout(() => viewers.size === 0 && furnace.stop(), 3_000).unref();
        });
        return;
      }
      if (route === "GET /setup") return reply(200, { models: await client.freeModels(), openers: OPENERS, demo });
      if (route === "POST /stop") {
        furnace.stop();
        return reply(200, furnace.snapshot());
      }
      if (route === "POST /start") {
        const { error, options } = parseStart(await readJson(request), await client.freeModels());
        if (error) return reply(400, { error });
        try {
          furnace.start(options);
        } catch (conflict) {
          return reply(409, { error: conflict.message });
        }
        return reply(200, furnace.snapshot());
      }
      if (request.method === "GET" && Object.hasOwn(PAGES, pathname)) {
        const [file, type] = PAGES[pathname];
        response.writeHead(200, { "content-type": type, "cache-control": "no-cache" });
        return response.end(await readFile(join(ROOT, "public", file)));
      }
      reply(404, { error: "Not found." });
    } catch (error) {
      console.error(error);
      if (!response.headersSent) reply(500, { error: error.message });
    }
  });
  return server;
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10_000) return null;
  }
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

async function main() {
  const demo = process.argv.includes("--demo");
  const { client, close } = demo
    ? { client: new FakeOpenCode(), close() {} }
    : await launchOpenCode(join(ROOT, ".opencode-home"));
  const furnace = new Furnace(client);
  const abort = new AbortController();

  const shutdown = (code = 0) => {
    abort.abort();
    close();
    process.exit(code);
  };
  process.on("SIGINT", () => shutdown());
  process.on("SIGTERM", () => shutdown());

  (async () => {
    for await (const event of client.events(abort.signal)) furnace.handle(event);
    throw new Error("OpenCode closed its event stream.");
  })().catch((error) => {
    if (abort.signal.aborted) return;
    console.error(error.message);
    shutdown(1);
  });

  const port = Number(process.env.PORT ?? 4242);
  const server = createApp({ client, furnace, demo });
  server.once("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is taken. Try PORT=4243 pnpm start.` : error.message);
    shutdown(1);
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`Token bonfire${demo ? " (demo, no real tokens)" : ""}: http://localhost:${port}`);
  });
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
