import * as THREE from "three";
import { smokeTexture } from "./textures";

/** Smoke / dust / spray: soft round sprites with per-particle colour. */
export class Particles {
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private size: Float32Array;
  private tint: Float32Array;
  private head = 0;
  private max: number;
  readonly points: THREE.Points;

  constructor(scene: THREE.Scene, max = 900, additive = false) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.tint = new Float32Array(max * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aLife", new THREE.BufferAttribute(this.life, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute("aTint", new THREE.BufferAttribute(this.tint, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 400 }, uAlpha: { value: additive ? 1 : 0.62 }, uMap: { value: additive ? null : smokeTexture() } },
      vertexShader: `
        attribute float aLife; attribute float aSize; attribute vec3 aTint;
        uniform float uScale;
        varying float vLife; varying vec3 vTint; varying float vRot;
        void main(){
          vLife = aLife; vTint = aTint;
          vRot = float(gl_VertexID) * 2.399 + (1.0 - aLife) * (mod(float(gl_VertexID), 2.0) * 1.6 - 0.8);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aLife > 0.0 ? aSize * uScale / max(-mv.z, 0.5) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: additive ? undefined : `
        varying float vLife; varying vec3 vTint; varying float vRot; uniform float uAlpha; uniform sampler2D uMap;
        void main(){
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vRot), s = sin(vRot);
          vec4 t = texture2D(uMap, mat2(c, -s, s, c) * p + 0.5);
          // rolls out of the contact patch, thins as it expands; lit from above
          float a = t.a * smoothstep(0.0, 0.7, vLife) * uAlpha * step(length(p), 0.5);
          if (a < 0.008) discard;
          gl_FragColor = vec4(vTint * t.rgb * (1.08 - gl_PointCoord.y * 0.3), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    if (additive) mat.fragmentShader = `
        varying float vLife; varying vec3 vTint; uniform float uAlpha;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.12, d) * clamp(vLife, 0.0, 1.0) * uAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vTint, a);
        }`;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  setViewport(heightPx: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value =
      heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life;
    this.size[i] = size;
    this.tint[i * 3] = r; this.tint[i * 3 + 1] = g; this.tint[i * 3 + 2] = b;
  }

  update(dt: number, gravity: number, grow: number, fade: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt * fade;
      this.vel[i * 3 + 1] -= gravity * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += grow * dt;
    }
    const g = this.points.geometry;
    g.getAttribute("position").needsUpdate = true;
    g.getAttribute("aLife").needsUpdate = true;
    g.getAttribute("aSize").needsUpdate = true;
    g.getAttribute("aTint").needsUpdate = true;
  }
}

/** Rain streaks living in a box that wraps around the camera (all on the GPU). */
export class Rain {
  readonly lines: THREE.LineSegments;
  private mat: THREE.ShaderMaterial;
  private streak = new THREE.Vector3();

  constructor(scene: THREE.Scene, count = 1600) {
    const pos = new Float32Array(count * 6);
    const end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = Math.random() * 70, y = Math.random() * 40, z = Math.random() * 70;
      pos.set([x, y, z, x, y, z], i * 6);
      end[i * 2] = 0;
      end[i * 2 + 1] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uStreak: { value: this.streak }, uAlpha: { value: 0 } },
      vertexShader: `
        attribute float aEnd;
        uniform vec3 uCam; uniform float uTime; uniform vec3 uStreak;
        void main(){
          vec3 B = vec3(70.0, 40.0, 70.0);
          vec3 p = position + vec3(1.5, -26.0, 0.5) * uTime;
          p = mod(p - uCam, B) - B * 0.5 + uCam;
          p += uStreak * aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform float uAlpha; void main(){ gl_FragColor = vec4(0.78, 0.84, 0.92, uAlpha); }`,
    });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 6;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  update(cam: THREE.Vector3, camVel: THREE.Vector3, time: number, rain: number) {
    this.lines.visible = rain > 0.02;
    if (!this.lines.visible) return;
    this.mat.uniforms.uCam.value.copy(cam);
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uAlpha.value = Math.min(0.55, rain * 0.6);
    // streaks slant against the direction of travel
    this.streak.set(1.5 - camVel.x, -26 - camVel.y, 0.5 - camVel.z).multiplyScalar(0.035);
    if (this.streak.length() > 3.2) this.streak.setLength(3.2);
  }
}

/** Tyre marks: a ring buffer of thin dark quads laid on the road. */
export class SkidMarks {
  private pos: Float32Array;
  private head = 0;
  private max: number;
  private last = new Map<number, { x: number; y: number; z: number }>();
  readonly mesh: THREE.Mesh;

  constructor(scene: THREE.Scene, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 12);
    const idx = new Uint16Array(max * 6);
    for (let i = 0; i < max; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0x050505, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  mark(id: number, active: boolean, x: number, y: number, z: number, px: number, pz: number) {
    const prev = this.last.get(id);
    if (!active) {
      if (prev) this.last.delete(id);
      return;
    }
    if (!prev) {
      this.last.set(id, { x, y, z });
      return;
    }
    const dx = x - prev.x, dz = z - prev.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < 0.36) return;
    if (d2 < 36) {
      const w = 0.17;
      const o = this.head * 12;
      this.pos.set([
        prev.x - px * w, prev.y + 0.03, prev.z - pz * w, prev.x + px * w, prev.y + 0.03, prev.z + pz * w,
        x - px * w, y + 0.03, z - pz * w, x + px * w, y + 0.03, z + pz * w,
      ], o);
      this.head = (this.head + 1) % this.max;
      this.mesh.geometry.getAttribute("position").needsUpdate = true;
    }
    prev.x = x; prev.y = y; prev.z = z;
  }
}
