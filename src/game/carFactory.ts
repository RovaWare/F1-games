import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { carbonTexture, tyreTexture } from "./textures";
import { liveryTexture, REGIONS, type Region } from "./livery";

export interface CarLook {
  primary: number;
  secondary: number;
  number: number;
  team: string;
}

export interface CockpitRig {
  wheel: THREE.Object3D;
  leds: THREE.InstancedMesh;
  drawDisplay: (d: DisplayData) => void;
  poseArms: () => void;
  mirrors: THREE.MeshBasicMaterial;
}

export interface DisplayData { gear: string; speed: number; rpm: number; battery: number; lap: string; time: string; drs: boolean; delta: string }

export interface CarMesh {
  group: THREE.Group;
  /** sprung mass: everything except the wheels */
  chassis: THREE.Group;
  wheels: THREE.Object3D[]; // FL, FR, RL, RR spin nodes
  pivots: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  frontWing: THREE.Object3D;
  rearWing: THREE.Object3D;
  drsFlap: THREE.Object3D;
  rainLight: THREE.Mesh;
  paint: THREE.MeshPhysicalMaterial;
  /** parts hidden in the cockpit camera — player car only */
  cockpitHide: THREE.Object3D[];
  cockpit: CockpitRig | null;
}

type V3 = [number, number, number];
const CARBON = 0x34363b;
const DARK = 0x0b0c0e;
const TITAN = 0x8d9299;
/** uv of a pure white texel in the carbon map, used by painted trim */
const WHITE_UV: [number, number] = [8 / 256, 1 - 8 / 256];

export const RAIN_DIM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 0.01, 0.01) });
export const RAIN_BRIGHT = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.12, 0.08) });

let shared: { trim: THREE.MeshStandardMaterial; tyre: THREE.MeshStandardMaterial; rim: THREE.MeshStandardMaterial; cloth: THREE.MeshStandardMaterial } | null = null;
function materials() {
  if (!shared) {
    const weave = carbonTexture();
    shared = {
      trim: new THREE.MeshStandardMaterial({ vertexColors: true, map: weave, metalness: 0.25, roughness: 0.36, envMapIntensity: 1.1 }),
      tyre: new THREE.MeshStandardMaterial({ map: tyreTexture(), roughness: 0.82, metalness: 0 }),
      cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.5 }),
      rim: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.32, envMapIntensity: 1.3 }),
    };
    for (const m of Object.values(shared)) m.userData.shared = true;
  }
  return shared;
}

// ------------------------------------------------------------------ geometry toolkit
/** skin a closed tube through rings of points; orientation is fixed automatically */
function loft(rings: V3[][], uv?: (i: number, j: number) => [number, number], caps = true): THREE.BufferGeometry {
  const R = rings.length, N = rings[0].length;
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  rings.forEach((ring, i) => {
    for (let j = 0; j <= N; j++) {
      pos.push(...ring[j % N]);
      uvs.push(...(uv ? uv(i, j) : ([0, 0] as const)));
    }
  });
  const w = N + 1;
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < N; j++) {
    const a = i * w + j;
    idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
  }
  if (caps) for (const i of [0, R - 1]) {
    const c = pos.length / 3;
    const m: V3 = [0, 0, 0];
    rings[i].forEach((p) => { m[0] += p[0] / N; m[1] += p[1] / N; m[2] += p[2] / N; });
    pos.push(...m);
    uvs.push(...(uv ? uv(i, 0) : ([0, 0] as const)));
    const base = pos.length / 3;
    for (let j = 0; j <= N; j++) { pos.push(...rings[i][j % N]); uvs.push(...(uv ? uv(i, 0) : ([0, 0] as const))); }
    for (let j = 0; j < N; j++) i === 0 ? idx.push(c, base + j + 1, base + j) : idx.push(c, base + j, base + j + 1);
  }
  // signed volume decides whether the winding faces outwards
  let vol = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k]; idx[k] = idx[k + 1]; idx[k + 1] = t; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Sec { z: number; w: number; b: number; t: number; n?: number; cx?: number; dip?: number }

/** superellipse cross-section; j = 0 is bottom centre, then -X flank, top, +X flank */
function sectionRing(s: Sec, N: number): V3[] {
  const e = 2 / (s.n ?? 2.6), cy = (s.b + s.t) / 2, h = (s.t - s.b) / 2, cx = s.cx ?? 0;
  const at = (t: number): V3 => {
    const a = t * Math.PI * 2, sn = Math.sin(a), cs = Math.cos(a);
    return [cx - Math.sign(sn) * Math.pow(Math.abs(sn), e) * s.w, cy - Math.sign(cs) * Math.pow(Math.abs(cs), e) * h, s.z];
  };
  const out: V3[] = [];
  for (let j = 0; j < N; j++) {
    const t = j / N;
    const k = (t - 0.5) / 0.1;
    if (s.dip !== undefined && Math.abs(k) < 0.999) {
      const rim = at(0.4)[0];
      const x = Math.abs(rim) * 0.93 * Math.min(1, Math.abs(k) / 0.75) * (k < 0 ? -1 : 1);
      out.push([x, s.dip, s.z]);
    } else out.push(at(t));
  }
  return out;
}

function panel(secs: Sec[], r: Region, N: number): THREE.BufferGeometry {
  return loft(secs.map((s) => sectionRing(s, N)), (i, j) => [
    r.x + Math.min(0.999, Math.max(0.001, (r.z0 - secs[i].z) / (r.z0 - r.z1))) * r.w,
    1 - (r.y + Math.min(0.998, Math.max(0.002, j / N)) * r.h),
  ]);
}

