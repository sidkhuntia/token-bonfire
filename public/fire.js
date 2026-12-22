// Flames made of letters, picked from whatever the models wrote last.
const STOPS = [
  [255, 248, 214], [255, 220, 120], [255, 168, 56], [246, 104, 28], [190, 48, 20], [96, 34, 26], [52, 58, 54],
];
const SHADES = 24;
const CELL = 26;
const IDLE_LETTERS = [..."lightme"];

const shade = (index) => {
  const at = (index / (SHADES - 1)) * (STOPS.length - 1);
  const from = STOPS[Math.floor(at)];
  const to = STOPS[Math.min(STOPS.length - 1, Math.floor(at) + 1)];
  return `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * (at % 1))).join(" ")})`;
};

export class Fire {
  #context;
  #canvas;
  #sprites = new Map();
  #sparks = [];
  #letters = [];
  #fedAt = 0;
  #owed = 0;
  #glow = 0;
  #last = 0;
  #still = matchMedia("(prefers-reduced-motion: reduce)");

  /** Sparks start on `base` and burn out before they reach `ceiling`. */
  constructor(canvas, base, ceiling) {
    this.#canvas = canvas;
    this.#context = canvas.getContext("2d");
    this.base = base;
    this.ceiling = ceiling;
    this.heat = 0;
    const resize = () => {
      this.ratio = Math.min(devicePixelRatio, 2);
      canvas.width = innerWidth * this.ratio;
      canvas.height = innerHeight * this.ratio;
    };
    addEventListener("resize", resize);
    resize();
    requestAnimationFrame((now) => this.#frame(now));
  }

  feed(text) {
    for (const char of text) if (char.trim()) this.#letters.push(char);
    this.#letters = this.#letters.slice(-240);
    this.#fedAt = performance.now();
  }

  // One strip per letter with every shade drawn once: far cheaper than fillText per spark.
  #sprite(char) {
    let strip = this.#sprites.get(char);
    if (!strip) {
      strip = document.createElement("canvas");
      strip.width = CELL * 2 * SHADES;
      strip.height = CELL * 2;
      const context = strip.getContext("2d");
      context.font = `600 ${CELL * 1.5}px ui-monospace, Menlo, monospace`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      for (let i = 0; i < SHADES; i++) {
        context.fillStyle = shade(i);
        context.fillText(char, CELL * (2 * i + 1), CELL);
      }
      this.#sprites.set(char, strip);
    }
    return strip;
  }

  #spawn(char, bed, now) {
    // Averaging two randoms bunches sparks in the middle, which gives the flame its peak.
    const across = (Math.random() + Math.random()) / 2 - 0.5;
    const middle = 1 - Math.abs(across) * 2;
    const span = 0.8 + middle * 0.9 + Math.random() * 0.5;
    // Two slow waves make tongues that lick at different heights.
    const tongue = 0.72 + 0.2 * Math.sin(across * 17 + now / 310) + 0.08 * Math.sin(across * 41 - now / 170);
    const headroom = Math.max(80, bed.top - this.ceiling.getBoundingClientRect().bottom - 30);
    const height = Math.min(headroom, 480) * (0.35 + 0.65 * this.heat) * (0.22 + 0.78 * middle) * tongue;
    this.#sparks.push({
      char,
      x: bed.left + bed.width * (0.5 + across * 0.94),
      y: bed.top + 8,
      pull: -across,
      rise: (height * (0.6 + Math.random() * 0.4)) / span,
      life: 0,
      span,
      size: 8 + middle * 4 + Math.random() * 5,
      phase: Math.random() * 6.28,
    });
  }

  #frame(now) {
    requestAnimationFrame((next) => this.#frame(next));
    const elapsed = Math.min((now - this.#last) / 1000, 0.05);
    this.#last = now;
    const context = this.#context;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, innerWidth, innerHeight);
    const bed = this.base.getBoundingClientRect();
    this.#glow += (this.heat - this.#glow) * Math.min(1, elapsed * 2);
    this.#drawGlow(context, bed);
    if (this.#still.matches) {
      this.#sparks = [];
      return;
    }

    const fed = this.heat > 0 && now - this.#fedAt < 1200;
    const letters = fed ? this.#letters : IDLE_LETTERS;
    this.#owed += elapsed * (fed ? 180 + 420 * this.heat : 9);
    for (; this.#owed >= 1; this.#owed--) {
      this.#spawn(letters[Math.floor(Math.random() * letters.length)], bed, now);
    }

    const alive = [];
    for (const spark of this.#sparks) {
      spark.life += elapsed;
      const age = spark.life / spark.span;
      if (age >= 1) continue;
      alive.push(spark);
      spark.y -= spark.rise * elapsed;
      spark.x += (spark.pull * bed.width * 0.3 + Math.sin(now / 260 + spark.phase + spark.y / 50) * 26) * elapsed;
      const size = spark.size * (1.15 - age * 0.6);
      context.globalAlpha = Math.min(1, age * 10) * (1 - age ** 3) * 0.95;
      const column = Math.floor(age * SHADES) * CELL * 2;
      context.drawImage(this.#sprite(spark.char), column, 0, CELL * 2, CELL * 2, spark.x - size, spark.y - size, size * 2, size * 2);
    }
    context.globalAlpha = 1;
    this.#sparks = alive;
  }

  #drawGlow(context, bed) {
    if (this.#glow < 0.01) return;
    const x = bed.left + bed.width / 2;
    const radius = 260 + 420 * this.#glow;
    const glow = context.createRadialGradient(x, bed.top, 0, x, bed.top, radius);
    glow.addColorStop(0, `rgb(255 120 30 / ${0.3 * this.#glow + 0.08})`);
    glow.addColorStop(1, "rgb(255 90 20 / 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, innerWidth, innerHeight);
  }
}
