import * as THREE from "three";
import { buildCritter, disposeCritter } from "./critters.js";
import { flagTexture } from "./flags.js";
import { kindFor } from "./kinds.js";

// Scarf colours, one per seat. The agent list on the local page uses the same ones.
const COLOURS = ["#ff9d4d", "#5fd0a5", "#7fb0f5", "#f2828a", "#d3e066", "#cb95ec", "#f0dcae", "#55c3da"];
const DISTANCE = 3.05;
const SLEEPS_AFTER = 22;
// Angles from the far side of the fire, where faces point at the camera. Sides fill
// first so nobody hides behind the flames.
const ANGLES = [1.2, -1.2, 0.62, -0.62, 1.8, -1.8, 0.05, 2.35];

const stump = new THREE.CylinderGeometry(0.4, 0.46, 0.3, 16);
const stumpTop = new THREE.CylinderGeometry(0.37, 0.37, 0.02, 20);
const stick = new THREE.CylinderGeometry(0.014, 0.02, 1.5, 6);
const mallow = new THREE.CapsuleGeometry(0.08, 0.07, 6, 12);
const pole = new THREE.CylinderGeometry(0.016, 0.02, 1.35, 6);
const cloth = new THREE.PlaneGeometry(0.52, 0.39, 10, 1);
cloth.translate(0.27, 0, 0);
const barkMaterial = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 });
const ringMaterial = new THREE.MeshStandardMaterial({ color: 0xb08a5c, roughness: 1 });
const RAW = new THREE.Color("#f6ead6");
const TOASTED = new THREE.Color("#a8622a");
const BURNT = new THREE.Color("#17100c");

const ease = (elapsed, speed) => 1 - Math.exp(-elapsed * speed);
const random = (min, max) => min + Math.random() * (max - min);

