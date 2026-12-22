import * as THREE from "three";
import { flagTexture } from "./flags.js";

const COLOURS = ["#f2a65a", "#6fc3a6", "#8fb4e8", "#e58f8f", "#c9d86a", "#c79be0", "#e9d9b8", "#5fb6c9"];
const SEATS = 8;
const DISTANCE = 3.05;
// Angles from the far side of the fire, where faces point at the camera. Sides fill
// first so nobody hides behind the flames.
const ANGLES = [1.2, -1.2, 0.62, -0.62, 1.8, -1.8, 0.05, 2.35];

const body = new THREE.CapsuleGeometry(0.29, 0.34, 8, 20);
const eye = new THREE.SphereGeometry(0.036, 10, 8);
const stump = new THREE.CylinderGeometry(0.36, 0.42, 0.3, 14);
const stick = new THREE.CylinderGeometry(0.014, 0.02, 1.5, 6);
const mallow = new THREE.CapsuleGeometry(0.075, 0.07, 6, 12);
const pole = new THREE.CylinderGeometry(0.016, 0.02, 1.35, 6);
const cloth = new THREE.PlaneGeometry(0.52, 0.39, 10, 1);
cloth.translate(0.27, 0, 0);
const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x0c0a08, roughness: 0.25 });
const woodMaterial = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 });
const RAW = new THREE.Color("#f6ead6");
const TOASTED = new THREE.Color("#a8622a");
const BURNT = new THREE.Color("#17100c");

export class Campers {
  #campers = new Map();

  constructor() {
    this.group = new THREE.Group();
  }