/** smooth extra sections between the control sections */
function refine(secs: Sec[], k: number): Sec[] {
  const out: Sec[] = [];
  for (let i = 0; i < secs.length - 1; i++) {
    const p0 = secs[Math.max(0, i - 1)], a = secs[i], b = secs[i + 1], p3 = secs[Math.min(secs.length - 1, i + 2)];
    const steps = Math.abs(a.z - b.z) < 0.03 || (a.dip !== undefined) !== (b.dip !== undefined) ? 1 : k;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const f = (q0: number, q1: number, q2: number, q3: number) =>
        0.5 * (2 * q1 + (q2 - q0) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t * t + (3 * q1 - q0 - 3 * q2 + q3) * t * t * t);
      out.push({
        z: a.z + (b.z - a.z) * t, w: Math.max(0.005, f(p0.w, a.w, b.w, p3.w)), b: f(p0.b, a.b, b.b, p3.b), t: f(p0.t, a.t, b.t, p3.t),
        n: (a.n ?? 2.6) + ((b.n ?? 2.6) - (a.n ?? 2.6)) * t, cx: f(p0.cx ?? 0, a.cx ?? 0, b.cx ?? 0, p3.cx ?? 0),
        dip: a.dip === undefined ? undefined : a.dip + ((b.dip ?? a.dip) - a.dip) * t,
      });
    }
  }
  out.push(secs[secs.length - 1]);
  return out;
}

/** inverted-aerofoil wing element lofted across the span */
interface Span { x: number; y: number; z: number; c: number; a: number }
function wing(spans: Span[], thick = 0.09, camber = 0.1): THREE.BufferGeometry {
  const M = 7;
  return loft(spans.map((s) => {
    const ring: V3[] = [];
    const at = (u: number, side: number): V3 => {
      const th = thick * s.c * 1.3 * Math.sqrt(u) * (1 - u) + 0.0025;
      const up = side * th - camber * s.c * 4 * u * (1 - u);
      const d = u * s.c;
      return [s.x, s.y + d * Math.sin(s.a) + up * Math.cos(s.a), s.z - d * Math.cos(s.a) + up * Math.sin(s.a)];
    };
    for (let k = 0; k < M; k++) ring.push(at(1 - k / M, 1));
    for (let k = 0; k < M; k++) ring.push(at(k / M, -1));
    return ring;
  }));
}

/** flat plate from an outline in (z, y), thickness along x */
function plateX(pts: [number, number][], x: number, thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  g.rotateY(-Math.PI / 2); // shape x -> +z
  g.translate(x, 0, 0);
  return g;
}
/** flat plate from an outline in (x, z), thickness along y */
function plateY(pts: [number, number][], y: number, thick: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

function strut(a: V3, b: V3, r: number, flat = 1): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 8, 1);
  g.scale(1, 1, flat);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

const col = new THREE.Color();
/** collects vertex-coloured trim. "weave" parts show carbon fibre, others are painted */
class Trim {
  private geos: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: number, weave = false): this {
    const p = g.getAttribute("position"), nr = g.getAttribute("normal"), n = p.count;
    const c = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    col.set(color);
    for (let i = 0; i < n; i++) {
      c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b;
      if (weave) {
        const ax = Math.abs(nr.getX(i)), ay = Math.abs(nr.getY(i)), az = Math.abs(nr.getZ(i));
        const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
        uv[i * 2] = u * 6; uv[i * 2 + 1] = v * 6;
      } else { uv[i * 2] = WHITE_UV[0]; uv[i * 2 + 1] = WHITE_UV[1]; }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", p);
    out.setAttribute("normal", nr);
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    out.setAttribute("color", new THREE.BufferAttribute(c, 3));
    out.setIndex(g.index ?? new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
    this.geos.push(out);
    return this;
  }
  box(color: number, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, weave = false): this {
    const g = new THREE.BoxGeometry(w, h, d);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    return this.add(g, color, weave);
  }
  geometry(): THREE.BufferGeometry { return mergeGeometries(this.geos, false); }
  mesh(mat: THREE.Material, shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    return m;
  }
}

const mirrorSpan = (s: Span[]) => s.map((p) => ({ ...p, x: -p.x }));
const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number, seg = 16) => {
  const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7));
  g.scale(rx, ry, rz);
  g.computeVertexNormals();
  g.translate(x, y, z);
  return g;
};

// ------------------------------------------------------------------ wheels
export const WHEEL_R = 0.36;
export const WHEEL_POS: { x: number; z: number; sx: number }[] = [
  { x: -0.83, z: 1.95, sx: 0.84 }, { x: 0.83, z: 1.95, sx: 0.84 }, { x: -0.8, z: -1.55, sx: 1 }, { x: 0.8, z: -1.55, sx: 1 },
];
const TW = 0.43;