let zzz = null;
function sleepTexture() {
  if (zzz) return zzz;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  context.font = "700 54px ui-rounded, system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#dfeaf2";
  context.fillText("z", 32, 30);
  return (zzz = new THREE.CanvasTexture(canvas));
}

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
    const colour = COLOURS[index];
    const root = new THREE.Group();
    root.position.set(Math.sin(angle) * DISTANCE, 0, Math.cos(angle) * DISTANCE);
    root.rotation.y = angle + Math.PI;

    const seat = new THREE.Mesh(stump, barkMaterial);
    seat.position.y = 0.15;
    const top = new THREE.Mesh(stumpTop, ringMaterial);
    top.position.y = 0.3;
    for (const wood of [seat, top]) wood.castShadow = wood.receiveShadow = true;

    const critter = buildCritter(kindFor(name, index), colour);
    const person = critter.root;
    const rod = new THREE.Group();
    rod.position.set(0.31, 0.38, 0.2);
    const wood = new THREE.Mesh(stick, barkMaterial);
    wood.position.y = 0.68;
    const sweet = new THREE.Mesh(mallow, new THREE.MeshStandardMaterial({ color: RAW, roughness: 0.7 }));
    sweet.position.y = 1.42;
    sweet.castShadow = true;
    rod.add(wood, sweet);
    person.add(rod);

    const dreams = [0, 1, 2].map(() => {
      const dream = new THREE.Sprite(new THREE.SpriteMaterial({ map: sleepTexture(), transparent: true, opacity: 0, depthWrite: false }));
      root.add(dream);
      return dream;
    });
    root.add(seat, top, person);

    let banner = null;
    if (flag) {
      const staff = new THREE.Mesh(pole, barkMaterial);
      staff.position.set(-0.7, 0.67, -0.12);
      staff.castShadow = true;
      banner = new THREE.Mesh(cloth.clone(), new THREE.MeshStandardMaterial({ map: flagTexture(flag), emissiveMap: flagTexture(flag), emissive: 0xffffff, emissiveIntensity: 0.28, side: THREE.DoubleSide, roughness: 0.9 }));
      banner.position.set(-0.7, 1.16, -0.12);
      // Turn the flag to the camera's side of the camp, so it never reads backwards.
      banner.rotation.y = -root.rotation.y;
      root.add(staff, banner);
    }
    this.group.add(root);
    return {
      index, name, colour, root, critter, rod, sweet, banner, dreams, phase: index * 1.7,
      active: false, leaving: false, burned: 0, joined: 0,
      energy: 0, cheer: 0, sleep: 0, idle: 0,
      gaze: { yaw: 0, pitch: 0, until: 0 }, nextBlink: random(0.5, 4), nextTwitch: random(1, 6), blink: 0, twitch: 0, twitchEar: 0,
    };
  }

  seat(source) {
    return this.#seatOf(source)?.root.position.clone() ?? new THREE.Vector3(0, 1, 5);
  }

  mouth(source) {
    const camper = this.#seatOf(source);
    if (!camper) return new THREE.Vector3(0, 1, 4);
    return new THREE.Vector3(0, 0.68 + camper.critter.root.position.y, 0.42).applyEuler(camper.root.rotation).add(camper.root.position);
  }

  /** A log landed: whoever threw it jumps for joy, and anyone awake joins in a little. */
  cheer(source) {
    const thrower = this.#seatOf(source);
    for (const camper of this.#campers.values()) {
      if (camper === thrower) camper.cheer = 1;
      else if (camper.sleep < 0.5) camper.cheer = Math.max(camper.cheer, random(0.2, 0.55));
    }
  }

  // Awake campers mostly watch the fire, but look over at whoever is busy, or up at you.
  #look(camper, time) {
    const { gaze } = camper;
    if (time < gaze.until) return;
    gaze.until = time + random(1.2, 4);
    const busy = [...this.#campers.values()].filter((other) => other !== camper && other.active);
    const mood = Math.random();
    if (mood < 0.4 && busy.length > 0) {
      const other = busy[Math.floor(Math.random() * busy.length)];
      const to = Math.atan2(other.root.position.x - camper.root.position.x, other.root.position.z - camper.root.position.z) - camper.root.rotation.y;
      gaze.yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(to), Math.cos(to)), -0.95, 0.95);
      gaze.pitch = 0;
    } else if (mood < 0.62) {
      const to = Math.atan2(-camper.root.position.x, 9 - camper.root.position.z) - camper.root.rotation.y;
      gaze.yaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(to), Math.cos(to)), -0.95, 0.95);
      gaze.pitch = -0.12;
    } else {
      gaze.yaw = random(-0.3, 0.3);
      gaze.pitch = random(-0.2, 0.12);
    }
  }

  update(elapsed, time, still) {
    for (const [id, camper] of this.#campers) {
      camper.joined = Math.min(1, camper.joined + elapsed * (camper.leaving ? -2.2 : 1.7));
      if (camper.joined <= 0) {
        this.group.remove(camper.root);
        disposeCritter(camper.critter);
        this.#campers.delete(id);
        continue;
      }
      if (still) this.#pose(camper);
      else this.#move(camper, elapsed, time);

      // The marshmallow browns as this agent burns tokens: golden near 50,000, black near 1,000,000.
      const toast = Math.min(1, Math.log10(1 + camper.burned / 2_000) / 2.7);
      camper.sweet.material.color.lerpColors(RAW, TOASTED, Math.min(1, toast * 2)).lerp(BURNT, Math.max(0, toast * 2 - 1));
    }
  }

  /** Sitting still, for people who ask for less motion. */
  #pose({ root, critter, rod, active }) {
    root.scale.setScalar(1);
    critter.root.position.y = 0.3;
    rod.rotation.x = 1.32;
    for (const eye of critter.eyes) eye.scale.y = active ? 1 : 0.6;
  }

  #move(camper, elapsed, time) {
    const { critter, phase, rod, root } = camper;
    camper.idle = camper.active ? 0 : camper.idle + elapsed;
    camper.energy += ((camper.active ? 1 : 0) - camper.energy) * ease(elapsed, 5);
    camper.sleep += ((camper.idle > SLEEPS_AFTER + phase ? 1 : 0) - camper.sleep) * ease(elapsed, camper.active ? 6 : 1.2);
    camper.cheer *= Math.exp(-elapsed * 1.5);
    const { energy, sleep, cheer } = camper;
    const awake = 1 - sleep;

    // Arrive with a hop that overshoots and settles.
    const t = camper.joined;
    root.scale.setScalar(Math.max(0.001, camper.leaving ? t * t : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2));

    const bounce = Math.abs(Math.sin(time * 5.2 + phase)) * energy * 0.05;
    const jump = Math.abs(Math.sin(time * 9 + phase)) * Math.max(0, cheer - 0.12) * 0.34;
    const breath = Math.sin(time * (sleep > 0.5 ? 1.1 : 2) + phase) * (0.014 + sleep * 0.022);
    const body = critter.root;
    body.position.y = 0.3 + bounce + jump;
    body.scale.set(1 - breath * 0.6 - bounce * 0.5, 1 + breath + bounce * 0.9, 1 - breath * 0.6 - bounce * 0.5);
    body.rotation.z = Math.sin(time * 2.6 + phase) * 0.045 * energy + Math.sin(time * 0.7 + phase) * 0.018;

    this.#look(camper, time);
    const { head } = critter;
    head.rotation.y += (camper.gaze.yaw * awake - head.rotation.y) * ease(elapsed, 4.5);
    head.rotation.x += (camper.gaze.pitch * awake + sleep * 0.42 + Math.sin(time * 7 + phase) * 0.05 * energy - head.rotation.x) * ease(elapsed, 5);
    head.rotation.z += (Math.sin(time * 0.8 + phase * 2) * 0.09 * awake + sleep * 0.16 - head.rotation.z) * ease(elapsed, 3);

    if ((camper.nextBlink -= elapsed) < 0) {
      camper.blink = 0.15;
      camper.nextBlink = Math.random() < 0.2 ? 0.28 : random(1.8, 5);
    }
    camper.blink = Math.max(0, camper.blink - elapsed);
    const open = Math.max(0.09, (camper.blink > 0 ? 0.09 : 1) * (1 - sleep * 0.93) * (1 + cheer * 0.18));
    for (const eye of critter.eyes) eye.scale.y += (open - eye.scale.y) * ease(elapsed, 34);

    if ((camper.nextTwitch -= elapsed) < 0) {
      camper.twitch = 1;
      camper.twitchEar = Math.floor(Math.random() * 2);
      camper.nextTwitch = random(1.5, 7);
    }
    camper.twitch *= Math.exp(-elapsed * 5);
    critter.ears.forEach((ear, i) => {
      const side = i % 2 ? 1 : -1;
      ear.rotation.z = side * (sleep * -0.35 + Math.sin(time * 5 + phase) * 0.05 * energy) + (i === camper.twitchEar ? Math.sin(time * 34) * 0.24 * camper.twitch : 0);
    });
    if (critter.tail) critter.tail.rotation.y = Math.sin(time * (2 + energy * 7 + cheer * 5) + phase) * (0.12 + energy * 0.26 + cheer * 0.3) * (1 - sleep * 0.8);
    critter.wings.forEach((wing, i) => {
      const side = i ? 1 : -1;
      const flap = Math.sin(time * (7 + energy * 16 + cheer * 16) + phase);
      wing.rotation.z = side * (Math.max(0, flap) * (0.12 + energy * 0.28 + cheer * 0.85)) * awake;
      wing.rotation.y = side * flap * 0.2 * energy;
    });
    if (critter.lamp) critter.lamp.emissiveIntensity = 1.1 + (0.5 + 0.5 * Math.sin(time * 2.2 + phase)) * (1.2 + energy * 1.6);

    // The free arm waves at a cheer. The other one keeps hold of the stick.
    critter.arms[0].rotation.x = -cheer * 2.1 + Math.sin(time * 15) * 0.3 * cheer + Math.sin(time * 1.3 + phase) * 0.06;
    critter.arms[1].rotation.x = Math.sin(time * 1.1 + phase) * 0.05;
    rod.rotation.x = 1.32 + Math.sin(time * 1.1 + phase) * 0.05 + sleep * 0.1;

    camper.dreams.forEach((dream, i) => {
      const age = (time * 0.32 + i / 3 + phase) % 1;
      dream.position.set(0.28 + Math.sin(age * 6 + i) * 0.07 + age * 0.16, 1.3 + age * 0.75, 0.05);
      dream.scale.setScalar(0.1 + age * 0.13);
      dream.material.opacity = Math.sin(age * Math.PI) * sleep * 0.8;
    });

    if (camper.banner) {
      const { position } = camper.banner.geometry.attributes;
      for (let i = 0; i < position.count; i++) position.setZ(i, Math.sin(time * 4 + phase - position.getX(i) * 9) * 0.12 * position.getX(i));
      position.needsUpdate = true;
    }
  }

  labels(camera, width, height) {
    const point = new THREE.Vector3();
    return [...this.#campers.values()].map(({ name, root, critter, active }) => {
      point.set(root.position.x, 0.4 + Math.max(1.12, critter.height), root.position.z).project(camera);
      return { name, active, x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height, visible: point.z < 1 };
    });
  }
}
