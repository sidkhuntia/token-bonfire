import { drawLabels } from "../public/labels.js";
import { Scene } from "../public/scene.js";

const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const places = new Intl.DisplayNames("en", { type: "region" });
const placeName = (code) => (code === "XX" ? "Somewhere on Earth" : (places.of(code) ?? code));
const plural = (count, one, many) => `${number.format(count)} ${count === 1 ? one : many}`;
const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};

const LEAVES_AFTER = 120_000;
const ACTIVE_FOR = 9_000;

let world = null;
let online = false;
let here = new Map();
let recent = [];
let view = "countries";

let scene = null;
try {
  scene = new Scene($("scene"), { world: true });
} catch (error) {
  console.warn("No 3D here:", error.message);
}

function flag(code) {
  const image = new Image(32, 24);
  image.className = "flag";
  image.src = `/flags/${code.toLowerCase()}.svg`;
  image.alt = "";
  return image;
}

// The total turns over like a railway board: only the digits that changed flip.
function drawTotal(total) {
  const text = number.format(total);
  const board = $("burned");
  if (board.getAttribute("aria-label") === text && board.firstElementChild) return;
  board.setAttribute("aria-label", text);
  board.classList.toggle("long", text.length > 10);
  const old = [...board.children].map((cell) => cell.textContent);
  board.replaceChildren(
    ...[...text].map((character, index) => {
      const cell = document.createElement("i");
      cell.textContent = character;
      const before = old[old.length - (text.length - index)];
      if (before !== character) cell.className = "flip";
      return cell;
    }),
  );
}

// War and Peace is about 780,000 tokens and a haiku about 25.
function funFact(tokens) {
  if (tokens === 0) return "";
  const books = tokens / 780_000;
  if (books < 1) return `That's about ${plural(Math.max(1, Math.round(tokens / 25)), "haiku", "haikus")}.`;
  return `That's about ${plural(Math.round(books), "copy", "copies")} of War and Peace.`;
}

function crowdText() {
  if (!world) return online ? "Walking to the fire." : "Looking for the fire.";
  const { people, countries, watching } = world.totals;
  if (people === 0) return "The fire is waiting for its first spark.";
  const from = countries > 0 ? ` from ${plural(countries, "country", "countries")}` : "";
  const eyes = watching > 1 ? ` ${number.format(watching)} watching now.` : "";
  return `${plural(people, "camper", "campers")}${from}.${eyes}`;
}

let drawn = "";
function drawBoard(flipAll = false) {
  const { countries, campers } = world;
  const leader = countries.find((country) => country.code !== "XX");
  setText($("leader"), leader ? `${placeName(leader.code)} leads the world` : "Nobody leads yet");

  const rows = (view === "countries" ? countries.filter((country) => country.people > 0 || country.tokens > 0) : campers).slice(0, 10);
  const signature = JSON.stringify([view, rows]);
  if (signature === drawn && !flipAll) return;
  drawn = signature;
  if (rows.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No one has burned a token yet. Your country could be first.";
    return $("ranks").replaceChildren(empty);
  }
  const before = [...$("ranks").children].map((row) => row.dataset.id);
  $("ranks").replaceChildren(
    ...rows.map((row, index) => {
      const item = document.createElement("li");
      const id = row.code ?? row.key;
      item.dataset.id = id;
      item.style.setProperty("--row", index);
      if (flipAll || before[index] !== id) item.className = "flip";
      const rank = document.createElement("em");
      rank.textContent = index + 1;
      const who = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = row.code ? placeName(row.code) : row.name;
      const detail = document.createElement("small");
      detail.textContent = row.code ? plural(row.people, "camper", "campers") : row.agent;
      who.append(name, detail);
      const tokens = document.createElement("b");
      tokens.textContent = short.format(row.tokens);
      item.append(rank, flag(row.code ?? row.country), who, tokens);
      return item;
    }),
  );
}

function tick(burns) {
  for (const { name, country, tokens } of burns.slice(-3)) {
    const item = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = `${name} burned ${number.format(tokens)}`;
    item.append(flag(country), text);
    $("ticker").prepend(item);
  }
  while ($("ticker").children.length > 3) $("ticker").lastChild.remove();
}

