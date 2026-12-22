import { Fire } from "./fire.js";

const $ = (id) => document.getElementById(id);
const controls = { model: $("model"), lanes: $("lanes"), budget: $("budget") };
const fire = new Fire($("fire"), $("logs"), document.querySelector("header"));
const number = new Intl.NumberFormat("en-US");

let state = { burning: false, burned: 0, budget: 0, ending: null, limitedUntil: 0, lanes: [] };
let setup = null;
let shown = 0;
let samples = [];
let problem = "";

const duration = (ms) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
};

function drawLogs() {
  const count = state.burning ? state.lanes.length : Number(controls.lanes.value);
  while ($("logs").children.length > count) $("logs").lastChild.remove();
  while ($("logs").children.length < count) {
    const log = document.createElement("div");
    log.className = "log";
    log.append(document.createElement("span"));
    log.firstChild.textContent = setup?.openers[$("logs").children.length] ?? "";
    $("logs").append(log);
  }
  for (const log of $("logs").children) log.classList.toggle("lit", state.burning);
}

function rate() {
  const now = performance.now();
  samples = samples.filter((sample) => now - sample.at < 3000);
  if (!state.burning || samples.length < 2) return 0;
  const span = Math.max(500, now - samples[0].at);
  return Math.max(0, ((samples.at(-1).burned - samples[0].burned) / span) * 1000);
}

function statusText() {
  if (problem) return problem;
  if (!setup) return "Warming up.";
  if (state.burning) {
    const models = [...new Set(state.lanes.map((lane) => lane.model).filter(Boolean))];
    return `Burning ${models.join(", ")}.`;
  }
  const wait = state.limitedUntil - Date.now();
  if (wait > 0) return `OpenCode's free limit is used up. It resets in ${duration(wait)}.`;
  const took = duration((state.endedAt ?? 0) - state.startedAt);
  switch (state.ending?.reason) {
    case "budget": return `Budget gone in ${took}. ${number.format(state.replies)} stories written, none of them saved.`;
    case "limit": return "The free limit has reset. You can light it again.";
    case "stopped": return `Put out after ${took}.`;
    case "error": return `The fire went out: ${state.ending.message}`;
    default: return "Models write stories in a loop, and the fire eats every word.";
  }
}

const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};

function render() {
  const speed = rate();
  fire.heat = state.burning ? Math.min(1, 0.25 + speed / 400) : 0;
  setText($("status"), statusText());
  const left = Math.max(0, state.budget - state.burned);
  const details = [];
  if (state.burning) details.push(`${number.format(Math.round(speed))} tokens a second, ${number.format(left)} left.`);
  if (setup?.demo) details.push("Demo mode: no real tokens are used.");
  setText($("rate"), details.join(" "));

  const limited = state.limitedUntil > Date.now();
  for (const control of Object.values(controls)) control.disabled = !setup || state.burning;
  $("toggle").disabled = !setup || Boolean(problem) || (!state.burning && limited);
  $("toggle").classList.toggle("stop", state.burning);
  setText($("toggle"), state.burning ? "Put it out" : "Light the fire");
}

function count() {
  shown += (state.burned - shown) * 0.18;
  if (Math.abs(state.burned - shown) < 1) shown = state.burned;
  setText($("burned"), number.format(Math.round(shown)));
  requestAnimationFrame(count);
}

async function post(path, body) {
  const response = await fetch(path, { method: "POST", body: JSON.stringify(body ?? {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
}

$("controls").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    if (state.burning) await post("/stop");
    else {
      await post("/start", {
        model: controls.model.value,
        lanes: Number(controls.lanes.value),
        budget: Number(controls.budget.value),
      });
    }
  } catch (error) {
    setText($("status"), error.message);
  }
});
controls.lanes.addEventListener("change", drawLogs);

const events = new EventSource("/events");
events.addEventListener("open", () => (problem = ""));
events.addEventListener("error", () => {
  state.burning = false;
  problem = "Lost the local server. Start it again with pnpm start.";
  drawLogs();
  render();
});
events.addEventListener("state", (event) => {
  const next = JSON.parse(event.data);
  if (next.startedAt !== state.startedAt) {
    samples = [];
    shown = next.burned;
    $("logs").replaceChildren();
  }
  state = next;
  if (state.burning) {
    controls.lanes.value = state.lanes.length;
    controls.budget.value = state.budget;
  }
  drawLogs();
  render();
});
events.addEventListener("text", (event) => {
  const { text, burned } = JSON.parse(event.data);
  if (!state.burning) return;
  state.burned = burned;
  samples.push({ at: performance.now(), burned });
  text.forEach((piece, lane) => {
    if (!piece) return;
    fire.feed(piece);
    const log = $("logs").children[lane]?.firstChild;
    if (log) log.textContent = (log.textContent + piece.replace(/\s+/g, " ")).slice(-90);
  });
});

try {
  const response = await fetch("/setup");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  controls.model.replaceChildren(
    new Option("Every free model, in turn", "all"),
    ...result.models.map((id) => new Option(id, id)),
  );
  setup = result;
  $("logs").replaceChildren();
} catch (error) {
  problem = `Could not load the free models: ${error.message}`;
}
drawLogs();
render();
count();
setInterval(render, 250);
