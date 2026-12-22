import * as THREE from "three";

const random = (min, max) => min + Math.random() * (max - min);

/** Ground, a ring of stones, pines, and the night sky. */
export class Forest {
  constructor() {
    this.group = new THREE.Group();
    this.group.add(this.#ground(), this.#stones(), this.#sky(), ...this.#pines(), this.#stars());
  }

  #ground() {
    const plane = new THREE.PlaneGeometry(90, 90, 180, 180);
    const position = plane.attributes.position;
    const colours = new Float32Array(position.count * 3);
    const soil = new THREE.Color("#2a2219");
    const grass = new THREE.Color("#1f3324");
    const colour = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const out = Math.hypot(x, y);
      const wave = Math.sin(x * 0.9 + 1.3) * Math.cos(y * 0.8) + Math.sin(x * 2.3 + y * 1.7) * 0.4;
      position.setZ(i, wave * 0.07 * Math.min(1, out / 5) + Math.random() * 0.035 + Math.max(0, out - 12) * 0.05);
      colour.lerpColors(soil, grass, THREE.MathUtils.smoothstep(out + wave * 0.6, 3.2, 6)).multiplyScalar(random(0.75, 1.15));
      colour.toArray(colours, i * 3);
    }
    plane.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    plane.computeVertexNormals();
    const mesh = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  #stones() {
    const count = 15;
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.27, 1), new THREE.MeshStandardMaterial({ color: 0x6b6a64, roughness: 0.95, flatShading: true }), count);
    const position = mesh.geometry.attributes.position;
    // Vertices are repeated per face, so nudge by position to keep the rock closed.
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const push = 1 + Math.sin(x * 23 + y * 31) * 0.1 + Math.sin(z * 27 - y * 13) * 0.1;
      position.setXYZ(i, x * push, y * push * 0.8, z * push);
    }
    mesh.geometry.computeVertexNormals();
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + random(-0.05, 0.05);
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(random(-0.3, 0.3), random(0, 6), random(-0.3, 0.3)));
      const size = random(0.8, 1.25);
      matrix.compose(new THREE.Vector3(Math.cos(angle) * 1.42, 0.12, Math.sin(angle) * 1.42), turn, new THREE.Vector3(size, size, size));
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color().setScalar(random(0.7, 1.1)));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  #pines() {
    const count = 130;
    const spots = Array.from({ length: count }, (_, i) => {
      // Leave a clearing on the camera's side, or trees would hide the fire.
      const angle = random(1.75, Math.PI * 2 - 1.75);
      const out = 9.5 + (i / count) * 22 + random(-1, 1);
      return { x: Math.sin(angle) * out, z: Math.cos(angle) * out, size: random(0.8, 1.6) + i / count, turn: random(0, 6) };
    });
    const tiers = [[1.35, 1.9, 1.35], [1.08, 1.7, 2.35], [0.78, 1.5, 3.25], [0.45, 1.2, 4.05]].map(([radius, height, y]) => {
      const cone = new THREE.ConeGeometry(radius, height, 9, 1);
      cone.translate(0, y, 0);
      return new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: 0x2c5c45, roughness: 1, flatShading: true }), count);
    });
    const trunkShape = new THREE.CylinderGeometry(0.12, 0.17, 1.1, 7);
    trunkShape.translate(0, 0.3, 0);
    const trunks = new THREE.InstancedMesh(trunkShape, new THREE.MeshStandardMaterial({ color: 0x3a2a1d, roughness: 1 }), count);
    const matrix = new THREE.Matrix4();
    spots.forEach(({ x, z, size, turn }, i) => {
      const ground = Math.max(0, Math.hypot(x, z) - 12) * 0.05;
      const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(random(-0.04, 0.04), turn, random(-0.04, 0.04)));
      matrix.compose(new THREE.Vector3(x, ground, z), rotation, new THREE.Vector3(size, size * 1.1, size));
      for (const mesh of [...tiers, trunks]) mesh.setMatrixAt(i, matrix);
    });
    return [...tiers, trunks];
  }

  #sky() {
    return new THREE.Mesh(
      new THREE.SphereGeometry(90, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        vertexShader: "varying vec3 vAt; void main() { vAt = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec3 vAt; void main() {
          float up = clamp(vAt.y, 0.0, 1.0);
          vec3 c = mix(vec3(0.022, 0.07, 0.075), vec3(0.005, 0.016, 0.032), smoothstep(0.0, 0.5, up));
          gl_FragColor = vec4(c, 1.0); }`,
      }),
    );
  }

  #stars() {
    const count = 700;
    const at = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const up = random(0.08, 1);
      const out = Math.sqrt(1 - up * up);
      at.set([Math.cos(angle) * out * 80, up * 80, Math.sin(angle) * out * 80], i * 3);
      seed[i] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.starTime = { value: 0 };
    return new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: this.starTime, uRatio: { value: Math.min(devicePixelRatio, 2) } },
      vertexShader: `attribute float aSeed; uniform float uTime, uRatio; varying float vLight; void main() {
        vLight = (0.25 + aSeed * aSeed * 0.75) * (0.75 + 0.25 * sin(uTime * (0.6 + aSeed * 2.0) + aSeed * 80.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = (1.0 + aSeed * aSeed * 1.8) * uRatio; }`,
      fragmentShader: "varying float vLight; void main() { float d = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vec3(0.75, 0.86, 0.95) * vLight, d * vLight); }",
    }));
  }

  update(time) {
    this.starTime.value = time;
  }
}
