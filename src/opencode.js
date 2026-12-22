import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

const AGENT_CONFIG = {
  $schema: "https://opencode.ai/config.json",
  share: "disabled",
  snapshots: false,
  default_agent: "bonfire",
  agents: {
    bonfire: {
      mode: "primary",
      description: "Writes stories for the fire",
      system:
        "You are a tireless campfire storyteller. Reply only with story prose: no headings, lists, preamble or closing remarks. Always write long. Never use tools.",
      steps: 1,
      permissions: [{ action: "*", resource: "*", effect: "deny" }],
    },
  },
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/**
 * Starts a private OpenCode server in its own home directory. It never sees the
 * user's OpenCode login, API keys, AGENTS.md or plugins, so it cannot spend
 * credits and cannot send personal instructions to a free model.
 */
export async function launchOpenCode(home) {
  const dirs = Object.fromEntries(
    ["config", "data", "state", "cache", "work"].map((name) => [name, join(home, name)]),
  );
  await mkdir(join(dirs.config, "opencode"), { recursive: true });
  await Promise.all(Object.values(dirs).map((dir) => mkdir(dir, { recursive: true })));
  await writeFile(join(dirs.config, "opencode", "opencode.json"), JSON.stringify(AGENT_CONFIG, null, 2));

  const port = await freePort();
  const password = randomBytes(24).toString("hex");
  const child = spawn("opencode", ["serve", "--port", String(port)], {
    cwd: dirs.work,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR ?? "/tmp",
      HOME: home,
      XDG_CONFIG_HOME: dirs.config,
      XDG_DATA_HOME: dirs.data,
      XDG_STATE_HOME: dirs.state,
      XDG_CACHE_HOME: dirs.cache,
      OPENCODE_DISABLE_CLAUDE_CODE: "1",
      OPENCODE_SERVER_PASSWORD: password,
    },
  });

  let stderr = "";
  let failure = null;
  child.stderr.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
  child.once("error", (error) => {
    failure = error.code === "ENOENT" ? new Error("OpenCode is not installed or not on your PATH.") : error;
  });
  child.once("exit", (code) => (failure ??= new Error(`OpenCode exited with code ${code}. ${stderr.trim()}`)));

  const client = new OpenCodeClient(`http://127.0.0.1:${port}`, password);
  const deadline = Date.now() + 20_000;
  while (!(await client.ready())) {
    if (failure) throw failure;
    if (Date.now() > deadline) {
      child.kill();
      throw new Error("OpenCode did not list any free models within 20 seconds. Check your connection.");
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { client, close: () => child.kill() };
}

export class OpenCodeClient {
  #headers;

  constructor(baseUrl, password) {
    this.baseUrl = baseUrl;
    this.#headers = { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}` };
  }

  async #request(method, path, body) {
    const response = await fetch(this.baseUrl + path, {
      method,
      headers: { ...this.#headers, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`OpenCode answered ${response.status} to ${method} ${path}: ${(await response.text()).slice(0, 200)}`);
    }
    const text = await response.text();
    return text ? JSON.parse(text).data : undefined;
  }

  /** The server answers before its model list has loaded, so wait for both. */
  async ready() {
    try {
      return (await this.freeModels()).length > 0;
    } catch {
      return false;
    }
  }

  /** OpenCode's own models whose every listed price is zero. */
  async freeModels() {
    const models = await this.#request("GET", "/api/model");
    return models.filter((model) => model.providerID === "opencode" && isFree(model.cost)).map((model) => model.id);
  }

  async createSession(model) {
    const session = await this.#request("POST", "/api/session", {
      title: "Bonfire",
      agent: "bonfire",
      model: { providerID: "opencode", id: model },
    });
    return session.id;
  }

  prompt(sessionID, text) {
    return this.#request("POST", `/api/session/${sessionID}/prompt`, { text });
  }

  interrupt(sessionID) {
    return this.#request("POST", `/api/session/${sessionID}/interrupt`);
  }

  deleteSession(sessionID) {
    return this.#request("DELETE", `/api/session/${sessionID}`);
  }

  /** Yields every server event until the signal aborts or the server closes the stream. */
  async *events(signal) {
    const response = await fetch(`${this.baseUrl}/api/event`, { headers: this.#headers, signal });
    if (!response.ok) throw new Error(`OpenCode refused the event stream (${response.status}).`);
    let buffer = "";
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (line.startsWith("data:")) yield JSON.parse(line.slice(5));
      }
    }
  }
}

const isFree = (cost) =>
  Array.isArray(cost) &&
  cost.length > 0 &&
  cost.every((tier) => tier.input === 0 && tier.output === 0 && !tier.cache?.read && !tier.cache?.write);
