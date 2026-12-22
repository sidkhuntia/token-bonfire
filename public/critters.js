import * as THREE from "three";
import { KINDS } from "./kinds.js";

const ball = new THREE.SphereGeometry(1, 22, 16);
const cone = new THREE.ConeGeometry(1, 1, 14);
const spike = new THREE.ConeGeometry(1, 1, 5);
const pill = new THREE.CapsuleGeometry(1, 2, 6, 12);
const disc = new THREE.CylinderGeometry(1, 1, 1, 20);
const collar = new THREE.TorusGeometry(0.215, 0.062, 10, 26);
const grin = new THREE.TorusGeometry(1, 0.17, 6, 14, Math.PI);
const swirl = new THREE.TorusGeometry(1, 0.34, 8, 22);

const paint = (colour, glow = 0.16, roughness = 0.9) =>
  new THREE.MeshStandardMaterial({ color: colour, roughness, emissive: colour, emissiveIntensity: glow });
const INK = paint("#17120f", 0, 0.25);
const SHINE = new THREE.MeshBasicMaterial({ color: "#ffffff" });
const BLUSH = paint("#f08a80", 0.25);
const IVORY = paint("#fff4dc", 0.2);
const HORN = paint("#cbb48d", 0.12);
const BEAK = paint("#f2a33a", 0.2);
const PINK = paint("#eda49b", 0.2);

/** Places one shape. Small details skip shadows, which are the costly part of a mesh. */
function part(parent, geometry, material, at, size, turn = [0, 0, 0], shadow = false) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.scale.set(...(typeof size === "number" ? [size, size, size] : size));
  mesh.rotation.set(...turn);
  mesh.castShadow = mesh.receiveShadow = shadow;
  parent.add(mesh);
  return mesh;
}

/** A pivot that later movement can turn, such as an ear or a tail. */
function joint(parent, at) {
  const group = new THREE.Group();
  group.position.set(...at);
  parent.add(group);
  return group;
}

const both = (build) => [-1, 1].map(build);

