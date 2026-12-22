import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Campers } from "./campers.js";
import { Flame } from "./flame.js";
import { Forest } from "./forest.js";
import { Lanterns } from "./lanterns.js";
import { Letters } from "./letters.js";
import { Logs } from "./logs.js";

/**
 * The whole campsite. Agents sit round the fire as campers; what they write
 * flies into the flames letter by letter, and each prompt lands as a log.
 */
export class Scene {
  #heat = 0;
  #flare = 0;
  #still = matchMedia("(prefers-reduced-motion: reduce)");
  #clock = new THREE.Timer();
  #time = 0;
  #slowFrames = 0;
  #ratio = Math.min(devicePixelRatio, 2);

  /** `world` strings up country lanterns and leaves room for the leaderboard on the right. */
  constructor(canvas, { world = false } = {}) {
    this.world = world;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x081615, 0.032);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: true, enablePan: false, autoRotate: true,
      minPolarAngle: 0.9, maxPolarAngle: 1.5, minDistance: 7, maxDistance: 16,
      minAzimuthAngle: -1.1, maxAzimuthAngle: 1.1,
    });

    this.forest = new Forest();
    this.logs = new Logs();
    this.flame = new Flame();
    this.letters = new Letters();
    this.campers = new Campers();
    this.lanterns = world ? new Lanterns(innerWidth <= 860 ? { strings: 1, perString: 7, shift: 0 } : { strings: 2, perString: 5, shift: 1 }) : null;
    if (this.lanterns) this.scene.add(this.lanterns.group);
    this.scene.add(this.forest.group, this.logs.group, this.campers.group, this.flame.mesh, this.letters.mesh, this.letters.embers);

    this.scene.add(new THREE.HemisphereLight(0x4d7888, 0x101610, 1.25));
    const moon = new THREE.DirectionalLight(0x9cc4e0, 0.75);
    moon.position.set(-8, 12, -6);
    this.scene.add(moon);
    this.light = new THREE.PointLight(0xffa667, 0, 30, 1.6);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(512, 512);
    this.light.shadow.bias = -0.004;
    this.light.shadow.radius = 5;
    this.light.shadow.camera.near = 0.3;
    this.scene.add(this.light);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.7, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    addEventListener("resize", () => this.#resize());
    this.#resize();
    this.renderer.setAnimationLoop(() => this.#frame());
  }

  /** 0 is a pile of embers, 1 is a bonfire. */
  set heat(value) {
    this.target = value;
  }

  setSources(sources) {
    this.campers.sync(sources);
  }

  setCountries(countries) {
    this.lanterns?.sync(countries);
  }

  colour(source) {
    return this.campers.colour(source);
  }

  write(source, text) {
    this.letters.feed(source, text);
  }

  toss(source, tokens) {
    const size = Math.min(1, Math.log10(1 + tokens) / 5.3);
    if (this.#still.matches) return;
    this.logs.toss(this.campers.seat(source), size, () => {
      this.#flare = Math.min(1.2, this.#flare + 0.35 + size * 0.6);
      this.letters.burst(60 + size * 160, this.#time);
      this.campers.cheer(source);
    });
  }

  /** Where each camper's name belongs on screen, in CSS pixels. */
  labels() {
    return this.campers.labels(this.camera, innerWidth, innerHeight);
  }

  #resize() {
    const narrow = innerWidth < 700;
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.fov = narrow ? 50 : 38;
    const distance = narrow ? 15.5 : 12;
    const direction = this.camera.position.lengthSq() ? this.camera.position.clone().sub(this.controls.target).normalize() : new THREE.Vector3(0.22, 0.27, 1).normalize();
    this.controls.target.set(0, narrow ? 1.1 : 1.45, 0);
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
    if (this.world && innerWidth > 860) this.camera.setViewOffset(innerWidth, innerHeight, 95, 0, innerWidth, innerHeight);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.#applyRatio();
  }

  #applyRatio() {
    this.renderer.setPixelRatio(this.#ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.#ratio);
    this.composer.setSize(innerWidth, innerHeight);
  }

  // Slower machines get fewer pixels instead of fewer frames.
  #adapt(elapsed) {
    this.#slowFrames = elapsed > 1 / 40 ? this.#slowFrames + 1 : Math.max(0, this.#slowFrames - 2);
    if (this.#slowFrames < 45 || this.#ratio <= 0.75) return;
    this.#slowFrames = 0;
    this.#ratio = Math.max(0.75, this.#ratio * 0.8);
    this.#applyRatio();
  }

  #frame() {
    this.#clock.update();
    const raw = this.#clock.getDelta();
    const elapsed = Math.min(raw, 0.05);
    if (raw < 0.5) this.#adapt(raw);
    const still = this.#still.matches;
    this.#time += still ? elapsed * 0.12 : elapsed;
    const time = this.#time;

    this.#heat += ((this.target ?? 0) - this.#heat) * (1 - Math.exp(-elapsed * 1.8));
    this.#flare *= Math.exp(-elapsed * 1.5);
    const heat = Math.min(1.35, this.#heat + this.#flare * 0.45);
    const flicker = 1 + 0.11 * Math.sin(time * 11.3) * Math.sin(time * 7.1) + 0.07 * Math.sin(time * 23.7);

    this.flame.update(time, heat, this.camera);
    this.logs.update(elapsed, time, heat);
    this.campers.update(elapsed, time, still);
    if (!still) this.letters.update(elapsed, time, heat, this.flame.height, (source) => this.campers.mouth(source));
    this.forest.update(time);
    this.lanterns?.update(elapsed, time);

    this.light.intensity = (6 + 40 * heat) * flicker;
    this.light.position.set(Math.sin(time * 5.3) * 0.12, 1.15 + heat * 0.7 + Math.sin(time * 8.9) * 0.06, Math.cos(time * 6.1) * 0.12);
    // Drift from side to side rather than circle, so faces stay in view.
    this.controls.autoRotateSpeed = still ? 0 : Math.cos(time * 0.13) * 0.45;
    this.controls.update(elapsed);
    this.composer.render(elapsed);
  }
}
