import { connect } from "/agents.js";
import { COLOURS } from "./campers.js";
import { Scene } from "./scene.js";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};

let fire = { burned: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, sources: [] };
let loop = null;
let demo = false;
let offline = false;
let loaded = false;
let samples = [];
let shown = 0;

// Counting still works on machines that cannot draw the scene.
let scene = null;
try {
  scene = new Scene($("scene"));
} catch (error) {
  console.warn("No 3D here:", error.message);
}

function outputRate() {
  const now = performance.now();
  samples = samples.filter((sample) => now - sample.at < 3_000);
  if (samples.length < 2) return 0;
  return Math.max(0, ((samples.at(-1).output - samples[0].output) / Math.max(800, now - samples[0].at)) * 1_000);
}

const list = new Intl.ListFormat("en", { type: "conjunction" });

function statusText(active, speed) {
  if (offline) return "Lost the bonfire. Start it again in your terminal.";
  if (!loaded) return "Warming up.";
  if (active.length > 0) {
    const names = list.format(active.slice(0, 3).map((source) => source.name));
    return speed >= 1 ? `${names}: ${number.format(Math.round(speed))} tokens a second.` : `${names}: thinking.`;
  }
  if (fire.sources.length === 0) return "Nothing is burning yet. Connect an agent to feed the fire.";
  return "The fire is dying down.";
}

function render() {
  const active = fire.sources.filter((source) => source.active > 0);
  const speed = outputRate();
  if (scene) {
    scene.heat = offline ? 0 : active.length > 0 ? Math.min(1, 0.34 + Math.log10(1 + speed) * 0.22) : 0.17;
  }
  setText($("status"), statusText(active, speed));
  const parts = [];
  if (fire.burned > 0) {
    parts.push(`${short.format(fire.input + fire.cacheWrite)} in`, `${short.format(fire.output)} out`);
    if (fire.cacheRead > 0) parts.push(`${short.format(fire.cacheRead)} from cache`);
  }
  setText($("breakdown"), `${parts.join(", ")}${demo ? `${parts.length ? ". " : ""}Demo: these agents are made up.` : ""}`);
  renderSources();
  renderLoop();
}

function renderSources() {
  const rows = $("sources");
  while (rows.children.length > fire.sources.length) rows.lastChild.remove();
  while (rows.children.length < fire.sources.length) {
    const row = document.createElement("li");
    row.append(document.createElement("i"), document.createElement("strong"), document.createElement("b"), document.createElement("span"));
    rows.append(row);
  }
  fire.sources.forEach((source, index) => {
    const [dot, name, tokens, detail] = rows.children[index].children;
    dot.style.setProperty("--colour", COLOURS[Math.min(source.id, 7) % COLOURS.length]);
    setText(name, source.name);
    const total = number.format(source.input + source.output + source.cacheRead + source.cacheWrite);
    setText(tokens, source.estimated ? `about ${total}` : total);
    setText(detail, [source.model, source.requests > 0 && `${number.format(source.requests)} ${source.requests === 1 ? "request" : "requests"}`].filter(Boolean).join(", "));
  });
}

function animate() {
  requestAnimationFrame(animate);
  shown += (fire.burned - shown) * 0.12;
  if (Math.abs(fire.burned - shown) < 1) shown = fire.burned;
  setText($("burned"), number.format(Math.round(shown)));
  const labels = scene?.labels() ?? [];
  const holder = $("labels");
  while (holder.children.length < labels.length) holder.append(document.createElement("div"));
  labels.forEach(({ name, active, x, y, visible }, index) => {
    const label = holder.children[index];
    setText(label, name);
    label.hidden = !visible;
    label.classList.toggle("active", active);
    const half = label.offsetWidth / 2 + 8;
    const inside = Math.min(innerWidth - half, Math.max(half, x));
    label.style.transform = `translate(${inside.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  });
}

// Connecting an agent

const quote = (value) => (/^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`);
let known = new Set();

const RECIPES = {
  claude: { how: "Start Claude Code with:", note: "Works with a Claude subscription or an API key." },
  codex: { how: "Start Codex with:", note: "Works with a ChatGPT login or an API key." },
  opencode: { how: "Start OpenCode with:", note: "Covers OpenCode's own models, Anthropic, OpenAI, Google and OpenRouter." },
  gemini: { how: "Start Gemini CLI with:", note: "Needs a Gemini API key. A Google login skips custom addresses." },
};

function renderConnect() {
  const agent = $("agent").value;
  const base = location.origin;
  $("address-field").hidden = agent !== "address";
  let recipe = RECIPES[agent];
  let command;
  if (recipe) {
    const { args, env } = connect(agent, [], base, {});
    command = [...Object.entries(env).map(([key, value]) => `${key}=${quote(value)}`), agent, ...args.map(quote)].join(" ");
    recipe = { ...recipe, note: `${recipe.note} This applies to one run and leaves your settings alone.` };
  } else if (agent === "sdk") {
    command = Object.entries(connect("", [], base, {}).env).map(([key, value]) => `export ${key}=${value}`).join("\n");
    recipe = { how: "Run this in the terminal where you start your program:", note: "Your program keeps using its own API key." };
  } else if (agent === "address") {
    command = `${base}/to/${$("address").value.trim().replace(/^https:\/\//, "").replace(/\/+$/, "")}`;
    recipe = { how: "Use this as its base URL instead:", note: "Works for anything on this computer that speaks the OpenAI, Anthropic, Gemini or Ollama format, including local servers such as http://localhost:11434." };
  } else {
    command = `curl ${base}/burn -d '{"source": "my script", "input": 1200, "output": 300}'`;
    recipe = { how: "Report tokens after each call:", note: "Add \"text\" to send words into the flames." };
  }
  setText($("how"), recipe.how);
  setText($("command"), command);
  setText($("note"), recipe.note);
  setText($("copy"), "Copy");
}

function announceArrivals() {
  const arrived = fire.sources.filter((source) => !known.has(source.name));
  if ($("connect").open && arrived.length > 0) setText($("arrival"), `${arrived.at(-1).name} is at the fire.`);
}

$("open-connect").addEventListener("click", () => {
  known = new Set(fire.sources.map((source) => source.name));
  setText($("arrival"), "");
  renderConnect();
  $("connect").showModal();
});
$("agent").addEventListener("change", renderConnect);
$("address").addEventListener("input", renderConnect);
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("command").textContent);
    setText($("copy"), "Copied");
  } catch {
    getSelection().selectAllChildren($("command"));
    setText($("copy"), "Selected. Press Cmd or Ctrl and C");
  }
});
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (event) => event.target === dialog && event.clientX < dialog.getBoundingClientRect().left && dialog.close());
}