  /** Everyone past the eighth agent shares the eighth seat. */
  #seatOf(source) {
    return this.#campers.get(source) ?? [...this.#campers.values()].at(-1);
  }

  sync(sources) {
    for (const source of sources) {
      if (!this.#campers.has(source.id)) {
        const seat = this.#freeSeat();
        if (seat >= 0) this.#campers.set(source.id, this.#sit(source, seat));
      }
      const camper = this.#campers.get(source.id);
      if (!camper) continue;
      camper.active = source.active > 0;
      camper.burned = source.burned ?? source.input + source.output + source.cacheRead + source.cacheWrite;
    }
    const present = new Set(sources.map((source) => source.id));
    for (const [id, camper] of this.#campers) camper.leaving = !present.has(id);
  }

  #freeSeat() {
    const taken = new Set([...this.#campers.values()].map((camper) => camper.index));
    return ANGLES.findIndex((_, index) => !taken.has(index));
  }

  colour(source) {
    return this.#seatOf(source)?.colour ?? COLOURS[0];
  }

  #sit({ name, flag }, index) {
    const angle = Math.PI + ANGLES[index];
    const root = new THREE.Group();
    root.position.set(Math.sin(angle) * DISTANCE, 0, Math.cos(angle) * DISTANCE);
    root.rotation.y = angle + Math.PI;

    const seat = new THREE.Mesh(stump, woodMaterial);
    seat.position.y = 0.15;
    const person = new THREE.Group();
    person.position.y = 0.3;
    const skin = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ color: COLOURS[index % COLOURS.length], roughness: 0.85, emissive: COLOURS[index % COLOURS.length], emissiveIntensity: 0.2 }));
    skin.position.y = 0.44;
    person.add(skin);
    const eyes = new THREE.Group();
    for (const side of [-1, 1]) {
      const ball = new THREE.Mesh(eye, eyeMaterial);
      ball.position.set(side * 0.1, 0.64, 0.268);
      eyes.add(ball);
    }
    person.add(eyes);

    const rod = new THREE.Group();
    rod.position.set(0.3, 0.36, 0.2);
    rod.rotation.x = 1.32;
    const wood = new THREE.Mesh(stick, woodMaterial);
    wood.position.y = 0.68;
    const sweet = new THREE.Mesh(mallow, new THREE.MeshStandardMaterial({ color: RAW, roughness: 0.7 }));
    sweet.position.y = 1.42;
    rod.add(wood, sweet);
    person.add(rod);
    root.add(seat, person);
    if (flag) {
      const staff = new THREE.Mesh(pole, woodMaterial);
      staff.position.set(-0.62, 0.67, -0.12);
      const banner = new THREE.Mesh(cloth.clone(), new THREE.MeshStandardMaterial({ map: flagTexture(flag), emissiveMap: flagTexture(flag), emissive: 0xffffff, emissiveIntensity: 0.28, side: THREE.DoubleSide, roughness: 0.9 }));
      banner.position.set(-0.62, 1.16, -0.12);
      // Turn the flag to the camera's side of the camp, so it never reads backwards.
      banner.rotation.y = -root.rotation.y;
      root.add(staff, banner);
      root.userData.banner = banner;
    }
    root.traverse((part) => part.isMesh && (part.castShadow = part.receiveShadow = true));
    this.group.add(root);
    return { index, leaving: false, name, root, person, skin, eyes, rod, sweet, active: false, burned: 0, energy: 0, joined: 0, phase: index * 1.7, colour: COLOURS[index % COLOURS.length] };
  }

  seat(source) {
    return this.#seatOf(source)?.root.position.clone() ?? new THREE.Vector3(0, 1, 5);
  }

  mouth(source) {
    const camper = this.#seatOf(source);
    if (!camper) return new THREE.Vector3(0, 1, 4);
    return new THREE.Vector3(0, 0.9 + camper.person.position.y - 0.3, 0.32).applyEuler(camper.root.rotation).add(camper.root.position);
  }

  update(elapsed, time, heat, still) {
    for (const [id, camper] of this.#campers) {
      camper.joined = Math.min(1, camper.joined + elapsed * (camper.leaving ? -2.2 : 2.2));
      if (camper.joined <= 0) {
        this.group.remove(camper.root);
        this.#campers.delete(id);
        continue;
      }
      const { banner } = camper.root.userData;
      if (banner && !still) {
        const { position } = banner.geometry.attributes;
        for (let i = 0; i < position.count; i++) position.setZ(i, Math.sin(time * 4 + camper.phase - position.getX(i) * 9) * 0.06 * position.getX(i) * 2);
        position.needsUpdate = true;
      }
      camper.energy += ((camper.active ? 1 : 0) - camper.energy) * (1 - Math.exp(-elapsed * 5));
      const { energy, phase, person, skin, eyes, rod } = camper;
      const pop = 1 - (1 - camper.joined) ** 3;
      camper.root.scale.setScalar(Math.max(0.001, pop));

      const beat = still ? 0 : Math.abs(Math.sin(time * 6.5 + phase)) * energy;
      const breath = still ? 0 : Math.sin(time * 1.6 + phase) * 0.012;
      person.position.y = 0.3 + beat * 0.12;
      skin.scale.set(1 - beat * 0.05, 1 + beat * 0.07 + breath, 1 - beat * 0.05);
      person.rotation.z = still ? 0 : Math.sin(time * 3.2 + phase) * 0.06 * energy;
      const blink = (time * 0.31 + phase) % 1 > 0.965 ? 0.1 : 1;
      eyes.children.forEach((ball) => (ball.scale.y = blink));
      rod.rotation.x = 1.32 + (still ? 0 : Math.sin(time * 1.1 + phase) * 0.05);

      // The marshmallow browns as this agent burns tokens: golden near 50,000, black near 1,000,000.
      const toast = Math.min(1, Math.log10(1 + camper.burned / 2_000) / 2.7);
      camper.sweet.material.color.lerpColors(RAW, TOASTED, Math.min(1, toast * 2)).lerp(BURNT, Math.max(0, toast * 2 - 1));
    }
  }

  labels(camera, width, height) {
    const point = new THREE.Vector3();
    return [...this.#campers.values()].map(({ name, root, colour, active }) => {
      point.set(root.position.x, root.userData.banner ? 1.72 : 1.62, root.position.z).project(camera);
      return { name, colour, active, x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height, visible: point.z < 1 };
    });
  }
}
