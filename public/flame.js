import * as THREE from "three";

const RADIUS = 1.75;
const TOP = 5.4;

// Smooth 3D noise in a texture: one lookup replaces eight hashes, so the flame
// can take many steps through the fire on an ordinary laptop.
function noiseTexture(size = 32) {
  const data = new Uint8Array(size ** 3 * 2);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 256;
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RGFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = position;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentShader = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform float uTime, uHeat, uHeight;
  uniform vec3 uEye;
  varying vec3 vWorld;

  const int STEPS = 44;

  float noise(vec3 p) { return texture(uNoise, p / 32.0).r; }
  float fbm(vec3 p) {
    return noise(p) * 0.54 + noise(p * 2.07 + 7.1) * 0.27 + noise(p * 4.3 + 3.7) * 0.13 + noise(p * 8.9) * 0.06;
  }

  // Heat to colour, roughly a black body from dull red to pale gold.
  vec3 glow(float t) {
    vec3 c = mix(vec3(0.42, 0.028, 0.004), vec3(1.0, 0.17, 0.018), smoothstep(0.0, 0.32, t));
    c = mix(c, vec3(1.0, 0.44, 0.07), smoothstep(0.28, 0.62, t));
    return mix(c, vec3(1.0, 0.77, 0.34), smoothstep(0.6, 1.0, t));
  }

  float flame(vec3 p, out float heat) {
    float y = p.y / uHeight;
    heat = 0.0;
    if (y < 0.0 || y > 1.15) return 0.0;
    float rise = uTime * (2.3 + uHeat * 1.3);

    // Slow sway and swirl, stronger higher up where the air is loose.
    vec2 sway = vec2(noise(vec3(1.5, p.y * 0.5 - rise * 0.35, 4.0)), noise(vec3(9.5, p.y * 0.5 - rise * 0.35, 8.0))) - 0.5;
    p.xz += sway * y * 1.5;
    float turn = y * 2.4 - uTime * 0.7;
    p.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p.xz;

    float curl = fbm(vec3(p.x * 1.7, p.y * 0.9 - rise, p.z * 1.7));
    float lick = fbm(vec3(p.x * 3.6 + curl * 2.2, p.y * 1.5 - rise * 1.5, p.z * 3.6));

    float width = (0.52 + 0.36 * uHeat) * (1.0 - pow(clamp(y, 0.0, 1.0), 1.35)) * (0.72 + 0.5 * smoothstep(0.0, 0.16, y));
    float body = 1.0 - length(p.xz) / max(width, 0.02);
    float density = body + (curl - 0.5) * (1.9 + y * 2.6) + (lick - 0.5) * (1.7 + y * 1.9);
    density = smoothstep(0.06, 0.8, density) * smoothstep(1.12, 0.55, y);
    heat = density * (1.0 - y * 0.8) * smoothstep(0.3, 0.62, lick * 0.6 + curl * 0.5 + body * 0.25);
    return density;
  }

  void main() {
    vec3 direction = normalize(vWorld - uEye);
    // Where the ray leaves the upright cylinder that holds the fire.
    vec2 o = uEye.xz, d = direction.xz;
    float a = dot(d, d), b = dot(o, d), c = dot(o, o) - ${(RADIUS * RADIUS).toFixed(4)};
    float root = b * b - a * c;
    if (root <= 0.0) discard;
    root = sqrt(root);
    float near = max((-b - root) / a, 0.0), far = (-b + root) / a;
    float stride = (far - near) / float(STEPS);
    // Jittering the start hides the slices.
    float at = near + stride * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453);

    vec3 light = vec3(0.0);
    float clear = 1.0;
    for (int i = 0; i < STEPS; i++) {
      float heat;
      float density = flame(uEye + direction * at, heat);
      if (density > 0.004) {
        float block = 1.0 - exp(-density * stride * 2.7);
        light += clear * block * glow(heat) * (0.55 + 0.95 * heat);
        clear *= 1.0 - block;
        if (clear < 0.03) break;
      }
      at += stride;
    }
    gl_FragColor = vec4(light, (1.0 - clear) * 0.82);
  }`;

export class Flame {
  height = 1;

  constructor() {
    this.uniforms = {
      uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uHeat: { value: 0 }, uHeight: { value: 1 }, uEye: { value: new THREE.Vector3() },
    };
    const geometry = new THREE.CylinderGeometry(RADIUS * 1.02, RADIUS * 1.02, TOP, 32, 1);
    geometry.translate(0, TOP / 2, 0);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.position.y = 0.12;
    this.mesh.renderOrder = 2;
  }

  update(time, heat, camera) {
    this.height = 0.75 + 3.3 * Math.min(heat, 1.3);
    this.uniforms.uTime.value = time;
    this.uniforms.uHeat.value = heat;
    this.uniforms.uHeight.value = this.height;
    this.uniforms.uEye.value.copy(camera.position).sub(this.mesh.position);
  }
}