interface WheelGeos { tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry; disc: THREE.BufferGeometry }
function wheelGeometry(side: number): WheelGeos {
  const h = TW / 2;
  const prof: [number, number][] = [[0.232, -h + 0.035], [0.255, -h + 0.012], [0.292, -h + 0.001], [0.325, -h + 0.006], [0.346, -h + 0.028], [0.357, -h + 0.06], [0.3605, -0.07],
    [0.3605, 0.07], [0.357, h - 0.06], [0.346, h - 0.028], [0.325, h - 0.006], [0.292, h - 0.001], [0.255, h - 0.012], [0.232, h - 0.035]];
  const tyre = new THREE.LatheGeometry(prof.map(([r, a]) => new THREE.Vector2(r, a)), 40);
  tyre.rotateZ(-Math.PI / 2);

  const rim = new Trim();
  const lathe = (p: [number, number][], seg = 32) => {
    const g = new THREE.LatheGeometry(p.map(([r, a]) => new THREE.Vector2(r, a)), seg);
    g.rotateZ(-Math.PI / 2);
    return g;
  };
  const METAL = 0x2b2d32, LIP = 0xc9ccd1;
  // barrel, seen from inside
  rim.add(lathe([[0.226, h - 0.05], [0.21, h - 0.075], [0.205, h - 0.2]].reverse() as [number, number][]), METAL);
  rim.add(lathe([[0.222, h - 0.052], [0.232, h - 0.03], [0.24, h - 0.034]].reverse() as [number, number][]), LIP);
  // brake drum closes the inboard side
  rim.add(lathe([[0.0, -h + 0.03], [0.2, -h + 0.03], [0.228, -h + 0.05], [0.228, h - 0.2], [0.0, h - 0.2]].map(([r, a]) => [r, a] as [number, number]), 24), 0x101114);
  // ten slim twin spokes
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    for (const o of [-0.09, 0.09]) {
      const g = new THREE.BoxGeometry(0.022, 0.178, 0.015);
      g.rotateZ(0.12);
      g.rotateX(o * 0.9);
      g.translate(h - 0.075, 0.133, Math.sin(o) * 0.13);
      g.rotateX(a);
      rim.add(g, METAL);
    }
  }
  const hub = (r: number, len: number, x: number, seg: number, c: number) => {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    g.rotateZ(Math.PI / 2);
    g.translate(x, 0, 0);
    rim.add(g, c);
  };
  hub(0.056, 0.05, h - 0.075, 16, METAL);
  hub(0.03, 0.05, h - 0.045, 6, side > 0 ? 0xd01818 : 0x1c62d6);
  const rimG = rim.geometry();
  const disc = new THREE.RingGeometry(0.085, 0.176, 28);
  disc.rotateY(Math.PI / 2);
  disc.translate(h - 0.125, 0, 0);
  if (side < 0) [tyre, rimG, disc].forEach((g) => g.rotateY(Math.PI));
  return { tyre, rim: rimG, disc };
}

const DISC_COLD = new THREE.Color(0.035, 0.035, 0.04);
export function discColor(tempC: number, out: THREE.Color): THREE.Color {
  const k = Math.min(1, Math.max(0, (tempC - 420) / 520));
  return out.setRGB(DISC_COLD.r + 5.2 * k * k, DISC_COLD.g + 1.25 * k * k * k, DISC_COLD.b + 0.12 * k * k * k);
}

/** all wheels of the field in six instanced draws */
export class WheelFleet {
  readonly meshes: THREE.InstancedMesh[] = [];
  private c = new THREE.Color();
  constructor(scene: THREE.Scene, private cars: CarMesh[]) {
    const mat = materials();
    for (const side of [-1, 1]) {
      const g = wheelGeometry(side);
      const n = cars.length * 2;
      const mk = (geo: THREE.BufferGeometry, m: THREE.Material, shadow: boolean) => {
        const im = new THREE.InstancedMesh(geo, m, n);
        im.castShadow = shadow;
        im.receiveShadow = shadow;
        im.frustumCulled = false;
        scene.add(im);
        this.meshes.push(im);
        return im;
      };
      mk(g.tyre, mat.tyre, true);
      mk(g.rim, mat.rim, false);
      const d = mk(g.disc, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), false);
      for (let i = 0; i < n; i++) d.setColorAt(i, DISC_COLD);
    }
  }
  sync(temps: Float32Array) {
    this.cars.forEach((car, i) => {
      car.group.updateMatrixWorld(true);
      for (let w = 0; w < 4; w++) {
        const base = w % 2 === 0 ? 0 : 3, slot = i * 2 + (w > 1 ? 1 : 0);
        for (let k = 0; k < 3; k++) this.meshes[base + k].setMatrixAt(slot, car.wheels[w].matrixWorld);
        this.meshes[base + 2].setColorAt(slot, discColor(temps[i] - (w > 1 ? 130 : 0), this.c));
      }
    });
    this.meshes.forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }
}

// ------------------------------------------------------------------ car
const BODY: Sec[] = [
  { z: 3.36, w: 0.06, b: 0.2, t: 0.27, n: 2.2 }, { z: 3.3, w: 0.1, b: 0.185, t: 0.31, n: 2.3 }, { z: 3.0, w: 0.135, b: 0.18, t: 0.385, n: 2.5 },
  { z: 2.5, w: 0.165, b: 0.19, t: 0.485, n: 2.8 }, { z: 2.0, w: 0.2, b: 0.2, t: 0.57, n: 3.2 }, { z: 1.5, w: 0.245, b: 0.17, t: 0.64, n: 3.4 },
  { z: 1.1, w: 0.29, b: 0.13, t: 0.685, n: 3.4 }, { z: 0.84, w: 0.325, b: 0.11, t: 0.705, n: 3.2 }, { z: 0.82, w: 0.327, b: 0.11, t: 0.705, n: 3.2, dip: 0.34 },
  { z: 0.4, w: 0.365, b: 0.1, t: 0.72, n: 3.2, dip: 0.28 }, { z: -0.12, w: 0.375, b: 0.1, t: 0.755, n: 3.2, dip: 0.3 }, { z: -0.14, w: 0.375, b: 0.1, t: 0.76, n: 3.2 },
  { z: -0.5, w: 0.37, b: 0.1, t: 0.74, n: 2.8 }, { z: -1.0, w: 0.31, b: 0.1, t: 0.62, n: 2.6 }, { z: -1.5, w: 0.21, b: 0.12, t: 0.5, n: 2.4 },
  { z: -2.0, w: 0.13, b: 0.17, t: 0.44, n: 2.4 }, { z: -2.42, w: 0.075, b: 0.24, t: 0.4, n: 2.2 },
];
const COVER: Sec[] = [
  { z: -0.2, w: 0.115, b: 0.74, t: 0.985, n: 2.6 }, { z: -0.26, w: 0.135, b: 0.62, t: 1.0, n: 2.6 }, { z: -0.6, w: 0.16, b: 0.5, t: 0.985, n: 2.5 },
  { z: -1.1, w: 0.155, b: 0.4, t: 0.88, n: 2.3 }, { z: -1.6, w: 0.115, b: 0.35, t: 0.72, n: 2.2 }, { z: -2.1, w: 0.07, b: 0.32, t: 0.55, n: 2.1 }, { z: -2.42, w: 0.045, b: 0.3, t: 0.44, n: 2 },
];
const POD: Sec[] = [
  { z: 0.42, w: 0.2, cx: 0.57, b: 0.33, t: 0.6, n: 3.6 }, { z: 0.36, w: 0.225, cx: 0.575, b: 0.31, t: 0.625, n: 3.4 }, { z: 0.1, w: 0.255, cx: 0.565, b: 0.25, t: 0.645, n: 3 },
  { z: -0.35, w: 0.265, cx: 0.54, b: 0.17, t: 0.61, n: 2.8 }, { z: -0.8, w: 0.23, cx: 0.45, b: 0.13, t: 0.52, n: 2.6 }, { z: -1.2, w: 0.17, cx: 0.34, b: 0.12, t: 0.42, n: 2.4 },
  { z: -1.6, w: 0.115, cx: 0.24, b: 0.12, t: 0.34, n: 2.2 }, { z: -1.92, w: 0.07, cx: 0.16, b: 0.13, t: 0.28, n: 2 },
];

