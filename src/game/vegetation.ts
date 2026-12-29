import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, type TreeKind } from "./tracks";

/** paint a dark-to-light vertical gradient so crowns read as lit volumes */
function shade(g: THREE.BufferGeometry, low: number, high: number, y0: number, y1: number, jitter: number, rnd: () => number): THREE.BufferGeometry {
  const p = g.getAttribute("position"), a = new THREE.Color(low), b = new THREE.Color(high), c = new THREE.Color();
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    c.copy(a).lerp(b, Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0)))).multiplyScalar(1 + (rnd() - 0.5) * jitter);
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(out, 3));
  return g;
}
const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

export function treeGeometry(kind: TreeKind): { trunk: THREE.BufferGeometry; leaf: THREE.BufferGeometry; trunkColor: number } {
  const rnd = mulberry32(19);
  if (kind === "palm") {
    const trunk = new THREE.CylinderGeometry(0.13, 0.24, 7.2, 8, 5);
    trunk.translate(0, 3.6, 0);
    const p = trunk.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + Math.pow(p.getY(i) / 7.2, 2) * 0.7);
    const pos: number[] = [];
    for (let f = 0; f < 13; f++) {
      const a = (f / 13) * 6.283 + rnd() * 0.3, L = 2.7 + rnd() * 0.8, lift = 0.5 + rnd() * 0.8;
      const pt = (u: number, side: number): [number, number, number] => {
        const w = 0.42 * Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.08)) * side, r = u * L;
        const y = 7.2 + lift * u * 1.6 - u * u * 2.9 - Math.abs(side) * 0.16;
        return [0.7 + Math.cos(a) * r - Math.sin(a) * w, y, Math.sin(a) * r + Math.cos(a) * w];
      };
      for (let k = 0; k < 5; k++) for (const s of [-1, 1]) {
        const u0 = k / 5, u1 = (k + 1) / 5;
        pos.push(...pt(u0, 0), ...pt(u1, 0), ...pt(u0, s), ...pt(u1, 0), ...pt(u1, s), ...pt(u0, s));
      }
    }
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    leaf.computeVertexNormals();
    return { trunk, leaf: shade(leaf, 0x1d5a2c, 0x62a548, 5.2, 7.9, 0.25, rnd), trunkColor: 0x7d6a50 };
  }
  if (kind === "pine") {
    const trunk = new THREE.CylinderGeometry(0.14, 0.28, 3, 7);
    trunk.translate(0, 1.5, 0);
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 6; k++) {
      const f = k / 6, g = new THREE.ConeGeometry(2.25 * (1 - f * 0.82), 2.7 - f * 0.9, 11, 1, true);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const j = i % 2 ? 1.12 : 0.78; p.setXYZ(i, p.getX(i) * j, p.getY(i) - (i % 2 ? 0.22 : 0), p.getZ(i) * j); }
      g.computeVertexNormals();
      g.rotateY(k);
      g.translate(0, 2.4 + k * 1.28, 0);
      parts.push(flat(g));
    }
    return { trunk, leaf: shade(mergeGeometries(parts), 0x12301d, 0x3f7443, 1, 10, 0.35, rnd), trunkColor: 0x4a3524 };
  }
  if (kind === "cactus") {
    const mk = (r: number, h: number, x: number, y: number, rz = 0) => { const g = new THREE.CapsuleGeometry(r, h, 3, 9); g.rotateZ(rz); g.translate(x, y, 0); return g; };
    const trunk = new THREE.CylinderGeometry(0.2, 0.3, 0.4, 8);
    trunk.translate(0, 0.2, 0);
    const leaf = mergeGeometries([mk(0.34, 3.4, 0, 2), mk(0.2, 0.7, 0.55, 1.9, Math.PI / 2), mk(0.2, 1.2, 0.98, 2.6), mk(0.18, 0.6, -0.5, 2.5, Math.PI / 2), mk(0.18, 0.9, -0.88, 3)]);
    return { trunk, leaf: shade(leaf, 0x2c5a34, 0x6f9a58, 0, 4, 0.12, rnd), trunkColor: 0x6b5a3c };
  }
  const trunk = mergeGeometries([new THREE.CylinderGeometry(0.17, 0.34, 3.4, 8).translate(0, 1.7, 0), new THREE.CylinderGeometry(0.07, 0.13, 2, 6).rotateZ(0.7).translate(-0.7, 3.4, 0), new THREE.CylinderGeometry(0.07, 0.13, 2, 6).rotateZ(-0.6).translate(0.6, 3.5, 0.2)]);
  const lumps: [number, number, number, number][] = [[0, 5.2, 0, 1.9], [1.35, 4.5, 0.4, 1.4], [-1.3, 4.6, 0.5, 1.45], [0.3, 4.3, -1.4, 1.4], [-0.4, 4.2, 1.4, 1.3], [0.5, 6.4, 0.3, 1.25], [-0.8, 6, -0.6, 1.2]];
  const leaf = mergeGeometries(lumps.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.getAttribute("position");
    // position-hashed bumps keep shared corners welded; sphere normals stay soft
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i);
      const k = 1 + 0.2 * Math.sin(X * 6.1 + y) * Math.sin(Y * 5.3 + x) * Math.sin(Z * 6.7) + 0.09 * Math.sin(X * 15 + Y * 11 + Z * 13);
      p.setXYZ(i, X * k, Y * k * 0.88, Z * k);
    }
    return g.translate(x, y, z);
  }));
  return { trunk, leaf: shade(leaf, 0x1c3d18, 0x6b9a3c, 3, 7.4, 0.42, rnd), trunkColor: 0x4d3a28 };
}

/** a clump of seven blades */
export function grassTuft(): THREE.BufferGeometry {
  const rnd = mulberry32(3), pos: number[] = [], nor: number[] = [];
  for (let k = 0; k < 7; k++) {
    const a = rnd() * 6.28, x = (rnd() - 0.5) * 0.3, z = (rnd() - 0.5) * 0.3, h = 0.09 + rnd() * 0.11, w = 0.012, l = 0.05;
    pos.push(x - Math.cos(a) * w, 0, z - Math.sin(a) * w, x + Math.cos(a) * w, 0, z + Math.sin(a) * w, x - Math.sin(a) * l, h, z + Math.cos(a) * l);
    for (let i = 0; i < 3; i++) nor.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
