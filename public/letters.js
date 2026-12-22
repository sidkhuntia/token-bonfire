import * as THREE from "three";

const CAPACITY = 1400;
const EMBERS = 420;
const GRID = 12;
const CELL = 64;
const GLYPHS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));

function atlas() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = GRID * CELL;
  const context = canvas.getContext("2d");
  context.font = `700 ${CELL * 0.72}px ui-monospace, Menlo, Consolas, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#fff";
  GLYPHS.forEach((glyph, i) => context.fillText(glyph, ((i % GRID) + 0.5) * CELL, (Math.floor(i / GRID) + 0.54) * CELL));
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

// The graphics card moves every letter. JavaScript only writes where and when each one starts.
const letterVertex = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec4 aSeed;
  attribute vec2 aStart;
  uniform float uTime, uHeight;
  varying vec2 vUv;
  varying float vFlight, vAge;

  void main() {
    float age = uTime - aStart.x;
    float flightTime = 0.85 + aSeed.x * 0.5;
    float riseTime = 1.1 + aSeed.y * 1.3;
    float flight = clamp(age / flightTime, 0.0, 1.0);
    float rise = clamp((age - flightTime) / riseTime, 0.0, 1.0);

    float angle = aSeed.z * 6.2832;
    float ring = 0.12 + 0.4 * aSeed.w;
    vec3 mouth = vec3(cos(angle) * ring, 0.45 + aSeed.y * 0.3, sin(angle) * ring);
    vec3 spot = mix(aFrom, mouth, flight * flight * (3.0 - 2.0 * flight));
    spot.y += sin(flight * 3.1416) * (0.75 + aSeed.w * 0.7);
    spot += (vec3(aSeed.w, aSeed.x, aSeed.y) - 0.5) * sin(flight * 3.1416) * 0.5;

    if (rise > 0.0) {
      float spin = angle + rise * (3.5 + aSeed.x * 3.0);
      float swing = ring * (1.0 - rise * 0.5) + rise * rise * (0.35 + aSeed.w * 0.6);
      spot = vec3(cos(spin) * swing, mouth.y + rise * uHeight * (0.7 + aSeed.x * 0.65), sin(spin) * swing);
    }

    float alive = step(0.0, age) * step(rise, 0.999);
    float size = mix(0.13, 0.2, flight) * (0.8 + aSeed.x * 0.5) * smoothstep(0.0, 0.1, age) * (1.0 - rise * rise * 0.65) * alive;
    float tilt = (aSeed.z - 0.5) * 0.9 * flight + rise * (aSeed.w - 0.5) * 3.0;
    vec2 corner = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * position.xy * size;
    gl_Position = projectionMatrix * (viewMatrix * vec4(spot, 1.0) + vec4(corner, 0.0, 0.0));

    vec2 cell = vec2(mod(aStart.y, ${GRID}.0), floor(aStart.y / ${GRID}.0));
    vUv = (cell + vec2(uv.x, 1.0 - uv.y)) / ${GRID}.0;
    vFlight = flight;
    vAge = rise;
  }`;

