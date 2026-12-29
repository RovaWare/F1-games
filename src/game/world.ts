import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32, type TrackData } from "./tracks";
import { asphaltTextures, barrierTexture, canvasTex, crowdTexture, css, fenceTexture, grassTexture, gravelTextures, kerbTexture, roadTexture } from "./textures";
import { grassTuft, treeGeometry } from "./vegetation";

export interface World {
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  setStartLights(lit: number): void;
  setDetail(q: number): void;
  update(camPos: THREE.Vector3, dt: number, rain: number, wet: number): void;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ noise
function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
function fbm(x: number, z: number): number {
  return vnoise(x, z) * 0.55 + vnoise(x * 2.1 + 17, z * 2.1 - 9) * 0.3 + vnoise(x * 4.3 - 5, z * 4.3 + 31) * 0.15;
}

// ------------------------------------------------------------------ terrain function
function detectBridges(t: TrackData): Uint8Array {
  const isBridge = new Uint8Array(t.n);
  const gap = Math.round(120 / t.ds);
  const pad = Math.round(40 / t.ds);
  for (let i = 0; i < t.n; i++) {
    let minD = Infinity;
    for (let j = 0; j < t.n; j++) {
      const di = Math.abs(i - j);
      if (Math.min(di, t.n - di) < gap) continue;
      if (t.py[j] >= t.py[i] - 4) continue;
      const d = Math.hypot(t.px[i] - t.px[j], t.pz[i] - t.pz[j]);
      if (d < minD) minD = d;
    }
    if (minD < 26) {
      for (let k = -pad; k <= pad; k++) isBridge[(i + k + t.n) % t.n] = 1;
    }
  }
  return isBridge;
}

class Terrain {
  private cx: Float32Array;
  private cz: Float32Array;
  d = 0;
  dg = 0;
  constructor(private t: TrackData, private isBridge: Uint8Array) {
    const m = Math.ceil(t.n / 8);
    this.cx = new Float32Array(m);
    this.cz = new Float32Array(m);
    for (let j = 0; j < m; j++) {
      this.cx[j] = t.px[Math.min(j * 8, t.n - 1)];
      this.cz[j] = t.pz[Math.min(j * 8, t.n - 1)];
    }
  }
  /** ground height; also stores distance to any track in this.d and ground-level track in this.dg */
  height(x: number, z: number): number {
    const t = this.t;
    const th = t.def.theme;
    let dc = Infinity;
    for (let j = 0; j < this.cx.length; j++) {
      const dx = this.cx[j] - x, dz = this.cz[j] - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < dc) dc = d2;
    }
    let d = Math.sqrt(dc);
    let dg = d;
    let hT = 0;
    let yCap = Infinity;
    if (d < 110) {
      let dminAll = Infinity, dminG = Infinity, ws = 0, hs = 0;
      const m = this.cx.length;
      for (let j = 0; j < m; j++) {
        const dx0 = this.cx[j] - x, dz0 = this.cz[j] - z;
        if (dx0 * dx0 + dz0 * dz0 > 20000) continue;
        const end = Math.min((j + 1) * 8, t.n);
        for (let i = j * 8; i < end; i++) {
          const dx = t.px[i] - x, dz = t.pz[i] - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < dminAll) dminAll = d2;
          if (this.isBridge[i]) continue;
          if (d2 < dminG) dminG = d2;
          if (d2 < 342 && t.py[i] < yCap) yCap = t.py[i];
          if (d2 < 8100) {
            const q = d2 + 4;
            const w = 1 / (q * q * q);
            ws += w;
            hs += w * t.py[i];
          }
        }
      }
      d = Math.sqrt(dminAll);
      dg = Math.sqrt(dminG);
      hT = ws > 0 ? hs / ws : 0;
      if (yCap < Infinity) hT = Math.min(hT, yCap);
    }
    this.d = d;
    this.dg = dg;
    let far = 0.9;
    if (th.hillAmp > 0) {
      const f = fbm(x / th.hillScale + 40, z / th.hillScale + 40);
      const edge = Math.min(
        smooth(t.minX - 520, t.minX - 380, x), 1 - smooth(t.maxX + 380, t.maxX + 520, x),
        smooth(t.minZ - 520, t.minZ - 380, z), 1 - smooth(t.maxZ + 380, t.maxZ + 520, z)
      );
      far += th.hillAmp * Math.pow(f, 1.7) * 1.6 * smooth(50, 330, dg) * edge;
    }
    if (th.sea) {
      const m = smooth(-30, 30, x * th.sea.dir[0] + z * th.sea.dir[1] - th.sea.offset);
      far = far * (1 - m) - 7 * m;
    }
    const near = 1 - smooth(28, 68, dg);
    const out = far * (1 - near) + (hT - 0.65) * near;
    return yCap < Infinity ? Math.min(out, yCap - 0.65) : out;
  }
}

// ------------------------------------------------------------------ geometry helpers
interface RibbonOpts {
  y0?: number;
  y1?: number;
  mask?: (i: number) => boolean;
  color?: (i: number, side: number, out: THREE.Color) => void;
  vScale?: number;
  swap?: boolean;
  flip?: boolean;
}