/** geometry that does not depend on the team is built once and shared */
let bodyGeo: THREE.BufferGeometry | null = null;
function bodyGeometry(): THREE.BufferGeometry {
  if (bodyGeo) return bodyGeo;
  const parts = [
    panel(refine(BODY, 3), REGIONS.body, 40),
    panel(refine(COVER, 3), REGIONS.cover, 24),
    panel(refine(POD, 3), REGIONS.podR, 24),
    panel(refine(POD.map((s) => ({ ...s, cx: -(s.cx ?? 0) })), 3), REGIONS.podL, 24),
  ];
  // shark fin, each face mapped to its own artwork
  const fin: [number, number][] = [[-0.85, 0.93], [-1.3, 0.955], [-2.2, 0.93], [-2.36, 0.86], [-2.36, 0.5], [-1.9, 0.56], [-1.3, 0.76]];
  const f = plateX(fin, 0, 0.012);
  const p = f.getAttribute("position"), nr = f.getAttribute("normal"), uv = f.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const right = nr.getX(i) >= 0, r = right ? REGIONS.finR : REGIONS.finL;
    const u = (r.z0 - p.getZ(i)) / (r.z0 - r.z1), v = (0.96 - p.getY(i)) / 0.5;
    uv.setXY(i, r.x + Math.min(0.99, Math.max(0.01, u)) * r.w, 1 - (r.y + Math.min(0.99, Math.max(0.01, right ? v : 1 - v)) * r.h));
  }
  f.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: p.count }, (_, i) => i), 1));
  parts.push(f);
  bodyGeo = mergeGeometries(parts, false);
  bodyGeo.userData.shared = true;
  return bodyGeo;
}