const letterFragment = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec2 vUv;
  varying float vFlight, vAge;
  void main() {
    float ink = texture2D(uAtlas, vUv).a;
    if (ink < 0.08) discard;
    vec3 paper = vec3(0.95, 0.86, 0.68);
    vec3 fire = mix(vec3(2.6, 1.9, 0.95), vec3(2.2, 0.75, 0.12), smoothstep(0.0, 0.45, vAge));
    fire = mix(fire, vec3(0.75, 0.07, 0.015), smoothstep(0.4, 0.95, vAge));
    vec3 colour = mix(paper, fire, smoothstep(0.45, 0.85, vFlight));
    gl_FragColor = vec4(colour, ink * (1.0 - smoothstep(0.72, 1.0, vAge)));
  }`;

const emberVertex = /* glsl */ `
  attribute vec4 aSeed;
  attribute vec2 aStart;
  uniform float uTime, uHeight, uScale;
  varying float vAge;
  void main() {
    float life = 1.4 + aSeed.x * 2.6;
    float age = (uTime - aStart.x) / life;
    vAge = clamp(age, 0.0, 1.0);
    float angle = aSeed.y * 6.2832 + sin(uTime * 1.7 + aSeed.z * 20.0) * 0.5 * vAge;
    float out_ = 0.2 + aSeed.z * 0.4 + vAge * (0.3 + aSeed.w * 1.5) * aStart.y;
    vec3 spot = vec3(cos(angle) * out_, 0.35 + (1.0 - pow(1.0 - vAge, 1.7)) * (uHeight * 0.75 + aSeed.w * 2.6), sin(angle) * out_);
    spot.x += sin(uTime * 2.3 + aSeed.w * 30.0) * 0.16 * vAge;
    vec4 view = viewMatrix * vec4(spot, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = step(0.0, age) * step(age, 0.999) * uScale * (0.018 + aSeed.x * 0.022) / -view.z;
  }`;

const emberFragment = /* glsl */ `
  varying float vAge;
  void main() {
    float dot_ = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
    vec3 colour = mix(vec3(3.2, 1.5, 0.4), vec3(1.3, 0.16, 0.02), vAge);
    gl_FragColor = vec4(colour, dot_ * (1.0 - vAge * vAge));
  }`;

const instanced = (size, count) => new THREE.InstancedBufferAttribute(new Float32Array(size * count), size).setUsage(THREE.DynamicDrawUsage);
const buffer = (size, count) => new THREE.BufferAttribute(new Float32Array(size * count), size).setUsage(THREE.DynamicDrawUsage);

export class Letters {
  #recent = new Map();
  #next = 0;
  #nextEmber = 0;
  #owedEmbers = 0;

  constructor() {
    this.uniforms = { uTime: { value: 0 }, uHeight: { value: 1 }, uAtlas: { value: atlas() }, uScale: { value: 1000 } };
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute("position", quad.attributes.position);
    geometry.setAttribute("uv", quad.attributes.uv);
    this.from = instanced(3, CAPACITY);
    this.seed = instanced(4, CAPACITY);
    this.start = instanced(2, CAPACITY);
    this.start.array.fill(-1e4);
    geometry.setAttribute("aFrom", this.from).setAttribute("aSeed", this.seed).setAttribute("aStart", this.start);
    geometry.instanceCount = CAPACITY;
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: letterVertex, fragmentShader: letterFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;

    const points = new THREE.BufferGeometry();
    this.emberSeed = buffer(4, EMBERS);
    this.emberStart = buffer(2, EMBERS);
    this.emberStart.array.fill(-1e4);
    points.setAttribute("position", new THREE.BufferAttribute(new Float32Array(EMBERS * 3), 3));
    points.setAttribute("aSeed", this.emberSeed).setAttribute("aStart", this.emberStart);
    this.embers = new THREE.Points(points, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: emberVertex, fragmentShader: emberFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.embers.frustumCulled = false;
    this.embers.renderOrder = 4;
  }

  feed(source, text) {
    const queue = this.#recent.get(source) ?? { letters: [], owed: 0 };
    for (const letter of text) {
      const glyph = letter.charCodeAt(0) - 33;
      if (glyph >= 0 && glyph < GLYPHS.length) queue.letters.push(glyph);
    }
    // A fast model writes more letters than a fire can show, so keep the newest.
    queue.letters = queue.letters.slice(-150);
    this.#recent.set(source, queue);
  }

  burst(count, time) {
    for (let i = 0; i < count; i++) this.#ember(time + Math.random() * 0.12, 1.6);
  }

  #ember(time, spread) {
    const i = this.#nextEmber++ % EMBERS;
    this.emberSeed.setXYZW(i, Math.random(), Math.random(), Math.random(), Math.random());
    this.emberStart.setXY(i, time, spread);
    this.emberSeed.needsUpdate = this.emberStart.needsUpdate = true;
  }

  update(elapsed, time, heat, height, mouth) {
    this.uniforms.uTime.value = time;
    this.uniforms.uHeight.value = height;
    this.uniforms.uScale.value = innerHeight * Math.min(devicePixelRatio, 2) * 1.45;

    for (const [source, queue] of this.#recent) {
      if (queue.letters.length === 0) continue;
      queue.owed += elapsed * Math.min(130, 25 + queue.letters.length * 2.2);
      const from = mouth(source);
      while (queue.owed >= 1 && queue.letters.length > 0) {
        queue.owed--;
        const i = this.#next++ % CAPACITY;
        this.from.setXYZ(i, from.x, from.y, from.z);
        this.seed.setXYZW(i, Math.random(), Math.random(), Math.random(), Math.random());
        this.start.setXY(i, time + Math.random() * 0.05, queue.letters.shift());
        this.from.needsUpdate = this.seed.needsUpdate = this.start.needsUpdate = true;
      }
    }

    this.#owedEmbers += elapsed * (5 + 70 * heat);
    for (; this.#owedEmbers >= 1; this.#owedEmbers--) this.#ember(time, 1);
  }
}