// The free model loop

let models = null;
let loopMessage = "";

const duration = (ms) => {
  const seconds = Math.max(0, Math.round(ms / 1_000));
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
};

function loopText() {
  if (loopMessage) return loopMessage;
  if (!loop) return "";
  if (loop.burning) return `${number.format(loop.burned)} of ${number.format(loop.budget)} tokens burned.`;
  const wait = loop.limitedUntil - Date.now();
  if (wait > 0) return `OpenCode's free limit is used up. It resets in ${duration(wait)}.`;
  switch (loop.ending?.reason) {
    case "budget": return `Budget gone in ${duration(loop.endedAt - loop.startedAt)}.`;
    case "limit": return "The free limit has reset. You can start again.";
    case "stopped": return `Stopped after ${duration(loop.endedAt - loop.startedAt)}.`;
    case "error": return `The loop stopped: ${loop.ending.message}`;
    default: return "";
  }
}

function renderLoop() {
  const burning = Boolean(loop?.burning);
  for (const id of ["model", "lanes", "budget"]) $(id).disabled = !models || burning;
  $("toggle").disabled = !models || (!burning && loop?.limitedUntil > Date.now());
  setText($("toggle"), burning ? "Stop burning" : "Start burning");
  setText($("loop-status"), loopText());
}

async function request(path, body) {
  const response = await fetch(path, body && { method: "POST", body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

$("open-loop").addEventListener("click", async () => {
  $("loop").showModal();
  if (models) return;
  loopMessage = "Starting OpenCode. This can take a few seconds.";
  renderLoop();
  try {
    ({ models } = await request("/loop/models"));
    $("model").replaceChildren(new Option("Every free model, in turn", "all"), ...models.map((id) => new Option(id, id)));
    loopMessage = "";
  } catch (error) {
    loopMessage = error.message;
  }
  renderLoop();
});
$("toggle").addEventListener("click", async () => {
  loopMessage = "";
  try {
    if (loop?.burning) await request("/loop/stop", {});
    else await request("/loop/start", { model: $("model").value, lanes: Number($("lanes").value), budget: Number($("budget").value) });
  } catch (error) {
    loopMessage = error.message;
  }
  renderLoop();
});

// Live updates

const events = new EventSource("/events");
events.addEventListener("open", () => (offline = false));
events.addEventListener("error", () => {
  offline = true;
  render();
});
events.addEventListener("setup", (event) => {
  ({ demo } = JSON.parse(event.data));
  $("open-loop").hidden = demo;
});
events.addEventListener("burn", (event) => {
  fire = JSON.parse(event.data);
  if (!loaded) shown = fire.burned;
  loaded = true;
  samples.push({ at: performance.now(), output: fire.output });
  scene?.setSources(fire.sources);
  announceArrivals();
});
events.addEventListener("text", (event) => {
  for (const [source, text] of Object.entries(JSON.parse(event.data))) scene?.write(Number(source), text);
});
events.addEventListener("toss", (event) => {
  const { source, tokens } = JSON.parse(event.data);
  scene?.toss(source, tokens);
});
events.addEventListener("loop", (event) => {
  loop = JSON.parse(event.data);
});

setInterval(render, 200);
render();
animate();