function chassisTrim(primary: number, secondary: number): Trim {
  const t = new Trim();
  // floor with sculpted edge, plank and diffuser
  const half: [number, number][] = [[0.3, 1.18], [0.56, 1.05], [0.76, 0.72], [0.82, 0.3], [0.82, -0.75], [0.74, -1.02], [0.52, -1.14], [0.5, -2.0]];
  t.add(plateY([...half, ...half.map(([x, z]) => [-x, z] as [number, number]).reverse()], 0.06, 0.022), CARBON, true);
  t.box(0x17120d, 0.3, 0.02, 3.6, 0, 0.05, -0.4);
  t.box(CARBON, 0.98, 0.016, 0.72, 0, 0.2, -2.24, 0.42, 0, 0, true);
  for (const x of [-0.49, -0.3, -0.12, 0.12, 0.3, 0.49]) t.add(plateX([[-1.9, 0.06], [-2.58, 0.1], [-2.58, 0.35], [-1.9, 0.1]], x, 0.01), CARBON, true);
  for (const s of [-1, 1]) {
    // floor-edge wing, fences and turning vanes
    t.add(wing([{ x: s * 0.86, y: 0.1, z: 0.5, c: 0.0 + 0.05, a: 0.1 }, { x: s * 0.8, y: 0.1, z: 0.5, c: 0.05, a: 0.1 }]), CARBON, true);
    t.add(plateX([[0.55, 0.08], [-0.75, 0.08], [-0.75, 0.13], [0.45, 0.15]], s * 0.822, 0.008), CARBON, true);
    for (const [x, z] of [[0.42, 1.12], [0.55, 1.04], [0.67, 0.92]] as const) t.add(plateX([[z, 0.06], [z - 0.34, 0.06], [z - 0.36, 0.3], [z - 0.12, 0.27]], s * x, 0.008), CARBON, true);
    // radiator inlet and internal shadow
    t.add(ellipsoid(s * 0.57, 0.467, 0.4, 0.17, 0.105, 0.035), 0x040405);
    // cooling louvres
    for (let k = 0; k < 6; k++) t.box(0x060607, 0.13, 0.008, 0.02, s * (0.5 - k * 0.012), 0.627 - k * 0.0165, -0.25 - k * 0.075, 0.28);
    // mirror stalks and housings
    t.add(strut([s * 0.3, 0.68, 0.8], [s * 0.5, 0.79, 0.74], 0.008, 2), CARBON, true);
    t.add(ellipsoid(s * 0.55, 0.805, 0.735, 0.105, 0.038, 0.05), primary);
    t.box(0x0a0b0d, 0.176, 0.056, 0.012, s * 0.55, 0.805, 0.69, 0, s * 0.12);
    // front suspension
    const fz = 1.95, hub: V3 = [s * 0.68, 0.36, fz];
    t.add(strut([s * 0.19, 0.53, fz + 0.28], [hub[0], 0.5, fz + 0.02], 0.011, 2.4), CARBON, true);
    t.add(strut([s * 0.22, 0.55, fz - 0.3], [hub[0], 0.5, fz - 0.02], 0.011, 2.4), CARBON, true);
    t.add(strut([s * 0.17, 0.26, fz + 0.26], [hub[0], 0.24, fz + 0.02], 0.011, 2.4), CARBON, true);
    t.add(strut([s * 0.2, 0.25, fz - 0.32], [hub[0], 0.24, fz - 0.02], 0.011, 2.4), CARBON, true);
    t.add(strut([s * 0.2, 0.52, fz - 0.02], [hub[0], 0.27, fz], 0.01), TITAN);
    t.add(strut([s * 0.18, 0.4, fz + 0.12], [hub[0], 0.38, fz + 0.14], 0.009), TITAN);
    // rear suspension + driveshaft
    const rz = -1.55, rx = s * 0.6;
    t.add(strut([s * 0.14, 0.45, rz + 0.36], [rx, 0.5, rz + 0.02], 0.011, 2.4), CARBON, true);
    t.add(strut([s * 0.1, 0.42, rz - 0.38], [rx, 0.5, rz - 0.02], 0.011, 2.4), CARBON, true);
    t.add(strut([s * 0.16, 0.22, rz + 0.38], [rx, 0.23, rz + 0.02], 0.012, 2.4), CARBON, true);
    t.add(strut([s * 0.1, 0.24, rz - 0.4], [rx, 0.23, rz - 0.02], 0.012, 2.4), CARBON, true);
    t.add(strut([s * 0.1, 0.34, rz], [rx, 0.36, rz], 0.022), 0x4b4f55);
    t.add(strut([s * 0.13, 0.46, rz + 0.12], [rx, 0.28, rz], 0.01), TITAN);
    // nose cameras
    t.add(ellipsoid(s * 0.2, 0.4, 2.7, 0.05, 0.022, 0.06, 10), secondary);
    // headrest pads
    t.box(0x101114, 0.055, 0.075, 0.42, s * 0.2, 0.735, 0.0, 0, s * 0.06);
  }
  // airbox intake with splitter
  t.add(ellipsoid(0, 0.872, -0.212, 0.092, 0.092, 0.03), 0x040405);
  t.box(CARBON, 0.012, 0.17, 0.05, 0, 0.872, -0.2, 0, 0, 0, true);
  t.box(0x101114, 0.3, 0.09, 0.09, 0, 0.745, -0.14);
  // T-camera
  t.box(DARK, 0.02, 0.05, 0.05, 0, 1.015, -0.4);
  t.add(ellipsoid(0, 1.045, -0.4, 0.095, 0.018, 0.035, 10), 0xe8c81a);
  // windscreen lip, antenna, pitot
  t.add(wing([{ x: -0.2, y: 0.69, z: 0.88, c: 0.07, a: 0.75 }, { x: 0, y: 0.715, z: 0.93, c: 0.075, a: 0.75 }, { x: 0.2, y: 0.69, z: 0.88, c: 0.07, a: 0.75 }], 0.05, 0), DARK);
  t.add(strut([0, 0.68, 1.2], [0, 0.78, 1.19], 0.0035), 0x202226);
  // exhaust and rear crash structure
  const ex = new THREE.CylinderGeometry(0.06, 0.066, 0.3, 18, 1, true);
  ex.rotateX(Math.PI / 2 - 0.08);
  ex.translate(0, 0.545, -2.4);
  t.add(ex, 0xa08a70);
  t.add(ellipsoid(0, 0.545, -2.45, 0.056, 0.056, 0.03, 12), 0x030303);
  t.box(CARBON, 0.11, 0.13, 0.34, 0, 0.32, -2.52, 0, 0, 0, true);
  return t;
}

function haloTrim(primary: number): Trim {
  const t = new Trim();
  const curve = new THREE.CatmullRomCurve3(([[-0.3, 0.755, -0.2], [-0.315, 0.86, -0.02], [-0.305, 0.94, 0.22], [-0.255, 0.972, 0.5], [-0.14, 0.982, 0.7], [0, 0.984, 0.765],
    [0.14, 0.982, 0.7], [0.255, 0.972, 0.5], [0.305, 0.94, 0.22], [0.315, 0.86, -0.02], [0.3, 0.755, -0.2]] as V3[]).map((p) => new THREE.Vector3(...p)));
  t.add(new THREE.TubeGeometry(curve, 64, 0.0205, 12), CARBON, true);
  t.add(wing([{ x: -0.009, y: 0.98, z: 0.8, c: 0.05, a: 0 }, { x: 0.009, y: 0.98, z: 0.8, c: 0.05, a: 0 }], 0.05, 0), CARBON, true);
  t.add(strut([0, 0.975, 0.77], [0, 0.69, 0.92], 0.0095, 2.6), CARBON, true);
  t.box(primary, 0.14, 0.005, 0.02, 0, 1.008, 0.755);
  return t;
}
function driver(primary: number, secondary: number): Trim {
  const t = new Trim();
  t.add(ellipsoid(0, 0.8, 0.06, 0.122, 0.138, 0.15, 24), secondary);
  t.add(ellipsoid(0, 0.812, 0.102, 0.108, 0.052, 0.124, 20), 0x07080c);
  t.add(ellipsoid(0, 0.868, 0.045, 0.092, 0.076, 0.125, 18), primary);
  t.box(primary, 0.1, 0.018, 0.05, 0, 0.925, 0.12, 0.35);
  t.add(ellipsoid(0, 0.725, 0.165, 0.07, 0.035, 0.05, 12), 0x15161a);
  t.add(ellipsoid(0, 0.57, -0.01, 0.21, 0.13, 0.13), primary);
  t.box(0x101114, 0.2, 0.03, 0.12, 0, 0.685, 0.02);
  return t;
}