function ribbon(t: TrackData, lat0: number, lat1: number, o: RibbonOpts = {}): THREE.BufferGeometry {
  const n = t.n;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  let prevOK = false;
  let vc = 0;
  const vs = o.vScale ?? 10;
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    if (o.mask && !o.mask(i)) { prevOK = false; continue; }
    const v = ((o.flip ? -1 : 1) * (k * t.ds)) / vs;
    pos.push(
      t.px[i] + t.nx[i] * lat0, t.py[i] + (o.y0 ?? 0), t.pz[i] + t.nz[i] * lat0,
      t.px[i] + t.nx[i] * lat1, t.py[i] + (o.y1 ?? o.y0 ?? 0), t.pz[i] + t.nz[i] * lat1
    );
    if (o.swap) uv.push(v, 0, v, 1);
    else uv.push(0, v, 1, v);
    if (o.color) {
      o.color(i, 0, c); col.push(c.r, c.g, c.b);
      o.color(i, 1, c); col.push(c.r, c.g, c.b);
    }
    if (prevOK) { const a = vc - 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    vc += 2;
    prevOK = true;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (o.color) g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)
  ));
  return g;
}

// ------------------------------------------------------------------ world
export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer, t: TrackData, shadowSize: number): World {
  const th = t.def.theme;
  const rnd = mulberry32(t.def.elevSeed * 31 + 5);
  const isBridge = detectBridges(t);
  const notBridge = (i: number) => !isBridge[i];
  const terrain = new Terrain(t, isBridge);
  const hw = t.halfWidth;
  const wall = t.wallDist;
  const frame = (s: number, lat: number) => {
    const p = t.posAt(s, lat, { x: 0, y: 0, z: 0 });
    return { ...p, h: t.headingAt(s) };
  };

  // ---------------- sky + environment
  const sunDir = new THREE.Vector3(...th.sunDir).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, defines: { OCTAVES: 5 },
    uniforms: {
      uTop: { value: new THREE.Color(th.skyTop) }, uHorizon: { value: new THREE.Color(th.skyHorizon) },
      uSunDir: { value: sunDir }, uSunColor: { value: new THREE.Color(th.sunColor) },
      uNight: { value: th.night ? 1 : 0 }, uDim: { value: 0 }, uTime: { value: 0 }, uCloud: { value: th.clouds ? 0.5 : th.night ? 0.22 : 0.2 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
      uniform float uNight; uniform float uDim; uniform float uTime; uniform float uCloud;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, v = 0.0; for (int i = 0; i < OCTAVES; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.5));
        if (h < 0.0) col = mix(uHorizon, uHorizon * 0.55, clamp(-h * 6.0, 0.0, 1.0));
        float s = max(dot(d, uSunDir), 0.0);
        float disc = mix(6.0, 1.6, uNight);
        col += uSunColor * (pow(s, 900.0) * disc + pow(s, 14.0) * mix(0.28, 0.06, uNight));
        if (uNight > 0.5) {
          vec3 p = d * 260.0;
          vec3 c = floor(p);
          float n = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float r = length(fract(p) - 0.5);
          col += vec3(0.9, 0.95, 1.0) * step(0.992, n) * smoothstep(0.4, 0.05, r) * smoothstep(0.02, 0.3, h) * (0.5 + fract(n * 91.7));
        }
        if (h > 0.01) {
          // cumulus layer, lit from the sun side, thinning into the horizon haze
          vec2 q = d.xz / (h + 0.12) * 1.15 + uTime * vec2(0.004, 0.0015);
          float cover = uCloud + uDim * 0.45;
          float n = fbm(q);
          float m = smoothstep(0.78 - cover * 0.5, 1.0 - cover * 0.42, n);
          #if OCTAVES > 3
          float lit = clamp(0.62 + (n - fbm(q + uSunDir.xz * 0.16)) * 2.6, 0.25, 1.15);
          #else
          float lit = 0.9;
          #endif
          vec3 cc = mix(mix(uHorizon * 0.62, vec3(1.0), lit), vec3(0.05, 0.06, 0.1) * lit, uNight);
          col = mix(col, cc, m * smoothstep(0.01, 0.2, h) * 0.92);
        }
        float g = dot(col, vec3(0.3333));
        col = mix(col, vec3(g) * 0.5, uDim);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const skyGeo = new THREE.SphereGeometry(1, 32, 16);
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.scale.setScalar(4800);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  try {
    const pm = new THREE.PMREMGenerator(renderer);
    const es = new THREE.Scene();
    const em = new THREE.Mesh(skyGeo, skyMat);
    em.scale.setScalar(50);
    es.add(em);
    scene.environment = pm.fromScene(es, 0, 0.1, 200).texture;
    scene.environmentIntensity = th.envIntensity;
    pm.dispose();
  } catch { /* reflections are optional */ }

  const baseFog = new THREE.Color(th.fog);
  const rainFog = new THREE.Color(th.night ? 0x10141c : 0x8f979f);
  scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);

  const hemi = new THREE.HemisphereLight(th.hemiSky, th.hemiGround, th.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(th.sunColor, th.sunIntensity);
  sun.castShadow = shadowSize > 0;
  sun.shadow.mapSize.set(Math.max(shadowSize, 512), Math.max(shadowSize, 512));
  const sc = sun.shadow.camera;
  sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52; sc.near = 20; sc.far = 520;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  // ---------------- terrain mesh
  const cell = 6;
  const M = 520;
  const x0 = t.minX - M, z0 = t.minZ - M;
  const nxv = Math.ceil((t.maxX - t.minX + 2 * M) / cell) + 1;
  const nzv = Math.ceil((t.maxZ - t.minZ + 2 * M) / cell) + 1;
  const tpos = new Float32Array(nxv * nzv * 3);
  const tcol = new Float32Array(nxv * nzv * 3);
  const tdist = new Float32Array(nxv * nzv);
  for (let iz = 0; iz < nzv; iz++) {
    for (let ix = 0; ix < nxv; ix++) {
      const k = iz * nxv + ix;
      const x = x0 + ix * cell, z = z0 + iz * cell;
      tpos[k * 3] = x;
      tpos[k * 3 + 1] = terrain.height(x, z);
      tpos[k * 3 + 2] = z;
      tdist[k] = terrain.dg;
    }
  }
  const cG = new THREE.Color(th.ground), cG2 = new THREE.Color(th.ground2), cR = new THREE.Color(th.rock);
  const cSnow = new THREE.Color(0xf2f5f8), cBeach = new THREE.Color(th.beach ?? th.ground), cc = new THREE.Color();
  for (let iz = 0; iz < nzv; iz++) {
    for (let ix = 0; ix < nxv; ix++) {
      const k = iz * nxv + ix;
      const y = tpos[k * 3 + 1];
      const xa = tpos[(iz * nxv + Math.min(ix + 1, nxv - 1)) * 3 + 1] - tpos[(iz * nxv + Math.max(ix - 1, 0)) * 3 + 1];
      const za = tpos[(Math.min(iz + 1, nzv - 1) * nxv + ix) * 3 + 1] - tpos[(Math.max(iz - 1, 0) * nxv + ix) * 3 + 1];
      const slope = Math.hypot(xa, za) / (2 * cell);
      const nz = vnoise(tpos[k * 3] * 0.02, tpos[k * 3 + 2] * 0.02);
      cc.copy(cG).lerp(cG2, tdist[k] < 22 ? 0 : nz);
      if (tdist[k] > 26) cc.lerp(cR, smooth(0.45, 0.85, slope));
      if (y > th.snowLine) cc.lerp(cSnow, smooth(th.snowLine, th.snowLine + 14, y + nz * 8));
      if (th.beach !== null && y < 1.5 && tdist[k] > 30) cc.lerp(cBeach, smooth(1.5, 0.6, y));
      if (y < 0) cc.multiplyScalar(0.6);
      tcol[k * 3] = cc.r; tcol[k * 3 + 1] = cc.g; tcol[k * 3 + 2] = cc.b;
    }
  }
  const tidx = new Uint32Array((nxv - 1) * (nzv - 1) * 6);
  let ti = 0;
  for (let iz = 0; iz < nzv - 1; iz++) {
    for (let ix = 0; ix < nxv - 1; ix++) {
      const a = iz * nxv + ix, b = a + 1, c2 = a + nxv, d = c2 + 1;
      tidx[ti++] = a; tidx[ti++] = c2; tidx[ti++] = b;
      tidx[ti++] = b; tidx[ti++] = c2; tidx[ti++] = d;
    }
  }
  const tgeo = new THREE.BufferGeometry();
  tgeo.setAttribute("position", new THREE.BufferAttribute(tpos, 3));
  tgeo.setAttribute("color", new THREE.BufferAttribute(tcol, 3));
  tgeo.setIndex(new THREE.BufferAttribute(tidx, 1));
  tgeo.computeVertexNormals();
  // grass / soil detail is multiplied with the painted vertex colours; uv = world metres
  const worldUv = (g: THREE.BufferGeometry, scale: number) => {
    const p = g.getAttribute("position");
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / scale; uv[i * 2 + 1] = p.getZ(i) / scale; }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return g;
  };
  worldUv(tgeo, 5.5);
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grassTexture(), roughness: 1, metalness: 0, envMapIntensity: 0.5 });
  groundMat.color.setRGB(1.5, 1.28, 1.35);
  const terrainMesh = new THREE.Mesh(tgeo, groundMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // far ground beyond the terrain grid (land side only when there is a sea)
  const farGround = new THREE.Mesh(
    new THREE.PlaneGeometry(9000, 9000),
    new THREE.MeshStandardMaterial({ color: th.ground2, roughness: 1 })
  );
  farGround.rotation.x = -Math.PI / 2;
  farGround.position.set((t.minX + t.maxX) / 2, 0.82, (t.minZ + t.maxZ) / 2);
  if (th.sea) {
    farGround.position.x = th.sea.dir[0] !== 0 ? th.sea.dir[0] * (th.sea.offset - 36 - 4500) : farGround.position.x;
    farGround.position.z = th.sea.dir[1] !== 0 ? th.sea.dir[1] * (th.sea.offset - 36 - 4500) : farGround.position.z;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(12000, 12000),
      new THREE.MeshStandardMaterial({ color: th.sea.color, roughness: 0.12, metalness: 0.7 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    scene.add(water);
  }
  scene.add(farGround);

  // ---------------- road surface
  const asphalt = asphaltTextures();
  const roadTex = roadTexture(asphalt.height, 512);
  asphalt.normal.repeat.set(6, 12);
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, normalMap: asphalt.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.86, metalness: 0.02 });
  const road = new THREE.Mesh(ribbon(t, -hw, hw, { vScale: 28 }), roadMat);
  road.receiveShadow = true;
  scene.add(road);

  // ---------------- verges, run-off and skirts
  const corner = new Float32Array(t.n);
  for (let i = 0; i < t.n; i++) corner[i] = t.curb[i];
  for (let p = 0; p < 6; p++) {
    const tmp = corner.slice();
    for (let i = 0; i < t.n; i++) corner[i] = (tmp[(i - 1 + t.n) % t.n] + 2 * tmp[i] + tmp[(i + 1) % t.n]) / 4;
  }
  const cRun = new THREE.Color(th.runoff);
  const vergeColor = (i: number, _side: number, out: THREE.Color) => {
    out.copy(cG).lerp(cRun, corner[i] * 0.25).multiplyScalar((Math.floor((i * t.ds) / 16) % 2 === 0 ? 0.9 : 1.02) + 0.06 * hash2(i, 3));
  };
  const grassColor = (_i: number, _s: number, out: THREE.Color) => { out.copy(cG); };
  const vergeGeo = mergeGeometries([
    ribbon(t, -(wall + 4.5), -hw, { y0: -0.03, color: vergeColor, mask: notBridge }),
    ribbon(t, hw, wall + 4.5, { y0: -0.03, color: vergeColor, mask: notBridge }),
    ribbon(t, -(wall + 9), -(wall + 4.5), { y0: -3, y1: -0.03, color: grassColor, mask: notBridge }),
    ribbon(t, wall + 4.5, wall + 9, { y0: -0.03, y1: -3, color: grassColor, mask: notBridge }),
  ]);
  const verge = new THREE.Mesh(worldUv(vergeGeo, 5.5), groundMat);
  verge.receiveShadow = true;
  scene.add(verge);

  // ---------------- bridge deck & soffit on overpass spans
  const hasBridge = isBridge.some((v) => v === 1);
  if (hasBridge) {
    const isBr = (i: number) => isBridge[i] === 1;
    const bridgeGeo = mergeGeometries([
      ribbon(t, -wall - 0.35, -hw, { y0: -0.02, mask: isBr }),
      ribbon(t, hw, wall + 0.35, { y0: -0.02, mask: isBr }),
      ribbon(t, wall + 0.35, -(wall + 0.35), { y0: -1.15, mask: isBr }),
      ribbon(t, wall + 0.35, wall + 0.35, { y0: -1.15, y1: 0.02, swap: true, flip: true, mask: isBr }),
      ribbon(t, -(wall + 0.35), -(wall + 0.35), { y0: -1.15, y1: 0.02, swap: true, mask: isBr }),
    ]);
    const bridgeMesh = new THREE.Mesh(bridgeGeo, new THREE.MeshStandardMaterial({ color: 0x3a3d45, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide }));
    bridgeMesh.castShadow = true;
    bridgeMesh.receiveShadow = true;
    scene.add(bridgeMesh);
  }

  // ---------------- run-off: gravel traps, or painted asphalt on circuits that use it
  const paved = th.offroadMu > 0.7;
  const trapMask = (i: number) => !isBridge[i] && corner[i] > 0.4;
  const trapGeo = worldUv(mergeGeometries([
    ribbon(t, hw + 1.2, wall, { y0: -0.012, mask: trapMask }), ribbon(t, -wall, -(hw + 1.2), { y0: -0.012, mask: trapMask }),
  ]), 2.6);
  const stones = paved ? null : gravelTextures(th.runoff);
  const pavedNormal = asphalt.normal.clone();
  pavedNormal.repeat.set(1, 1);
  const trap = new THREE.Mesh(trapGeo, new THREE.MeshStandardMaterial({
    color: paved ? th.runoff : 0xffffff, map: stones?.map ?? null, normalMap: stones?.normal ?? pavedNormal, roughness: paved ? 0.85 : 1,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  trap.receiveShadow = true;
  scene.add(trap);

  // ---------------- kerbs
  const kerbMask = (i: number) => t.curb[i] === 1;
  const kerbGeo = mergeGeometries([1, -1].flatMap((sd) => ([[hw - 0.15, hw + 0.2, 0.012, 0.042], [hw + 0.2, hw + 1.15, 0.042, 0.05], [hw + 1.15, hw + 1.3, 0.05, -0.02]] as const).map(([a, b, ya, yb]) =>
    sd > 0 ? ribbon(t, a, b, { y0: ya, y1: yb, mask: kerbMask, vScale: 6 }) : ribbon(t, -b, -a, { y0: yb, y1: ya, mask: kerbMask, vScale: 6 }))));
  const kerbs = new THREE.Mesh(kerbGeo, new THREE.MeshStandardMaterial({ map: kerbTexture(th.night ? 0x1e6bff : 0xc8120e), roughness: 0.62 }));
  kerbs.receiveShadow = true;
  scene.add(kerbs);

  // ---------------- walls
  const wallTex = barrierTexture(th.wall, th.stripe, th.night);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.75, side: THREE.DoubleSide });
  const wallGeo = mergeGeometries([
    ribbon(t, wall, wall, { y0: -0.4, y1: 1.1, swap: true, vScale: 48, flip: true }),
    ribbon(t, -wall, -wall, { y0: -0.4, y1: 1.1, swap: true, vScale: 48 }),
  ]);
  const walls = new THREE.Mesh(wallGeo, wallMat);
  walls.receiveShadow = true;
  walls.castShadow = true;
  scene.add(walls);
  // glowing / painted cap strip
  const capMat = th.night
    ? new THREE.MeshBasicMaterial({ color: new THREE.Color(th.stripe).multiplyScalar(2.6), side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color: th.stripe, roughness: 0.6, side: THREE.DoubleSide });
  const capGeo = mergeGeometries([
    ribbon(t, wall - 0.02, wall + 0.3, { y0: 1.1 }),
    ribbon(t, -(wall + 0.3), -(wall - 0.02), { y0: 1.1 }),
  ]);
  scene.add(new THREE.Mesh(capGeo, capMat));

  // ---------------- debris fencing on the main straight and through the corners
  const fenceMask = (i: number) => { const d = i * t.ds; return d < 230 || d > t.length - 270 || corner[i] > 0.5; };
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });
  const fence = new THREE.Mesh(mergeGeometries([1, -1].map((sd) => ribbon(t, sd * (wall + 0.35), sd * (wall + 0.35), { y0: 1.05, y1: 3.65, swap: true, vScale: 2.6, mask: fenceMask }))), fenceMat);
  fence.renderOrder = 2;
  scene.add(fence);
  {
    const every = Math.max(1, Math.round(5.2 / t.ds));
    const spots: [number, number][] = [];
    for (let i = 0; i < t.n; i += every) if (fenceMask(i)) spots.push([i, 1], [i, -1]);
    const postGeo = mergeGeometries([boxAt(0.09, 2.75, 0.09, 0, 2.35, 0), boxAt(0.07, 0.7, 0.07, 0.2, 3.95, 0, 0, 0, 0.62)]);
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x8a9098, metalness: 0.7, roughness: 0.45 }), spots.length);
    const o = new THREE.Object3D();
    spots.forEach(([i, sd], k) => {
      o.position.set(t.px[i] + t.nx[i] * sd * (wall + 0.4), t.py[i], t.pz[i] + t.nz[i] * sd * (wall + 0.4));
      // cranked tops lean over the track
      o.rotation.y = Math.atan2(t.tx[i], t.tz[i]) + (sd > 0 ? 0 : Math.PI);
      o.updateMatrix();
      posts.setMatrixAt(k, o.matrix);
    });
    posts.castShadow = true;
    scene.add(posts);
  }

  // ---------------- start line, grid slots
  const decalMat = (map?: THREE.Texture) =>
    new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const st = frame(0, 0);
  const checker = canvasTex(224, 32, (g) => {
    for (let x = 0; x < 14; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 === 0 ? "#101010" : "#f4f4f4";
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  }, false);
  const lineGeo = new THREE.PlaneGeometry(hw * 2, 2);
  lineGeo.rotateX(-Math.PI / 2);
  const line = new THREE.Mesh(lineGeo, decalMat(checker));
  line.position.set(st.x, st.y + 0.012, st.z);
  line.rotation.y = st.h;
  scene.add(line);
  const slotGeos: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 20; k++) {
    const f = frame(t.length - 12 - k * 7.5 + 3.4, k % 2 === 0 ? -3 : 3);
    for (const [w, d, ox, oz] of [[2.4, 0.22, 0, 0], [0.22, 1.4, -1.1, -0.7], [0.22, 1.4, 1.1, -0.7]] as const) {
      const g = new THREE.PlaneGeometry(w, d);
      g.rotateX(-Math.PI / 2);
      g.translate(ox, 0, oz);
      g.rotateY(f.h);
      g.translate(f.x, f.y + 0.012, f.z);
      slotGeos.push(g);
    }
  }
  scene.add(new THREE.Mesh(mergeGeometries(slotGeos), decalMat()));

  // ---------------- start gantry with lights
  const steel = new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.7, roughness: 0.4 });
  const gantry = new THREE.Group();
  const gf = frame(9, 0);
  const span = wall * 2 + 3;
  gantry.add(new THREE.Mesh(mergeGeometries([
    boxAt(0.6, 8, 0.6, -span / 2, 4, 0), boxAt(0.6, 8, 0.6, span / 2, 4, 0),
    boxAt(span + 0.6, 0.7, 0.7, 0, 8, 0), boxAt(8.4, 1.6, 0.4, 0, 6.9, -0.3),
  ]), steel));
  const lampOff = new THREE.MeshBasicMaterial({ color: 0x1a0606 });
  const lampOn = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.12, 0.08) });
  const lamps: THREE.Mesh[] = [];
  const lampGeo = new THREE.SphereGeometry(0.42, 14, 10);
  for (let i = 0; i < 5; i++) {
    const l = new THREE.Mesh(lampGeo, lampOff);
    l.position.set(-3.2 + i * 1.6, 6.9, -0.62);
    gantry.add(l);
    lamps.push(l);
  }
  gantry.position.set(gf.x, gf.y, gf.z);
  gantry.rotation.y = gf.h;
  gantry.traverse((o) => { o.castShadow = true; });
  scene.add(gantry);

  // ---------------- sponsor arches
  const bannerTex = canvasTex(512, 64, (g) => {
    g.fillStyle = css(th.stripe);
    g.fillRect(0, 0, 512, 64);
    g.fillStyle = th.night ? "#04121a" : "#ffffff";
    g.font = "bold 40px Arial, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("APEX  FORMULA  CHAMPIONSHIP", 256, 34, 490);
  }, false);
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.6, emissive: th.night ? 0xffffff : 0x000000, emissiveMap: th.night ? bannerTex : null, emissiveIntensity: 0.9 });
  for (const frac of [0.27, 0.52, 0.76]) {
    const f = frame(t.length * frac, 0);
    const a = new THREE.Group();
    a.add(new THREE.Mesh(mergeGeometries([boxAt(0.7, 9, 0.7, -span / 2, 4.5, 0), boxAt(0.7, 9, 0.7, span / 2, 4.5, 0), boxAt(span + 0.7, 0.5, 0.9, 0, 9.2, 0)]), steel));
    const b = new THREE.Mesh(new THREE.BoxGeometry(span - 1, 2, 0.3), bannerMat);
    b.position.y = 7.9;
    a.add(b);
    a.position.set(f.x, f.y, f.z);
    a.rotation.y = f.h + Math.PI;
    a.traverse((o) => { o.castShadow = true; });
    scene.add(a);
  }

  // ---------------- pit building + grandstands
  const pitTex = canvasTex(512, 128, (g) => {
    g.fillStyle = "#d9dde2";
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = "#1c2a3c";
    g.fillRect(0, 8, 512, 44);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = "rgba(160,200,235,0.55)";
      g.fillRect(i * 32 + 3, 12, 26, 36);
    }
    for (let i = 0; i < 8; i++) {
      g.fillStyle = "#15171b";
      g.fillRect(i * 64 + 6, 70, 52, 58);
      g.fillStyle = ["#d40000", "#00a8e8", "#ffb300", "#7bd32a", "#b14cff", "#ff6a00", "#e8e8e8", "#12b5a6"][i];
      g.fillRect(i * 64 + 6, 62, 52, 7);
    }
  }, false);
  const pit = frame(t.length - 95, -(wall + 17));
  const pitGroup = new THREE.Group();
  const pitMat = new THREE.MeshStandardMaterial({ map: pitTex, roughness: 0.7 });
  const pitBody = new THREE.Mesh(new THREE.BoxGeometry(14, 9, 190), [pitMat, pitMat, steel, steel, steel, steel]);
  pitBody.position.y = 4.5;
  const pitRoof = new THREE.Mesh(boxAt(18, 0.5, 194, 0, 9.4, 0), steel);
  pitGroup.add(pitBody, pitRoof);
  pitGroup.position.set(pit.x, pit.y - 0.3, pit.z);
  pitGroup.rotation.y = pit.h;
  pitGroup.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  scene.add(pitGroup);

  const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTexture(), roughness: 0.95, alphaTest: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  const concrete = new THREE.MeshStandardMaterial({ color: th.night ? 0x4a4f59 : 0x9a9c9e, roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ color: th.stripe, roughness: 0.5, metalness: 0.2 });
  const standAt = (s: number, side: number, len: number) => {
    const f = frame(s, side * (wall + 16));
    const g = new THREE.Group();
    const TIERS = 13;
    const steps: THREE.BufferGeometry[] = [], people: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [];
    for (let k = 0; k < TIERS; k++) {
      const z = 6.6 - k * 1.02, y = 2.3 + k * 0.62;
      steps.push(boxAt(len, y, 1.02, 0, y / 2, z));
      const q = new THREE.PlaneGeometry(len - 1.6, 1.22);
      const uv = q.getAttribute("uv") as THREE.BufferAttribute;
      const u0 = rnd(), row = Math.floor(rnd() * 4);
      for (let i = 0; i < 4; i++) uv.setXY(i, u0 + (uv.getX(i) * (len - 1.6)) / 41, (row + uv.getY(i) * 0.98) / 4);
      q.rotateX(-0.1);
      q.translate(0, y + 0.55, z - 0.1);
      people.push(q);
    }
    // stair aisles, front rail, roof frame
    for (let a = 1; a < len / 17; a++) for (let k = 0; k < TIERS; k++) steps.push(boxAt(1.3, 0.95, 0.5, -len / 2 + a * 17, 2.5 + k * 0.62, 6.75 - k * 1.02));
    metal.push(boxAt(len, 0.06, 0.06, 0, 3.4, 7.2), boxAt(len, 0.05, 0.05, 0, 2.95, 7.2), boxAt(len, 13.5, 0.3, 0, 6.75, -7.1));
    for (let x = -len / 2 + 1; x <= len / 2; x += (len - 2) / 6) {
      metal.push(boxAt(0.35, 14.6, 0.35, x, 7.3, -6.7), boxAt(0.22, 0.5, 14.5, x, 14.2, 0.2, -0.07), boxAt(0.14, 7.2, 0.14, x, 11.6, -3.6, 0.95), boxAt(0.07, 1.1, 0.07, x, 2.9, 7.2));
    }
    const crowd = new THREE.Mesh(mergeGeometries(people), crowdMat);
    g.add(crowd, new THREE.Mesh(mergeGeometries(steps), concrete), new THREE.Mesh(mergeGeometries(metal), steel));
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(len, 1.5, 0.1), bannerMat);
    fascia.position.set(0, 1.35, 7.18);
    g.add(fascia);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 2, 0.25, 15.5), roofMat);
    roof.position.set(0, 14.6, 0.2);
    roof.rotation.x = -0.07;
    g.add(roof);
    g.position.set(f.x, Math.max(f.y, terrain.height(f.x, f.z)) - 0.4, f.z);
    // local +Z must face the track
    g.rotation.y = f.h + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
    g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    scene.add(g);
  };
  standAt(t.length - 150, 1, 70);
  standAt(t.length - 70, 1, 70);
  standAt(35, 1, 70);
  standAt(t.length * 0.33, -1, 50);
  standAt(t.length * 0.6, 1, 50);

  // ---------------- trees
  const dummy = new THREE.Object3D();
  if (th.trees !== "none" && th.treeCount > 0) {
    const { trunk: trunkGeo, leaf: leafGeo, trunkColor } = treeGeometry(th.trees);
    const leafY = 0;
    const trunkMat = new THREE.MeshStandardMaterial({ color: trunkColor, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: th.trees === "palm" ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 0.5 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, th.treeCount);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, th.treeCount);
    const tone = new THREE.Color();
    let placed = 0;
    for (let guard = 0; placed < th.treeCount && guard < th.treeCount * 25; guard++) {
      const x = t.minX - 260 + rnd() * (t.maxX - t.minX + 520);
      const z = t.minZ - 260 + rnd() * (t.maxZ - t.minZ + 520);
      const y = terrain.height(x, z);
      const d = terrain.d;
      if (d < wall + 9 || d > 330 || y < 1 || y > th.snowLine + 6) continue;
      if (rnd() > 1.15 - d / 330) continue; // denser near the circuit
      const sc2 = 0.75 + rnd() * 0.8;
      dummy.position.set(x, y - 0.2, z);
      dummy.scale.setScalar(sc2);
      dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);
      dummy.position.y = y - 0.2 + leafY * sc2;
      dummy.updateMatrix();
      leaves.setMatrixAt(placed, dummy.matrix);
      leaves.setColorAt(placed, tone.setRGB(0.8 + rnd() * 0.45, 0.85 + rnd() * 0.3, 0.75 + rnd() * 0.3));
      placed++;
    }
    trunks.count = placed;
    leaves.count = placed;
    trunks.castShadow = leaves.castShadow = true;
    scene.add(trunks, leaves);
  }

  // ---------------- night: light masts + skyline
  if (th.night) {
    const mastN = Math.floor(t.length / 55);
    const mastGeo = mergeGeometries([boxAt(0.3, 13, 0.3, 0, 6.5, 0), boxAt(0.3, 0.3, 3, 0, 13, 1.3)]);
    const headGeo = boxAt(1.6, 0.25, 0.9, 0, 12.8, 2.6);
    const masts = new THREE.InstancedMesh(mastGeo, steel, mastN);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.7, 3.0) }), mastN);
    for (let i = 0; i < mastN; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const f = frame(i * 55 + 20, side * (wall + 2.2));
      dummy.position.set(f.x, f.y, f.z);
      dummy.scale.setScalar(1);
      dummy.rotation.set(0, f.h + (side > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
      dummy.updateMatrix();
      masts.setMatrixAt(i, dummy.matrix);
      heads.setMatrixAt(i, dummy.matrix);
    }
    scene.add(masts, heads);
  }
  if (th.city) {
    const winTex = canvasTex(64, 128, (g) => {
      g.fillStyle = "#05070b";
      g.fillRect(0, 0, 64, 128);
      for (let y = 0; y < 21; y++) for (let x = 0; x < 8; x++) {
        if (Math.random() < 0.45) continue;
        g.fillStyle = ["#ffd98a", "#fff3d0", "#9fd4ff", "#ffb46b"][Math.floor(Math.random() * 4)];
        g.globalAlpha = 0.35 + Math.random() * 0.65;
        g.fillRect(x * 8 + 2, y * 6 + 2, 4, 3);
      }
      g.globalAlpha = 1;
    }, false);
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    bGeo.translate(0, 0.5, 0);
    const bMat = new THREE.MeshStandardMaterial({ color: 0x0c0f16, roughness: 0.6, metalness: 0.3, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 1.5 });
    const N = 150;
    const city = new THREE.InstancedMesh(bGeo, bMat, N);
    let placed = 0;
    for (let guard = 0; placed < N && guard < N * 30; guard++) {
      const x = t.minX - 420 + rnd() * (t.maxX - t.minX + 840);
      const z = t.minZ - 420 + rnd() * (t.maxZ - t.minZ + 840);
      const y = terrain.height(x, z);
      if (terrain.d < 55 || y < 0.5) continue;
      const tall = 18 + rnd() * rnd() * 150;
      dummy.position.set(x, y - 1, z);
      dummy.rotation.set(0, Math.floor(rnd() * 4) * (Math.PI / 2), 0);
      dummy.scale.set(18 + rnd() * 22, tall, 18 + rnd() * 22);
      dummy.updateMatrix();
      city.setMatrixAt(placed++, dummy.matrix);
    }
    city.count = placed;
    scene.add(city);
  }

  // ---------------- boats
  if (th.boats && th.sea) {
    const hull = mergeGeometries([boxAt(4.4, 1.6, 15, 0, 0.6, 0), boxAt(3.2, 1.4, 6, 0, 2.1, -1.5), boxAt(2.2, 1, 3, 0, 3.3, -2)]);
    const boatMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35, metalness: 0.1, emissive: th.night ? 0xffe6b0 : 0x000000, emissiveIntensity: 0.25 });
    const boats = new THREE.InstancedMesh(hull, boatMat, 16);
    const [dx, dz] = th.sea.dir;
    for (let i = 0; i < 16; i++) {
      const along = (dx !== 0 ? t.minZ : t.minX) - 100 + rnd() * ((dx !== 0 ? t.maxZ - t.minZ : t.maxX - t.minX) + 200);
      const out = th.sea.offset + 45 + rnd() * 260;
      dummy.position.set(dx !== 0 ? dx * out : along, 0, dz !== 0 ? dz * out : along);
      dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.scale.setScalar(0.8 + rnd() * 1.4);
      dummy.updateMatrix();
      boats.setMatrixAt(i, dummy.matrix);
    }
    boats.castShadow = true;
    scene.add(boats);
  }

  // ---------------- distant peaks
  if (th.peaks) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, envMapIntensity: 0.5 });
    const cx = (t.minX + t.maxX) / 2, cz = (t.minZ + t.maxZ) / 2;
    const rockC = new THREE.Color(0x59616b), snowC = new THREE.Color(0xeef2f6), mix = new THREE.Color();
    const ranges: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283 + rnd() * 0.3;
      const r = 1250 + rnd() * 500;
      const h = 300 + rnd() * 260;
      const R = h * (1.05 + rnd() * 0.5);
      const g = new THREE.PlaneGeometry(R * 2, R * 2, 34, 34);
      g.rotateX(-Math.PI / 2);
      const p = g.getAttribute("position");
      const col = new Float32Array(p.count * 3);
      const ox = rnd() * 900, oz = rnd() * 900;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), z = p.getZ(k), d = Math.min(1, Math.hypot(x, z) / R);
        // ridged noise carves spurs and gullies into the massif
        const n1 = 1 - Math.abs(vnoise(x / 95 + ox, z / 95 + oz) * 2 - 1), n2 = 1 - Math.abs(vnoise(x / 38 + ox, z / 38 - oz) * 2 - 1);
        const y = h * Math.pow(1 - d, 1.25) * (0.52 + n1 * 0.42 + n2 * 0.14) - 12;
        p.setY(k, y);
        mix.copy(rockC).multiplyScalar(0.75 + n2 * 0.45).lerp(snowC, smooth(0.26, 0.44, y / h + (n1 - 0.6) * 0.25));
        col[k * 3] = mix.r; col[k * 3 + 1] = mix.g; col[k * 3 + 2] = mix.b;
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.translate(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r);
      ranges.push(g);
    }
    const range = mergeGeometries(ranges);
    range.computeVertexNormals();
    scene.add(new THREE.Mesh(range, mat));
  }

  // ---------------- grass blades along the verges
  let tufts: THREE.InstancedMesh | null = null;
  if (!th.night && th.trees !== "cactus") {
    const N = 7000;
    tufts = new THREE.InstancedMesh(grassTuft(), new THREE.MeshStandardMaterial({ color: new THREE.Color(th.ground).multiplyScalar(1.35), roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.4 }), N);
    let k = 0;
    for (let guard = 0; k < N && guard < N * 6; guard++) {
      const i = Math.floor(rnd() * t.n), sd = rnd() < 0.5 ? 1 : -1;
      const outside = rnd() < 0.35;
      if (isBridge[i] || (!outside && corner[i] > 0.05)) continue;
      const lat = sd * (outside ? wall + 0.5 + rnd() * 3.6 : hw + 0.35 + Math.pow(rnd(), 1.4) * (wall - hw - 0.6));
      dummy.position.set(t.px[i] + t.nx[i] * lat + (rnd() - 0.5) * t.ds * t.tx[i], t.py[i] - 0.03, t.pz[i] + t.nz[i] * lat + (rnd() - 0.5) * t.ds * t.tz[i]);
      dummy.rotation.set(0, rnd() * 6.28, 0);
      dummy.scale.set(1, 0.6 + rnd() * 0.8, 1);
      dummy.updateMatrix();
      tufts.setMatrixAt(k++, dummy.matrix);
    }
    tufts.count = k;
    tufts.receiveShadow = true;
    scene.add(tufts);
  }

  // ---------------- capture the finished circuit for bodywork reflections
  try {
    const st0 = frame(t.length - 40, 0);
    const pm = new THREE.PMREMGenerator(renderer);
    const old = scene.environment;
    const probe = pm.fromScene(scene, 0, 0.5, 9000, { size: 256, position: new THREE.Vector3(st0.x, st0.y + 1.6, st0.z) }).texture;
    scene.environment = probe;
    old?.dispose();
    pm.dispose();
  } catch { /* sky-only reflections remain */ }

  // ---------------- dynamic state
  // floodlit asphalt needs extra level with the darker, higher-contrast surface texture
  const sunBase = th.sunIntensity * (th.night ? 1.75 : 1);
  const hemiBase = th.hemiIntensity * (th.night ? 1.6 : 1);
  const roadBase = new THREE.Color(0xffffff);
  const roadWet = new THREE.Color(0x6a6f78);
  return {
    sun,
    sunDir,
    setStartLights(lit: number) {
      lamps.forEach((l, i) => { l.material = i < lit ? lampOn : lampOff; });
    },
    setDetail(q) {
      if (tufts) tufts.visible = q > 0;
      // Low: cheaper sky and flat-shaded surfaces for integrated GPUs
      skyMat.defines.OCTAVES = q === 2 ? 5 : q === 1 ? 4 : 2;
      skyMat.needsUpdate = true;
      roadMat.normalMap = q > 0 ? asphalt.normal : null;
      roadMat.needsUpdate = true;
    },
    update(camPos, dt, rain, wet) {
      sky.position.copy(camPos);
      skyMat.uniforms.uTime.value += dt;
      skyMat.uniforms.uDim.value = rain * 0.85;
      const fog = scene.fog as THREE.Fog;
      fog.color.copy(baseFog).lerp(rainFog, rain * 0.8);
      fog.far = th.fogFar * (1 - 0.5 * rain);
      fog.near = th.fogNear * (1 - 0.6 * rain);
      sun.intensity = sunBase * (1 - (th.night ? 0.15 : 0.6) * rain);
      hemi.intensity = hemiBase * (1 - 0.2 * rain);
      roadMat.normalScale.setScalar(0.55 - 0.4 * wet);
      roadMat.roughness = 0.86 - 0.42 * wet;
      roadMat.metalness = 0.02 + 0.08 * wet;
      roadMat.color.copy(roadBase).lerp(roadWet, wet);
    },
  };
}