function drawPeople() {
  const now = Date.now();
  for (const [key, camper] of here) if (now - camper.seen > LEAVES_AFTER) here.delete(key);
  scene?.setSources([...here.values()].map((camper) => ({
    id: camper.key, name: camper.name, flag: camper.country, burned: camper.tokens, active: now - camper.seen < ACTIVE_FOR ? 1 : 0,
  })));
  recent = recent.filter((burn) => now - burn.at < 8_000);
  const speed = recent.reduce((sum, burn) => sum + burn.tokens, 0) / 8;
  // A world fire swings from one person typing to thousands of agents, so heat follows the logarithm.
  if (scene) scene.heat = recent.length > 0 ? Math.min(1, 0.36 + Math.log10(1 + speed) * 0.13) : here.size > 0 ? 0.26 : 0.17;
}

function receive(message) {
  world = message;
  const now = Date.now();
  here = new Map(world.here.map((camper) => [camper.key, { ...camper, seen: now - camper.ago }]));
  for (const burn of world.burns) recent.push({ at: now, tokens: burn.tokens });
  scene?.setCountries(world.countries);
  drawPeople();
  for (const { key, name, country, tokens } of world.burns) {
    if (!here.has(key)) continue;
    scene?.toss(key, tokens);
    scene?.lanterns.flash(country);
    // The site never receives what agents write, so the flames spell out who is burning.
    const words = `${placeName(country)} ${name} `;
    scene?.write(key, words.repeat(1 + Math.min(4, Math.floor(Math.log10(1 + tokens)))));
  }
  tick(world.burns);
  drawTotal(world.totals.tokens);
  setText($("crowd"), crowdText());
  setText($("fact"), funFact(world.totals.tokens));
  drawBoard();
}

// Live connection

let retry = 1_000;
function connectWorld() {
  const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/live`);
  const beat = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send("ping"), 30_000);
  socket.addEventListener("open", () => {
    online = true;
    retry = 1_000;
  });
  socket.addEventListener("message", ({ data }) => data !== "pong" && receive(JSON.parse(data)));
  socket.addEventListener("close", () => {
    clearInterval(beat);
    online = false;
    setText($("crowd"), "Lost sight of the fire. Finding it again.");
    setTimeout(connectWorld, retry * (0.7 + Math.random() * 0.6));
    retry = Math.min(30_000, retry * 2);
  });
}

// Controls

for (const button of document.querySelectorAll(".switch button")) {
  button.addEventListener("click", () => {
    for (const other of button.parentElement.children) other.setAttribute("aria-pressed", String(other === button));
    view = button.dataset.view;
    if (world) drawBoard(true);
  });
}

function drawJoin() {
  const program = $("agent").value;
  // Only these can be run unattended.
  const canBurn = program === "claude" || program === "codex";
  $("mode-field").hidden = !canBurn;
  const burning = canBurn && $("mode").value === "burn";
  $("rate-field").hidden = !burning;
  const join = [burning ? "burn" : "join", program, ...(burning ? ["--rate", $("rate").value] : [])].filter(Boolean).join(" ");
  setText($("how"), burning ? "Run this in your terminal:" : program ? "Run this in your terminal instead of the usual command:" : "Run this, then put http://localhost:4242/to/ in front of your app's API address:");
  setText($("what"), burning ? "It writes campfire stories one after another until you press Ctrl+C or reach your usage limit. This spends your real quota, and real money on a pay-per-token API key." : "Your agent works as usual while its tokens join the fire.");
  setText($("command"), `npx -y ${location.origin}/${__PACKAGE__} ${join}`);
  setText($("forget-from"), join);
  setText($("copy"), "Copy");
}
$("agent").addEventListener("change", drawJoin);
$("mode").addEventListener("change", drawJoin);
$("rate").addEventListener("change", drawJoin);
$("open-join").addEventListener("click", () => {
  drawJoin();
  $("join").showModal();
});
$("join").addEventListener("click", (event) => event.target === $("join") && event.clientX < $("join").getBoundingClientRect().left && $("join").close());
$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("command").textContent);
    setText($("copy"), "Copied");
  } catch {
    getSelection().selectAllChildren($("command"));
    setText($("copy"), "Selected. Press Cmd or Ctrl and C");
  }
});

function animate() {
  requestAnimationFrame(animate);
  drawLabels($("labels"), scene?.labels() ?? []);
}
setInterval(drawPeople, 1_000);
connectWorld();
animate();