function frontWingTrim(primary: number, secondary: number): Trim {
  const t = new Trim();
  const E: { y: number; z: number; c: number; a: number; dy: number; inner: number; c0: number }[] = [
    { y: 0.115, z: 3.46, c: 0.27, a: 0.05, dy: -0.025, inner: 0, c0: CARBON }, { y: 0.142, z: 3.24, c: 0.17, a: 0.24, dy: -0.01, inner: 0.1, c0: primary },
    { y: 0.187, z: 3.1, c: 0.15, a: 0.42, dy: 0.0, inner: 0.13, c0: primary }, { y: 0.245, z: 2.985, c: 0.135, a: 0.6, dy: 0.01, inner: 0.16, c0: secondary },
  ];
  E.forEach((e, k) => {
    const half: Span[] = [];
    for (let i = 0; i <= 7; i++) {
      const f = i / 7, x = e.inner + (0.955 - e.inner) * f;
      const sag = Math.sin(f * Math.PI) * 0.018;
      half.push({ x, y: e.y + e.dy * f + (k === 0 ? (1 - f) * 0.05 : (1 - f) * 0.02) - sag, z: e.z - f * f * 0.2, c: e.c * (1 - 0.18 * f), a: e.a * (0.5 + 0.5 * Math.min(1, f * 2.2)) * (1 - 0.25 * f) });
    }
    if (k === 0) t.add(wing([...mirrorSpan(half).reverse(), ...half.slice(1)], 0.1, 0.08), e.c0, true);
    else { t.add(wing(half), e.c0); t.add(wing(mirrorSpan(half)), e.c0); }
  });
  for (const s of [-1, 1]) {
    t.add(plateX([[3.36, 0.06], [3.3, 0.16], [3.02, 0.31], [2.72, 0.33], [2.72, 0.07]], s * 0.965, 0.012), primary);
    t.add(plateX([[3.3, 0.055], [2.74, 0.055], [2.74, 0.075], [3.3, 0.075]], s * 0.995, 0.06), CARBON, true);
    for (const x of [0.38, 0.62]) t.add(plateX([[3.38, 0.09], [3.0, 0.24], [2.95, 0.22], [3.2, 0.1]], s * x, 0.006), CARBON, true);
    t.add(strut([s * 0.05, 0.22, 3.3], [s * 0.05, 0.15, 3.34], 0.014, 3), CARBON, true);
  }
  return t;
}

function rearWingTrim(primary: number, secondary: number): Trim {
  const t = new Trim();
  const S = [-0.47, -0.25, 0, 0.25, 0.47];
  t.add(wing(S.map((x) => ({ x, y: 0.83 + 0.02 * Math.abs(x / 0.47) ** 2, z: -2.27, c: 0.31, a: 0.16 })), 0.1, 0.1), CARBON, true);
  t.add(wing([-0.42, 0, 0.42].map((x) => ({ x, y: 0.47, z: -2.36, c: 0.17, a: 0.3 })), 0.09, 0.1), CARBON, true);
  for (const s of [-1, 1]) {
    t.add(plateX([[-2.24, 0.93], [-2.3, 0.975], [-2.66, 0.99], [-2.74, 0.95], [-2.74, 0.78], [-2.62, 0.6], [-2.58, 0.42], [-2.4, 0.4], [-2.36, 0.62], [-2.24, 0.76]], s * 0.485, 0.014), primary);
    t.add(plateX([[-2.62, 0.96], [-2.72, 0.945], [-2.72, 0.8], [-2.64, 0.72]], s * 0.494, 0.004), secondary);
    // swan-neck pylons
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.09, 0.4, -2.36), new THREE.Vector3(s * 0.09, 0.72, -2.2), new THREE.Vector3(s * 0.09, 0.9, -2.26), new THREE.Vector3(s * 0.09, 0.86, -2.4)]);
    t.add(new THREE.TubeGeometry(c, 14, 0.014, 6), CARBON, true);
  }
  // DRS actuator pod
  t.add(ellipsoid(0, 0.95, -2.47, 0.024, 0.03, 0.09, 10), DARK);
  return t;
}

