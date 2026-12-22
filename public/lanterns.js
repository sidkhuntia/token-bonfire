import * as THREE from "three";
import { flagTexture } from "./flags.js";

const GAP = 1.02;
const paper = new THREE.BoxGeometry(0.54, 0.405, 0.54);
const cap = new THREE.CylinderGeometry(0.13, 0.2, 0.07, 12);
const dark = new THREE.MeshStandardMaterial({ color: 0x1c1510, roughness: 0.9 });

// Two cords sag between the pines behind the fire.
const CORDS = [
  { from: new THREE.Vector3(-8.6, 5.3, -5.2), to: new THREE.Vector3(8.6, 5.1, -5.2), sag: 1.25 },
  { from: new THREE.Vector3(-9.4, 6.8, -6.6), to: new THREE.Vector3(9.4, 7, -6.6), sag: 1.45 },
];
const along = ({ from, to, sag }, t) => new THREE.Vector3().lerpVectors(from, to, t).setY(THREE.MathUtils.lerp(from.y, to.y, t) - sag * 4 * t * (1 - t));

/** A paper lantern for each leading country. Bigger burners glow brighter. */
export class Lanterns {
  #lanterns = new Map();
  #strings;

  #perString;

  /** `shift` slides the lanterns sideways, clear of any text on the left. */
  constructor({ strings, perString, shift }) {
    this.group = new THREE.Group();
    this.#strings = strings;
    this.#perString = perString;
    this.shift = shift;
    for (const cord of CORDS.slice(0, strings)) {
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 24 }, (_, i) => along(cord, i / 23)));
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.018, 5), dark));
    }
  }

  sync(countries) {
    const leaders = countries.slice(0, this.#perString * this.#strings);
    for (const [code, lantern] of this.#lanterns) {
      if (leaders.some((country) => country.code === code)) continue;
      this.group.remove(lantern.root);
      lantern.material.dispose();
      this.#lanterns.delete(code);
    }
    leaders.forEach(({ code, tokens }, rank, shown) => {
      const lantern = this.#lanterns.get(code) ?? this.#hang(code);
      const share = tokens / Math.max(1, shown[0].tokens);
      lantern.glow = 0.42 + 0.5 * share ** 0.35;
      const cord = Math.floor(rank / this.#perString);
      // The leader hangs in the middle and the rest spread out to either side.
      const place = rank % this.#perString;
      const offset = Math.ceil(place / 2) * (place % 2 ? 1 : -1);
      const length = CORDS[cord].to.x - CORDS[cord].from.x;
      lantern.target = along(CORDS[cord], 0.5 + (offset * GAP + this.shift) / length);
      if (!lantern.root.position.lengthSq()) lantern.root.position.copy(lantern.target);
    });
  }

  #hang(code) {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ map: flagTexture(code), emissiveMap: flagTexture(code), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 });
    const box = new THREE.Mesh(paper, [material, material, dark, dark, material, material]);
    box.position.y = -0.4;
    const lid = new THREE.Mesh(cap, dark);
    lid.position.y = -0.17;
    const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 4), dark);
    hook.position.y = -0.07;
    root.add(box, lid, hook);
    this.group.add(root);
    const lantern = { root, material, glow: 0.5, lit: 0, target: null, phase: Math.random() * 6 };
    this.#lanterns.set(code, lantern);
    return lantern;
  }

  /** Swings and flashes a country's lantern when someone there burns tokens. */
  flash(code) {
    const lantern = this.#lanterns.get(code);
    if (lantern) lantern.lit = 1;
  }

  update(elapsed, time) {
    for (const { root, material, glow, target, phase, lit } of this.#lanterns.values()) {
      root.position.lerp(target, 1 - Math.exp(-elapsed * 2));
      root.rotation.z = Math.sin(time * 0.9 + phase) * (0.05 + lit * 0.22);
      root.rotation.y = Math.sin(time * 0.4 + phase) * 0.3;
      material.emissiveIntensity += (glow + lit * 0.7 + Math.sin(time * 3 + phase) * 0.03 - material.emissiveIntensity) * Math.min(1, elapsed * 6);
    }
    for (const lantern of this.#lanterns.values()) lantern.lit *= Math.exp(-elapsed * 1.3);
  }
}