/** Builds one animal sitting down and facing +z, with the joints that bring it to life. */
export function buildCritter(kind, scarfColour) {
  const look = KINDS[kind];
  const extras = new Set(look.extras);
  const fur = paint(look.fur);
  const belly = paint(look.belly);
  const limbs = look.limbs ? paint(look.limbs) : fur;
  const deep = paint(new THREE.Color(look.fur).multiplyScalar(0.55));
  const wing = look.wing ? new THREE.MeshStandardMaterial({ color: look.wing, roughness: 0.5, transparent: true, opacity: 0.8, side: THREE.DoubleSide, emissive: look.wing, emissiveIntensity: 0.2 }) : fur;

  const root = new THREE.Group();
  const head = joint(root, [0, 0.76, 0.02]);
  const critter = { root, head, eyes: [], ears: [], arms: [], wings: [], tail: null, lamp: null, materials: [fur, belly, limbs, deep, wing] };

  // Body
  part(root, ball, fur, [0, 0.31, 0], [0.335, 0.35, 0.3], [0, 0, 0], true);
  part(root, ball, belly, [0, 0.29, 0.085], [0.25, 0.28, 0.24]);
  if (!extras.has("tentacles")) both((side) => part(root, ball, limbs, [side * 0.17, 0.055, 0.25], [0.1, 0.075, 0.15], [0, side * 0.2, 0], true));
  const scarf = paint(scarfColour, 0.3);
  critter.materials.push(scarf);
  part(root, collar, scarf, [0, 0.53, 0.01], [1, 1, 1], [Math.PI / 2, 0, 0]);
  part(root, pill, scarf, [-0.13, 0.42, 0.265], [0.055, 0.06, 0.03], [-0.25, 0, -0.15]);
  critter.arms = both((side) => {
    const arm = joint(root, [side * 0.27, 0.46, 0.06]);
    part(arm, pill, limbs, [side * 0.02, -0.06, 0.12], [0.07, 0.065, 0.07], [1.15, 0, 0], true);
    return arm;
  });

  // Head and face
  part(head, ball, fur, [0, 0, 0], [0.35, 0.315, 0.315], [0, 0, 0], true);
  const high = extras.has("highEyes");
  critter.eyes = both((side) => {
    if (high) part(head, ball, fur, [side * 0.17, 0.26, 0.1], 0.115, [0, 0, 0], true);
    const eye = joint(head, high ? [side * 0.17, 0.28, 0.185] : [side * 0.14, 0.045, 0.278]);
    if (extras.has("mask") || extras.has("patches")) part(head, ball, extras.has("mask") ? paint("#3a3d44", 0.1) : INK, [side * 0.15, 0.035, 0.232], [0.12, 0.09, 0.075], [0, 0, side * -0.45]);
    if (extras.has("discs")) part(head, ball, belly, [side * 0.135, 0.045, 0.215], [0.135, 0.135, 0.085]);
    part(eye, ball, INK, [0, 0, 0], [0.052, 0.062, 0.035]);
    part(eye, ball, SHINE, [0.017, 0.024, 0.028], 0.017);
    part(eye, ball, SHINE, [-0.016, -0.018, 0.03], 0.008);
    return eye;
  });
  both((side) => part(head, ball, BLUSH, [side * 0.225, -0.065, 0.205], [0.052, 0.034, 0.03], [0, side * 0.75, 0]));
  if (extras.has("face")) both((side) => part(head, ball, belly, [side * 0.12, -0.02, 0.17], [0.16, 0.17, 0.135]));
  if (extras.has("stripes")) {
    part(head, ball, belly, [0, 0.09, 0.085], [0.065, 0.24, 0.245]);
    both((side) => part(head, ball, belly, [side * 0.27, -0.03, 0.09], [0.1, 0.15, 0.17]));
  }

  const smile = (y, z, size = 0.05) => part(head, grin, INK, [0, y, z], [size, size * 0.75, size], [0.15, 0, Math.PI]);
  const nose = (y, z, size) => part(head, ball, INK, [0, y, z], [size * 1.25, size, size * 0.8]);
  switch (look.snout) {
    case "muzzle":
      part(head, ball, belly, [0, -0.085, 0.27], [0.135, 0.1, 0.1]);
      nose(-0.035, 0.365, 0.036);
      smile(-0.095, 0.36, 0.038);
      break;
    case "long":
      part(head, ball, belly, [0, -0.095, 0.27], [0.12, 0.085, 0.17]);
      nose(-0.06, 0.435, 0.036);
      both((side) => part(head, ball, belly, [side * 0.2, -0.09, 0.17], [0.13, 0.1, 0.12]));
      break;
    case "big":
      part(head, ball, belly, [0, -0.11, 0.28], [0.175, 0.13, 0.15]);
      both((side) => part(head, ball, INK, [side * 0.062, -0.065, 0.418], [0.02, 0.026, 0.014]));
      smile(-0.15, 0.405, 0.05);
      break;
    case "bigNose":
      part(head, ball, INK, [0, -0.03, 0.31], [0.068, 0.09, 0.055]);
      smile(-0.14, 0.282, 0.042);
      break;
    case "nose":
      both((side) => part(head, ball, belly, [side * 0.055, -0.095, 0.275], [0.075, 0.062, 0.055]));
      part(head, ball, PINK, [0, -0.052, 0.327], [0.034, 0.025, 0.022]);
      break;
    case "smile":
      smile(-0.075, 0.302, 0.075);
      break;
    case "beak":
      part(head, cone, look.beak ? paint(look.beak) : BEAK, [0, -0.045, 0.36], [0.065, 0.15, 0.055], [Math.PI / 2, 0, 0]);
      break;
    case "bill":
      part(head, ball, BEAK, [0, -0.055, 0.35], [0.06, 0.1, 0.13]);
      part(head, ball, paint("#d8452f", 0.2), [0, -0.055, 0.4], [0.05, 0.085, 0.1]);
      break;
    case "spear":
      part(head, cone, BEAK, [0, -0.04, 0.46], [0.045, 0.38, 0.042], [Math.PI / 2, 0, 0]);
      break;
    case "bottle":
      part(head, ball, belly, [0, -0.1, 0.31], [0.1, 0.055, 0.17]);
      part(head, ball, fur, [0, -0.07, 0.31], [0.095, 0.05, 0.165]);
      break;
    case "trunk":
      part(head, pill, fur, [0, -0.1, 0.36], [0.075, 0.07, 0.07], [1.0, 0, 0]);
      break;
  }

  // Ears
  const ear = (side, at) => {
    const pivot = joint(head, [side * at[0], at[1], at[2]]);
    critter.ears.push(pivot);
    return pivot;
  };
  const dark = look.limbs ? limbs : deep;
  both((side) => {
    switch (look.ears) {
      case "round": case "tiny": case "wide": {
        const size = { round: 0.115, tiny: 0.07, wide: 0.175 }[look.ears];
        const pivot = ear(side, look.ears === "wide" ? [0.3, 0.13, 0] : [0.225, 0.225, 0]);
        part(pivot, ball, look.limbs ? limbs : fur, [side * size * 0.3, size * 0.4, 0], [size, size, size * 0.55], [0, 0, 0], true);
        part(pivot, ball, look.limbs ? limbs : PINK, [side * size * 0.3, size * 0.4, size * 0.3], [size * 0.62, size * 0.62, size * 0.35]);
        break;
      }
      case "pointy": case "tufts": {
        const pivot = ear(side, [0.2, 0.2, 0]);
        part(pivot, cone, fur, [side * 0.02, 0.12, 0], [0.105, 0.26, 0.065], [0, 0, side * -0.2], true);
        part(pivot, cone, PINK, [side * 0.02, 0.1, 0.028], [0.062, 0.17, 0.048], [0, 0, side * -0.2]);
        if (look.ears === "tufts") part(pivot, cone, dark, [side * 0.052, 0.27, 0], [0.026, 0.13, 0.026], [0, 0, side * -0.2]);
        break;
      }
      case "long": {
        const pivot = ear(side, [0.13, 0.26, -0.02]);
        part(pivot, pill, fur, [side * 0.045, 0.2, 0], [0.076, 0.115, 0.045], [0, 0, side * -0.18], true);
        part(pivot, pill, PINK, [side * 0.045, 0.2, 0.026], [0.042, 0.088, 0.03], [0, 0, side * -0.18]);
        break;
      }
      case "banana": {
        const pivot = ear(side, [0.15, 0.25, 0]);
        part(pivot, pill, fur, [side * 0.02, 0.1, 0], [0.052, 0.07, 0.045], [0, 0, side * 0.22], true);
        break;
      }
      case "side": {
        const pivot = ear(side, [0.3, 0.1, -0.02]);
        part(pivot, pill, fur, [side * 0.11, 0.01, 0], [0.055, 0.062, 0.04], [0, 0, side * -1.25], true);
        part(pivot, pill, PINK, [side * 0.11, 0.01, 0.025], [0.032, 0.045, 0.026], [0, 0, side * -1.25]);
        break;
      }
    }
  });

  // Tail
  if (look.tail !== "none") {
    const tail = joint(root, [0, 0.16, -0.27]);
    critter.tail = tail;
    const tip = paint(look.tip ?? look.belly);
    critter.materials.push(tip);
    switch (look.tail) {
      case "stub": part(tail, ball, fur, [0, 0.03, -0.03], 0.075); break;
      case "puff": part(tail, ball, belly, [0, 0.05, -0.05], 0.115, [0, 0, 0], true); break;
      case "thick": part(tail, pill, fur, [0, 0.02, -0.2], [0.082, 0.12, 0.07], [1.35, 0, 0], true); break;
      case "thin": part(tail, cone, fur, [0, 0.02, -0.26], [0.085, 0.6, 0.075], [-1.4, 0, 0], true); break;
      case "paddle": part(tail, ball, deep, [0, 0, -0.24], [0.16, 0.035, 0.25], [0.15, 0, 0], true); break;
      case "fluke": both((side) => part(tail, ball, fur, [side * 0.13, 0.05, -0.17], [0.17, 0.035, 0.09], [0, side * 0.5, side * 0.15], true)); break;
      case "tassel":
        part(tail, pill, fur, [0, 0.02, -0.12], [0.028, 0.08, 0.028], [1.0, 0, 0]);
        part(tail, ball, deep, [0, -0.05, -0.25], [0.07, 0.13, 0.07], [0.4, 0, 0], true);
        break;
      case "bushy":
        part(tail, ball, fur, [0, 0.16, -0.16], [0.125, 0.27, 0.13], [-0.45, 0, 0], true);
        part(tail, ball, tip, [0, 0.36, -0.255], [0.085, 0.12, 0.085], [-0.45, 0, 0]);
        break;
      case "curl":
        part(tail, ball, fur, [0, 0.26, -0.14], [0.14, 0.36, 0.14], [-0.15, 0, 0], true);
        part(tail, ball, fur, [0, 0.6, -0.21], [0.14, 0.16, 0.17], [0, 0, 0], true);
        break;
      case "ringed":
        for (let i = 0; i < 5; i++) part(tail, ball, i % 2 ? deep : fur, [0, 0.02 + i * 0.09, -0.08 - i * 0.045], [0.115 - i * 0.008, 0.075, 0.115 - i * 0.008], [-0.4, 0, 0], true);
        break;
      case "lamp":
        critter.lamp = paint("#e9ff7a", 2.2);
        critter.materials.push(critter.lamp);
        part(tail, ball, critter.lamp, [0, 0.02, -0.08], [0.17, 0.16, 0.2]);
        break;
    }
  }

  // Everything else that makes an animal itself
  if (extras.has("wings")) {
    critter.wings = both((side) => {
      const pivot = joint(root, [side * 0.3, 0.48, -0.03]);
      part(pivot, ball, deep, [side * 0.035, -0.17, 0], [0.06, 0.22, 0.16], [0, 0, side * 0.2], true);
      return pivot;
    });
  }
  if (extras.has("flutter")) {
    critter.wings = both((side) => {
      const pivot = joint(root, [side * 0.09, 0.5, -0.24]);
      part(pivot, ball, wing, [side * 0.27, 0.2, -0.02], [0.29, 0.21, 0.014], [0, 0, side * 0.55]);
      part(pivot, ball, wing, [side * 0.21, -0.08, -0.02], [0.2, 0.14, 0.014], [0, 0, side * -0.35]);
      return pivot;
    });
  }
  if (extras.has("spikes")) {
    const back = new THREE.Vector3();
    for (let i = 0; i < 74; i++) {
      // Even spread over a ball, keeping only the back and top.
      const y = 1 - (i / 73) * 1.7;
      const out = Math.sqrt(Math.max(0, 1 - y * y));
      back.set(Math.cos(i * 2.4) * out, y, Math.sin(i * 2.4) * out);
      if (back.z > 0.25 - Math.max(0, y) * 0.25) continue;
      for (const [parent, centre, size] of [[head, [0, 0.01, -0.02], 0.31], [root, [0, 0.33, -0.03], 0.315]]) {
        const quill = part(parent, spike, deep, [centre[0] + back.x * size, centre[1] + back.y * size, centre[2] + back.z * size], [0.04, 0.17, 0.04]);
        quill.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), back);
      }
    }
  }
  if (extras.has("antlers")) {
    both((side) => {
      part(head, pill, HORN, [side * 0.19, 0.4, -0.03], [0.027, 0.085, 0.027], [0, 0, side * -0.5], true);
      part(head, pill, HORN, [side * 0.31, 0.5, -0.03], [0.022, 0.052, 0.022], [0, 0, side * -1.15]);
      part(head, pill, HORN, [side * 0.25, 0.55, -0.03], [0.022, 0.05, 0.022], [0, 0, side * 0.15]);
      if (kind === "Moose") part(head, ball, HORN, [side * 0.36, 0.54, -0.03], [0.15, 0.12, 0.032], [0, 0, side * 0.4], true);
    });
  }
  if (extras.has("horns")) both((side) => part(head, cone, HORN, [side * 0.17, 0.36, -0.06], [0.055, 0.28, 0.055], [-0.45, 0, side * -0.35], true));
  if (extras.has("fringe")) for (const [x, y, z, size] of [[0, 0.31, 0.08, 0.13], [-0.11, 0.27, 0.11, 0.1], [0.11, 0.27, 0.11, 0.1], [0, 0.24, 0.2, 0.09]]) part(head, ball, belly, [x, y, z], size);
  if (extras.has("mane")) for (let i = 0; i < 6; i++) part(head, ball, deep, [0, 0.33 - i * 0.085, 0.09 - i * 0.082 - (i > 3 ? 0 : i * 0.012)], [0.065, 0.09, 0.09]);
  if (extras.has("beard")) part(head, cone, belly, [0, -0.25, 0.25], [0.055, 0.17, 0.045], [Math.PI, 0, 0]);
  if (extras.has("teeth")) both((side) => part(head, ball, IVORY, [side * 0.018, look.snout === "nose" ? -0.155 : -0.155, look.snout === "nose" ? 0.308 : 0.335], [0.017, 0.034, 0.012]));
  if (extras.has("tusks")) both((side) => part(head, cone, IVORY, [side * 0.075, -0.27, 0.36], [0.03, 0.24, 0.03], [Math.PI, 0, 0]));
  if (extras.has("tusk")) part(head, cone, IVORY, [0, 0.36, 0.25], [0.035, 0.5, 0.035], [0.5, 0, 0], true);
  if (extras.has("whiskers")) {
    both((side) => {
      for (const tilt of [-0.18, 0.12]) part(head, disc, IVORY, [side * 0.2, -0.1 + tilt * 0.1, 0.315], [0.004, 0.19, 0.004], [0, 0, Math.PI / 2 + side * tilt]);
    });
  }
  if (extras.has("crest")) for (const [x, turn] of [[-0.035, 0.35], [0.035, -0.1], [0, 0.12]]) part(head, pill, deep, [x, 0.35, -0.05], [0.022, 0.05, 0.022], [-0.7, 0, turn]);
  if (extras.has("spots")) {
    for (const [x, y, z] of [[-0.2, 0.2, 0.14], [0.19, 0.22, 0.13], [0.02, 0.29, 0.11], [-0.28, 0.08, -0.1], [0.29, 0.07, -0.08]]) part(head, ball, kind === "Deer" ? IVORY : deep, [x, y, z], 0.034);
    for (const [x, y, z] of [[-0.29, 0.38, -0.1], [0.3, 0.33, -0.08], [0.12, 0.47, -0.22], [-0.13, 0.4, -0.25], [0.05, 0.28, -0.29]]) part(root, ball, kind === "Deer" ? IVORY : deep, [x, y, z], 0.036);
  }
  if (extras.has("shell") || extras.has("spiral")) {
    const shell = paint(look.shell, 0.18, 0.55);
    critter.materials.push(shell);
    if (extras.has("shell")) {
      part(root, ball, shell, [0, 0.35, -0.16], [0.36, 0.38, 0.27], [0, 0, 0], true);
      const plate = paint(new THREE.Color(look.shell).lerp(new THREE.Color("#ffffff"), 0.22), 0.18, 0.55);
      critter.materials.push(plate);
      if (kind !== "Beetle") for (const [x, y, z] of [[0, 0.38, -0.36], [-0.19, 0.5, -0.27], [0.19, 0.5, -0.27], [-0.2, 0.22, -0.3], [0.2, 0.22, -0.3]]) part(root, ball, plate, [x, y, z], [0.095, 0.095, 0.075]);
    } else {
      part(root, ball, shell, [0, 0.45, -0.25], [0.2, 0.34, 0.33], [0, 0, 0], true);
      both((side) => [0.21, 0.11].forEach((size) => part(root, swirl, belly, [side * (0.215 - size * 0.32), 0.45, -0.25], [size, size, size * 0.4], [0, Math.PI / 2, 0])));
    }
  }
  if (extras.has("antennae")) {
    both((side) => {
      const pivot = ear(side, [0.1, 0.27, 0.06]);
      part(pivot, disc, deep, [side * 0.05, 0.13, 0.02], [0.011, 0.27, 0.011], [0.12, 0, side * -0.38]);
      part(pivot, ball, deep, [side * 0.105, 0.27, 0.035], 0.036);
    });
  }
  if (extras.has("bands")) for (const [y, wide] of [[0.17, 0.325], [0.35, 0.347]]) part(root, ball, INK, [0, y, -0.012], [wide, 0.075, wide * 0.9]);
  if (extras.has("fin")) part(root, cone, fur, [0, 0.5, -0.33], [0.05, 0.27, 0.13], [-0.75, 0, 0], true);
  if (extras.has("tentacles")) {
    for (let i = 0; i < 7; i++) {
      const angle = -1.5 + i * 0.5;
      part(root, ball, i % 2 ? fur : deep, [Math.sin(angle) * 0.32, 0.055, Math.cos(angle) * 0.3], [0.085, 0.07, 0.14], [0, angle, 0], true);
    }
  }
  if (extras.has("claws")) {
    critter.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      for (const [turn, size] of [[0.45, 0.1], [-0.35, 0.075]]) part(arm, ball, fur, [side * 0.05, -0.05 + turn * 0.13, 0.34], [0.05, size * 0.62, size * 1.15], [-turn, 0, 0], true);
    });
  }

  critter.height = new THREE.Box3().setFromObject(root).max.y;
  return critter;
}

/** Frees one animal's own materials. The shapes are shared by every animal. */
export function disposeCritter(critter) {
  for (const material of critter.materials) material.dispose();
}