function buildCockpit(chassis: THREE.Group, primary: number, trim: THREE.Material): CockpitRig {
  const holder = new THREE.Group();
  holder.position.set(0, 0.688, 0.56);
  holder.rotation.x = 0.3;
  chassis.add(holder);
  const wheel = new THREE.Group();
  holder.add(wheel);

  // carbon-lined tub: side panels, knee panel, dash hood
  const tub = new Trim();
  for (const s of [-1, 1]) {
    tub.add(plateX([[0.79, 0.4], [0.79, 0.665], [0.1, 0.69], [0.1, 0.4]], s * 0.222, 0.012), CARBON, true);
    tub.box(0x15161a, 0.03, 0.05, 0.5, s * 0.212, 0.655, 0.36, 0.03);
    for (let k = 0; k < 3; k++) tub.box([0xe02020, 0xf2c200, 0x2b7bea][k], 0.01, 0.016, 0.02, s * 0.213, 0.6, 0.5 + k * 0.05);
  }
  tub.box(CARBON, 0.43, 0.012, 0.72, 0, 0.45, 0.44, -0.12, 0, 0, true);
  tub.box(CARBON, 0.44, 0.24, 0.012, 0, 0.56, 0.785, -0.12, 0, 0, true);
  tub.box(CARBON, 0.4, 0.012, 0.1, 0, 0.672, 0.76, 0.2, 0, 0, true);
  chassis.add(tub.mesh(trim, false));

  // carbon face plate
  const sh = new THREE.Shape();
  const o: [number, number][] = [[-0.1, 0.066], [0.1, 0.066], [0.128, 0.05], [0.128, -0.035], [0.085, -0.075], [0.04, -0.086], [-0.04, -0.086], [-0.085, -0.075], [-0.128, -0.035], [-0.128, 0.05]];
  o.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  const face = new THREE.ExtrudeGeometry(sh, { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 });
  const sw = new Trim();
  sw.add(face, CARBON, true);
  const knob = (x: number, y: number, r: number, c: number, h = 0.01) => {
    const g = new THREE.CylinderGeometry(r, r * 1.1, h, 14);
    g.rotateX(Math.PI / 2);
    g.translate(x, y, -0.006 - h / 2);
    sw.add(g, c);
  };
  for (const s of [-1, 1]) {
    const grip = new THREE.CapsuleGeometry(0.017, 0.095, 6, 12);
    grip.rotateZ(s * 0.1);
    grip.translate(s * 0.137, 0.002, 0.008);
    sw.add(grip, 0x141416);
    sw.box(0x3a3c42, 0.055, 0.035, 0.005, s * 0.095, 0.02, 0.042); // shift paddles
    sw.box(0x3a3c42, 0.05, 0.026, 0.005, s * 0.09, -0.032, 0.042);
  }
  const cols = [0xe02020, 0x1fbf4a, 0xf2c200, 0x2b7bea, 0xf0f0f0, 0xff7a00];
  [[-0.088, 0.045], [-0.088, 0.018], [-0.092, -0.01], [0.088, 0.045], [0.088, 0.018], [0.092, -0.01]].forEach(([x, y], i) => knob(x, y, 0.0068, cols[i]));
  [[-0.052, -0.05, 0xf2c200], [0, -0.058, 0xe02020], [0.052, -0.05, 0x2b7bea]].forEach(([x, y, c]) => { knob(x, y, 0.0145, 0x1c1d21, 0.012); knob(x, y, 0.006, c, 0.018); });
  sw.box(0x050506, 0.128, 0.072, 0.008, 0, 0.012, -0.006);
  const col0 = new THREE.CylinderGeometry(0.022, 0.03, 0.25, 12);
  col0.rotateX(Math.PI / 2);
  col0.translate(0, 0, 0.15);
  sw.add(col0, 0x24262b);
  // gloves: palm, wrapped fingers and thumb, turning with the wheel
  const gl = 0x17181c;
  for (const s of [-1, 1]) {
    sw.add(ellipsoid(s * 0.157, -0.002, -0.022, 0.021, 0.042, 0.026, 14), gl);
    for (let k = 0; k < 4; k++) {
      const f = new THREE.TorusGeometry(0.0245, 0.0095, 8, 12, Math.PI * 1.35);
      f.rotateX(Math.PI / 2);
      f.rotateY(s > 0 ? 0.6 : Math.PI + 1.3);
      f.translate(s * 0.138, 0.03 - k * 0.0205, 0.006);
      sw.add(f, gl);
    }
    const th = new THREE.CapsuleGeometry(0.0095, 0.03, 4, 8);
    th.rotateZ(s * 1.0);
    th.translate(s * 0.124, 0.034, -0.02);
    sw.add(th, gl);
    sw.add(ellipsoid(s * 0.172, -0.035, -0.05, 0.027, 0.03, 0.034, 12), gl);
  }
  wheel.add(sw.mesh(trim, false));

  // live display
  const c = document.createElement("canvas");
  c.width = 512; c.height = 288;
  const g = c.getContext("2d")!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const pg = new THREE.PlaneGeometry(0.12, 0.0675);
  pg.rotateY(Math.PI);
  const screen = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  screen.position.set(0, 0.012, -0.0115);
  wheel.add(screen);
  const drawDisplay = (d: DisplayData) => {
    g.fillStyle = "#05070a"; g.fillRect(0, 0, 512, 288);
    g.textBaseline = "middle"; g.textAlign = "center";
    g.fillStyle = "#161a21"; g.fillRect(172, 8, 168, 196);
    g.fillStyle = d.rpm > 0.93 ? "#ff3322" : "#ffd21f"; g.font = "900 190px Arial, sans-serif"; g.fillText(d.gear, 256, 114);
    g.fillStyle = "#fff"; g.font = "800 82px Arial, sans-serif"; g.fillText(String(d.speed), 86, 62, 156);
    g.fillStyle = "#7f8a99"; g.font = "700 24px Arial, sans-serif"; g.fillText("KM/H", 86, 116); g.fillText("LAP", 426, 116);
    g.fillStyle = "#fff"; g.font = "800 66px Arial, sans-serif"; g.fillText(d.lap, 426, 62, 156);
    g.fillStyle = "#0fd37a"; g.font = "800 38px Arial, sans-serif"; g.fillText(d.time, 86, 170, 160);
    g.fillStyle = d.drs ? "#12d64a" : "#20262e"; g.fillRect(352, 144, 148, 58);
    g.fillStyle = d.drs ? "#02140a" : "#5a6470"; g.fillText("DRS", 426, 174);
    g.fillStyle = "#20262e"; g.fillRect(12, 222, 488, 50);
    g.fillStyle = d.battery > 0.25 ? "#ffd21f" : "#ff3322"; g.fillRect(12, 222, 488 * d.battery, 50);
    g.fillStyle = "#05070a"; g.font = "900 32px Arial, sans-serif"; g.fillText(`ERS ${Math.round(d.battery * 100)}%`, 256, 248);
    tex.needsUpdate = true;
  };
  drawDisplay({ gear: "N", speed: 0, rpm: 0, battery: 1, lap: "1/3", time: "0:00.0", drs: false, delta: "" });

  const leds = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.004, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(), 15);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 15; i++) { leds.setMatrixAt(i, m.makeTranslation(0.077 - i * 0.011, 0.058, -0.007)); leds.setColorAt(i, new THREE.Color(0.05, 0.05, 0.05)); }
  leds.frustumCulled = false;
  wheel.add(leds);

  // forearms follow the hands
  const arms = [-1, 1].map((s) => {
    const a = new THREE.CylinderGeometry(0.043, 0.026, 1, 16);
    a.rotateX(-Math.PI / 2);
    a.translate(0, 0, 0.5);
    const cuff = new THREE.CylinderGeometry(0.029, 0.027, 0.1, 16);
    cuff.rotateX(-Math.PI / 2);
    cuff.translate(0, 0, 0.05);
    const mesh = new Trim().add(a, primary).add(cuff, 0x17181c).mesh(materials().cloth, false);
    chassis.add(mesh);
    return { s, mesh };
  });
  const v = new THREE.Vector3(), elbow = new THREE.Vector3();
  const poseArms = () => {
    for (const { s, mesh } of arms) {
      v.set(s * 0.175, -0.04, -0.055).applyEuler(wheel.rotation).applyEuler(holder.rotation).add(holder.position);
      elbow.set(s * 0.25, 0.43, 0.16);
      mesh.position.copy(v);
      const d = elbow.clone().sub(v);
      mesh.scale.set(1, 1, d.length());
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize());
    }
  };
  poseArms();

  // mirror glass, fed by a rear-view render target while in the cockpit camera
  const mirrors = new THREE.MeshBasicMaterial({ color: 0x3b4450 });
  for (const s of [-1, 1]) {
    const mg = new THREE.PlaneGeometry(0.164, 0.046);
    mg.rotateY(Math.PI);
    const uv = mg.getAttribute("uv") as THREE.BufferAttribute;
    // flipped horizontally like a real mirror; each side shows its half of the view
    for (let i = 0; i < uv.count; i++) { const u = 1 - uv.getX(i); uv.setX(i, s > 0 ? 0.5 + u * 0.5 : u * 0.5); }
    const mm = new THREE.Mesh(mg, mirrors);
    mm.position.set(s * 0.549, 0.805, 0.6825);
    mm.rotation.y = s * 0.12;
    chassis.add(mm);
  }
  return { wheel, leds, drawDisplay, poseArms, mirrors };
}

