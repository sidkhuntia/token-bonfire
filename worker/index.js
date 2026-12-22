import { DurableObject } from "cloudflare:workers";
import { nameFor } from "./names.js";
import { Allowance, parseReport } from "./report.js";

const HERE_MS = 120_000;
const SEATS = 8;
const LISTED = 24;
const UNKNOWN = "XX";

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const campfire = env.CAMPFIRE.get(env.CAMPFIRE.idFromName("world"));

    if (pathname === "/api/live") {
      if (request.headers.get("upgrade") !== "websocket") return json({ error: "Connect with a websocket." }, 426);
      return campfire.fetch(request);
    }
    if (pathname !== "/api/burn" && pathname !== "/api/forget") return json({ error: "Not found." }, 404);
    if (request.method !== "POST") return json({ error: "Use POST." }, 405);
    // Reports come from the bonfire program. A web page could make its visitors send fakes.
    if (request.headers.has("origin")) return json({ error: "Web pages cannot report burns." }, 403);

    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await env.REPORTS.limit({ key: ip })).success) return json({ error: "Too many reports. Slow down." }, 429);
    const text = await request.text();
    let body = null;
    try {
      if (text.length <= 20_000) body = JSON.parse(text);
    } catch {}
    const { error, report } = parseReport(pathname === "/api/forget" ? { ...body, batch: crypto.randomUUID(), burns: [] } : body);
    if (error) return json({ error }, 400);

    const hash = await sha256(report.camper);
    if (pathname === "/api/forget") return json(await campfire.forget(hash));
    const country = (env.DEV && request.headers.get("x-dev-country")) || request.cf?.country || UNKNOWN;
    // T1 is Tor, which has no country.
    return json(await campfire.burn({ ...report, camper: undefined, hash, ip, country: /^[A-Z]{2}$/.test(country) ? country : UNKNOWN }));
  },
};

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** One object holds the whole world's fire, so every viewer sees the same thing. */
export class Campfire extends DurableObject {
  // Addresses live only in this short-lived memory. They are never stored.
  #byCamper = new Allowance(20_000_000);
  #byAddress = new Allowance(60_000_000);
  #burns = new Map();
  #timer = null;

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS campers (
        hash TEXT PRIMARY KEY, country TEXT NOT NULL, agent TEXT NOT NULL,
        tokens INTEGER NOT NULL, last INTEGER NOT NULL, batch TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS campers_by_tokens ON campers (tokens DESC);
      CREATE INDEX IF NOT EXISTS campers_by_last ON campers (last DESC);
      CREATE TABLE IF NOT EXISTS countries (
        code TEXT PRIMARY KEY, tokens INTEGER NOT NULL, people INTEGER NOT NULL
      ) WITHOUT ROWID;
    `);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify(this.#state([])));
    this.#announce();
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage() {}
  webSocketClose(socket) {
    socket.close();
    this.#announce();
  }

  burn({ hash, ip, country, agent, batch, tokens }) {
    const now = Date.now();
    const [camper] = this.sql.exec("SELECT country, batch, tokens FROM campers WHERE hash = ?", hash);
    const who = { name: nameFor(hash), country };
    // A retry of a report that already arrived must not count twice.
    if (tokens === 0 || camper?.batch === batch) return { ...who, tokens: camper?.tokens ?? 0 };

    const allowed = this.#byAddress.take(ip, this.#byCamper.take(hash, tokens, now), now);
    if (allowed === 0) return { ...who, tokens: camper?.tokens ?? 0 };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        `INSERT INTO campers (hash, country, agent, tokens, last, batch) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (hash) DO UPDATE SET country = ?2, agent = ?3, tokens = tokens + ?4, last = ?5, batch = ?6`,
        hash, country, agent, allowed, now, batch,
      );
      const arrived = camper?.country === country ? 0 : 1;
      if (camper && arrived) this.sql.exec("UPDATE countries SET people = people - 1 WHERE code = ?", camper.country);
      this.sql.exec(
        `INSERT INTO countries (code, tokens, people) VALUES (?1, ?2, ?3)
         ON CONFLICT (code) DO UPDATE SET tokens = tokens + ?2, people = people + ?3`,
        country, allowed, arrived,
      );
    });
    const key = hash.slice(0, 12);
    this.#burns.set(key, { key, name: who.name, country, tokens: (this.#burns.get(key)?.tokens ?? 0) + allowed });
    this.#announce();
    return { ...who, tokens: (camper?.tokens ?? 0) + allowed };
  }

  /** Removes a camper. Their tokens stay in the anonymous country total. */
  forget(hash) {
    const [camper] = this.sql.exec("SELECT country FROM campers WHERE hash = ?", hash);
    if (camper) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM campers WHERE hash = ?", hash);
        this.sql.exec("UPDATE countries SET people = people - 1 WHERE code = ?", camper.country);
      });
      this.#announce();
    }
    return { forgotten: Boolean(camper) };
  }

  // At most one update a second, however many people are burning.
  #announce() {
    this.#timer ??= setTimeout(() => {
      this.#timer = null;
      const message = JSON.stringify(this.#state([...this.#burns.values()]));
      this.#burns.clear();
      for (const socket of this.ctx.getWebSockets()) {
        try {
          socket.send(message);
        } catch {}
      }
    }, 1_000);
  }

  #state(burns) {
    const now = Date.now();
    const present = ({ hash, country, agent, tokens, last }) => ({ key: hash.slice(0, 12), name: nameFor(hash), country, agent, tokens, ago: now - last });
    const totals = this.sql
      .exec("SELECT COALESCE(SUM(tokens), 0) AS tokens, COALESCE(SUM(people), 0) AS people, COALESCE(SUM(code <> ? AND people > 0), 0) AS countries FROM countries", UNKNOWN)
      .one();
    return {
      totals: { ...totals, watching: this.ctx.getWebSockets().length },
      countries: this.sql.exec("SELECT code, tokens, people FROM countries ORDER BY tokens DESC LIMIT ?", LISTED).toArray(),
      campers: this.sql.exec("SELECT * FROM campers ORDER BY tokens DESC LIMIT 10").toArray().map(present),
      here: this.sql.exec("SELECT * FROM campers WHERE last > ? ORDER BY last DESC LIMIT ?", now - HERE_MS, SEATS).toArray().map(present),
      burns,
    };
  }
}
