import * as THREE from "three";

const MAX_LOGS = 11;
const FLIGHT = 0.95;
const BURN_SECONDS = 24;
const UP = new THREE.Vector3(0, 1, 0);

const noiseGlsl = /* glsl */ `
  float hash3(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float lump(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

/** Bark that chars from the fire end, with glowing cracks that breathe. */
function barkMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.95 });
  material.uniforms = { uTime: { value: 0 }, uChar: { value: 0 }, uHeat: { value: 0 }, uSeed: { value: Math.random() * 50 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, material.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vBark;\nuniform float uSeed;\n${noiseGlsl}`)
      .replace("#include <begin_vertex>", /* glsl */ `
        vBark = position + uSeed;
        float ridge = lump(vec3(position.x * 15.0, position.y * 2.2, position.z * 15.0) + uSeed);
        vec3 transformed = position + normal * (ridge - 0.5) * 0.075 * step(abs(normal.y), 0.5);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vBark;\nuniform float uTime, uChar, uHeat;\n${noiseGlsl}`)
      .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        float grain = lump(vBark * vec3(26.0, 3.4, 26.0)) * 0.65 + lump(vBark * vec3(60.0, 14.0, 60.0)) * 0.35;
        diffuseColor.rgb *= 0.12 + smoothstep(0.25, 0.75, grain) * 1.1;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018), uChar * 0.92);`)
      .replace("#include <emissivemap_fragment>", /* glsl */ `#include <emissivemap_fragment>
        float plates = abs(lump(vBark * vec3(7.0, 5.0, 7.0)) - 0.5) * 2.0;
        float crack = smoothstep(0.24, 0.0, plates) * (0.35 + 0.65 * lump(vBark * 3.0 + uTime * 0.35));
        totalEmissiveRadiance += vec3(2.6, 0.42, 0.04) * crack * uChar * (0.35 + uHeat * 1.3);`);
  };
  return material;
}

const geometry = new THREE.CylinderGeometry(0.15, 0.17, 1.9, 36, 20);

export class Logs {
  #logs = [];
  #slot = 0;

  constructor() {
    this.group = new THREE.Group();
    // The fire is never quite empty: a few old logs, already charred.
    for (let i = 0; i < 4; i++) this.#place(this.#create(0.7), 0.9);

    const coals = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.11, 0), new THREE.MeshStandardMaterial({ color: 0x1a0f0a, roughness: 1, emissive: 0xff2c04, flatShading: true }), 70);
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    for (let i = 0; i < 70; i++) {
      const angle = Math.random() * Math.PI * 2;
      const out = Math.sqrt(Math.random()) * 0.95;
      turn.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, 0));
      const size = 0.6 + Math.random();
      matrix.compose(new THREE.Vector3(Math.cos(angle) * out, 0.05 + (0.95 - out) * 0.12, Math.sin(angle) * out), turn, new THREE.Vector3(size, size * 0.7, size));
      coals.setMatrixAt(i, matrix);
    }
    this.coals = coals;
    this.group.add(coals);
  }

  #create(size) {
    const mesh = new THREE.Mesh(geometry, barkMaterial());
    const thick = 0.6 + size * 0.75;
    mesh.scale.set(thick, 0.75 + size * 0.35, thick);
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    const log = { mesh, char: 0, age: 0, flight: null };
    this.#logs.push(log);
    return log;
  }

  // Logs lean together like a tent, each a golden-angle turn from the last.
  #rest(log) {
    const angle = this.#slot++ * 2.39996;
    const lean = 0.78 + Math.random() * 0.2;
    const axis = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const direction = axis.clone().multiplyScalar(-Math.sin(lean)).addScaledVector(UP, Math.cos(lean));
    return {
      position: axis.multiplyScalar(0.52).setY(0.5 * log.mesh.scale.y + 0.06),
      quaternion: new THREE.Quaternion().setFromUnitVectors(UP, direction),
    };
  }

  #place(log, char = 0) {
    const rest = this.#rest(log);
    log.mesh.position.copy(rest.position);
    log.mesh.quaternion.copy(rest.quaternion);
    log.char = char;
  }

  toss(from, size, onLand) {
    const flying = this.#logs.filter((log) => log.flight).length;
    if (flying >= 4) return onLand();
    const log = this.#create(size);
    log.flight = { from: from.clone().setY(1), to: this.#rest(log), at: 0, onLand, spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).normalize() };
    // Let the oldest go out sooner so the pile never outgrows the ring.
    const settled = this.#logs.filter((other) => !other.flight);
    for (const old of settled.slice(0, Math.max(0, this.#logs.length - MAX_LOGS))) old.age = Math.max(old.age, BURN_SECONDS);
  }

  update(elapsed, time, heat) {
    this.coals.material.emissiveIntensity = 0.22 + heat * 0.3 + Math.sin(time * 2.1) * 0.05;
    for (const log of [...this.#logs]) {
      const { mesh, flight } = log;
      const { uTime, uChar, uHeat } = mesh.material.uniforms;
      uTime.value = time;
      uHeat.value = heat;
      uChar.value = log.char;
      if (flight) {
        flight.at = Math.min(1, flight.at + elapsed / FLIGHT);
        const t = flight.at;
        mesh.position.lerpVectors(flight.from, flight.to.position, t);
        mesh.position.y += Math.sin(t * Math.PI) * 1.9;
        const spin = new THREE.Quaternion().setFromAxisAngle(flight.spin, (1 - t) * 7);
        mesh.quaternion.copy(flight.to.quaternion).multiply(spin);
        if (t === 1) {
          log.flight = null;
          flight.onLand();
        }
        continue;
      }
      log.char = Math.min(1, log.char + elapsed * (0.03 + heat * 0.22));
      if (this.#logs.length > 4) log.age += elapsed * (0.25 + heat);
      const fade = (log.age - BURN_SECONDS) / 3;
      if (fade > 0) {
        mesh.position.y -= elapsed * 0.22;
        mesh.scale.multiplyScalar(1 - elapsed * 0.35);
        if (fade >= 1) {
          this.group.remove(mesh);
          mesh.material.dispose();
          this.#logs.splice(this.#logs.indexOf(log), 1);
        }
      }
    }
  }
}