export interface BuildOptions { player?: boolean; standaloneWheels?: boolean; textureSize?: number }

export function buildCar(look: CarLook, opt: BuildOptions = {}): CarMesh {
  const { primary, secondary } = look;
  const mat = materials();
  const group = new THREE.Group();
  group.rotation.order = "YXZ";
  const chassis = new THREE.Group();
  group.add(chassis);

  const paint = new THREE.MeshPhysicalMaterial({
    map: liveryTexture(primary, secondary, look.number, look.team, opt.textureSize ?? 1024),
    metalness: 0.05, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.85,
  });
  const body = new THREE.Mesh(bodyGeometry(), paint);
  body.castShadow = body.receiveShadow = true;
  chassis.add(body, chassisTrim(primary, secondary).mesh(mat.trim));

  const cockpitHide: THREE.Object3D[] = [];
  const halo = haloTrim(primary).mesh(mat.trim);
  const man = driver(primary, secondary).mesh(mat.trim);
  chassis.add(halo, man);
  if (opt.player) cockpitHide.push(man);

  const frontWing = frontWingTrim(primary, secondary).mesh(mat.trim);
  const rearWing = rearWingTrim(primary, secondary).mesh(mat.trim);
  const drsFlap = new THREE.Group();
  drsFlap.position.set(0, 0.955, -2.7);
  const flap = new Trim().add(wing([-0.47, 0, 0.47].map((x) => ({ x, y: -0.055, z: 0.145, c: 0.165, a: 0.42 })), 0.09, 0.08), secondary).mesh(mat.trim);
  drsFlap.add(flap);
  rearWing.add(drsFlap);
  chassis.add(frontWing, rearWing);

  const lg = mergeGeometries([-0.045, 0, 0.045].map((y) => new THREE.BoxGeometry(0.075, 0.034, 0.02).translate(0, y, 0)));
  const rainLight = new THREE.Mesh(lg, RAIN_DIM);
  rainLight.position.set(0, 0.33, -2.7);
  chassis.add(rainLight);

  const wheels: THREE.Object3D[] = [], pivots: THREE.Object3D[] = [];
  const geos = opt.standaloneWheels ? [wheelGeometry(-1), wheelGeometry(1)] : null;
  WHEEL_POS.forEach((w, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(w.x, WHEEL_R, w.z);
    const spin = new THREE.Object3D();
    spin.scale.x = w.sx;
    if (geos) {
      const g = geos[i % 2];
      const ty = new THREE.Mesh(g.tyre, mat.tyre);
      ty.castShadow = true;
      spin.add(ty, new THREE.Mesh(g.rim, mat.rim), new THREE.Mesh(g.disc, new THREE.MeshBasicMaterial({ color: 0x2a2b2e, side: THREE.DoubleSide })));
    }
    pivot.add(spin);
    group.add(pivot);
    wheels.push(spin);
    pivots.push(pivot);
  });

  const cockpit = opt.player ? buildCockpit(chassis, primary, mat.trim) : null;
  return { group, chassis, wheels, pivots, frontPivots: pivots.slice(0, 2), frontWing, rearWing, drsFlap, rainLight, paint, cockpitHide, cockpit };
}
