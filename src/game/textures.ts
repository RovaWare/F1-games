import * as THREE from "three";
import { mulberry32 } from "./tracks";

/** Procedural texture library: everything is painted at runtime, no downloads. */

export const css = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
type G = CanvasRenderingContext2D;

export function canvasTex(w: number, h: number, draw: (g: G) => void, repeat = true, srgb = true): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 16;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** tileable value-noise field, 0..1 */
export function noiseField(size: number, cells: number[], weights: number[], seed: number): Float32Array {
  const out = new Float32Array(size * size);
  cells.forEach((c, k) => {
    const rnd = mulberry32(seed + k * 977);
    const g = new Float32Array(c * c);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * c, iy = Math.floor(fy), ty = fy - iy, uy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * c, ix = Math.floor(fx), tx = fx - ix, ux = tx * tx * (3 - 2 * tx);
        const x1 = (ix + 1) % c, y1 = (iy + 1) % c;
        const a = g[iy * c + ix], b = g[iy * c + x1], d = g[y1 * c + ix], e = g[y1 * c + x1];
        out[y * size + x] += weights[k] * (a + (b - a) * ux + (d - a) * uy + (a - b - d + e) * ux * uy);
      }
    }
  });
  return out;
}

export function normalFromHeight(h: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  return canvasTex(size, size, (g) => {
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x + size - 1) % size)], r = h[y * size + ((x + 1) % size)];
      const u = h[((y + size - 1) % size) * size + x], d = h[((y + 1) % size) * size + x];
      const nx = (l - r) * strength, ny = (d - u) * strength;
      const inv = 1 / Math.hypot(nx, ny, 1), o = (y * size + x) * 4;
      img.data[o] = (nx * inv * 0.5 + 0.5) * 255;
      img.data[o + 1] = (ny * inv * 0.5 + 0.5) * 255;
      img.data[o + 2] = (inv * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, true, false);
}

function fillNoise(g: G, h: Float32Array, size: number, f: (v: number) => [number, number, number]) {
  const img = g.createImageData(size, size);
  for (let i = 0; i < h.length; i++) {
    const c = f(h[i]);
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

// ------------------------------------------------------------------ track surfaces
/** asphalt aggregate detail: colour + normal, square tile */
export function asphaltTextures(size = 512) {
  const h = noiseField(size, [8, 64, 128, 256], [0.15, 0.2, 0.3, 0.35], 11);
  return { height: h, normal: normalFromHeight(h, size, 2.6) };
}

/** full-width road: aggregate, rubbered line, seams, patches and edge lines. u = width, v = 28 m */
export function roadTexture(h: Float32Array, hs: number): THREE.CanvasTexture {
  const W = 1024, H = 2048;
  return canvasTex(W, H, (g) => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = hs;
    fillNoise(tile.getContext("2d")!, h, hs, (v) => { const k = 34 + v * 62; return [k, k, k + 3]; });
    for (let y = 0; y < H; y += hs) for (let x = 0; x < W; x += hs) g.drawImage(tile, x, y);
    const rnd = mulberry32(5);
    // paving lanes with slightly different tone
    for (const [x, w, a] of [[0, 340, 0.05], [690, 334, 0.07]] as const) { g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x, 0, w, H); }
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(340, 0, 3, H);
    g.fillRect(688, 0, 3, H);
    // rubber laid down in the wheel tracks
    for (const cx of [360, 480, 590, 690]) {
      const grd = g.createLinearGradient(cx - 80, 0, cx + 80, 0);
      grd.addColorStop(0, "rgba(8,8,10,0)");
      grd.addColorStop(0.5, "rgba(8,8,10,0.34)");
      grd.addColorStop(1, "rgba(8,8,10,0)");
      g.fillStyle = grd;
      g.fillRect(cx - 80, 0, 160, H);
    }
    // sealed cracks
    g.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      let x = rnd() * W, y = 120 + rnd() * (H - 500);
      g.strokeStyle = "rgba(10,10,12,0.55)";
      g.lineWidth = 2 + rnd() * 2.5;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 9; k++) { x += (rnd() - 0.5) * 44; y += 18 + rnd() * 24; g.lineTo(x, y); }
      g.stroke();
    }
    // edge lines, slightly worn
    for (const x of [22, W - 46]) {
      g.fillStyle = "#e4e4e0";
      g.fillRect(x, 0, 24, H);
      for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(70,70,74,${rnd() * 0.5})`; g.fillRect(x + rnd() * 24, rnd() * H, 2, 3); }
    }
  });
}

/** neutral grass detail, multiplied with vertex colours */
export function grassTexture(size = 1024): THREE.CanvasTexture {
  return canvasTex(size, size, (g) => {
    const h = noiseField(size, [6, 24, 90], [0.4, 0.35, 0.25], 21);
    fillNoise(g, h, size, (v) => { const k = 120 + v * 90; return [k, k, k * 0.94]; });
    const rnd = mulberry32(9);
    g.lineWidth = 1.4;
    for (let i = 0; i < 26000; i++) {
      const x = rnd() * size, y = rnd() * size, a = rnd() * 6.28, l = 5 + rnd() * 9, k = 120 + rnd() * 135;
      g.strokeStyle = `rgba(${k},${k},${k * 0.82},0.55)`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  });
}

/** loose stones; returns colour + matching normal map */
export function gravelTextures(tint: number, size = 512) {
  const col = new THREE.Color(tint);
  const rnd = mulberry32(31);
  const h = new Float32Array(size * size);
  const shade = new Float32Array(size * size).fill(0.45);
  for (let i = 0; i < 5200; i++) {
    const cx = rnd() * size, cy = rnd() * size, r = 2 + rnd() * rnd() * 7, s = 0.62 + rnd() * 0.45;
    const R = Math.ceil(r);
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y) / r;
      if (d >= 1) continue;
      const k = ((Math.floor(cy + y) + size) % size) * size + ((Math.floor(cx + x) + size) % size);
      h[k] = Math.sqrt(1 - d * d) * (r / 9);
      shade[k] = s * (1 - d * 0.28);
    }
  }
  const map = canvasTex(size, size, (g) => {
    const c = `#${col.getHexString()}`;
    const v = parseInt(c.slice(1), 16);
    const R = (v >> 16) & 255, Gc = (v >> 8) & 255, B = v & 255;
    fillNoise(g, shade, size, (s) => [Math.min(255, R * s * 1.12), Math.min(255, Gc * s * 1.12), Math.min(255, B * s * 1.12)]);
  });
  return { map, normal: normalFromHeight(h, size, 3) };
}

/** one red + one white block (v = 6 m), with ribs, scuffs and tyre rubber */
export function kerbTexture(a: number, b = 0xf2f2ee): THREE.CanvasTexture {
  return canvasTex(256, 1024, (g) => {
    g.fillStyle = css(a); g.fillRect(0, 0, 256, 512);
    g.fillStyle = css(b); g.fillRect(0, 512, 256, 512);
    const rnd = mulberry32(3);
    for (let y = 0; y < 1024; y += 64) {
      const gr = g.createLinearGradient(0, y, 0, y + 64);
      gr.addColorStop(0, "rgba(255,255,255,0.13)"); gr.addColorStop(0.75, "rgba(0,0,0,0.05)"); gr.addColorStop(1, "rgba(0,0,0,0.38)");
      g.fillStyle = gr; g.fillRect(0, y, 256, 64);
    }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(20,20,22,${rnd() * 0.22})`; g.fillRect(rnd() * 200, rnd() * 1024, 2 + rnd() * 10, 8 + rnd() * 90); }
  });
}

export const BRANDS = ["PIRELLI", "QATAR AIRWAYS", "DHL", "HEINEKEN", "ARAMCO", "AWS"];

export function barrierTexture(wall: number, stripe: number, night: boolean): THREE.CanvasTexture {
  const W = 4096, H = 256;
  return canvasTex(W, H, (g) => {
    g.fillStyle = css(wall); g.fillRect(0, 0, W, H);
    const rnd = mulberry32(17);
    for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.035})`; g.fillRect(rnd() * W, rnd() * H, 30 + rnd() * 160, 1 + rnd() * 3); }
    g.fillStyle = css(stripe); g.fillRect(0, 0, W, 30);
    BRANDS.forEach((b, i) => {
      const x = (i * W) / 6, w = W / 6;
      if (i % 2 === 0) { g.fillStyle = night ? "#0c1730" : i % 4 === 0 ? css(stripe) : "#14161b"; g.fillRect(x, 30, w, 164); }
      g.fillStyle = i % 2 === 0 ? "#ffffff" : night ? css(stripe) : "#15181e";
      g.font = "italic 900 118px Arial, sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(b, x + w / 2, 116, w - 60);
    });
    // grime at the base, block joints and fixing bolts
    const gr = g.createLinearGradient(0, 170, 0, H);
    gr.addColorStop(0, "rgba(20,18,16,0)"); gr.addColorStop(1, "rgba(20,18,16,0.72)");
    g.fillStyle = gr; g.fillRect(0, 170, W, 86);
    for (let x = 0; x < W; x += W / 12) {
      g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(x, 0, 5, H);
      g.fillStyle = "rgba(255,255,255,0.3)"; g.fillRect(x + 5, 0, 3, H);
      g.fillStyle = "rgba(60,64,70,0.9)";
      for (const y of [52, 176]) { g.beginPath(); g.arc(x + 26, y, 7, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(12,12,14,${0.08 + rnd() * 0.16})`; g.fillRect(rnd() * W, 110 + rnd() * 100, 60 + rnd() * 300, 3 + rnd() * 9); }
  });
}

/** chain-link debris fence, transparent */
export function fenceTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.strokeStyle = "rgba(150,156,164,0.85)";
    g.lineWidth = 3;
    for (let i = -256; i <= 512; i += 32) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke();
      g.beginPath(); g.moveTo(i + 256, 0); g.lineTo(i, 256); g.stroke();
    }
    g.strokeStyle = "rgba(110,115,122,1)"; g.lineWidth = 7;
    g.beginPath(); g.moveTo(0, 4); g.lineTo(256, 4); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  });
}

/** a row of seated spectators, transparent background */
export function crowdTexture(): THREE.CanvasTexture {
  const W = 2048, H = 512, rows = 4;
  return canvasTex(W, H, (g) => {
    const rnd = mulberry32(77);
    const shirts = ["#d8392f", "#2f79c9", "#e8bf2c", "#eceff1", "#7d4aa8", "#dd7422", "#1a9f86", "#23272f", "#f0f0f0", "#b51d1d"];
    const skin = ["#f0c8a0", "#d9a679", "#a8734a", "#7a4e31", "#f3d3b3"];
    const rh = H / rows;
    for (let r = 0; r < rows; r++) {
      for (let x = 10; x < W; x += 25) {
        if (rnd() < 0.09) continue;
        const cx = x + (rnd() - 0.5) * 7, base = (r + 1) * rh, up = rnd() < 0.1 ? 14 : 0, k = 0.9 + rnd() * 0.18;
        const shirt = shirts[Math.floor(rnd() * shirts.length)];
        g.fillStyle = shirt;
        g.beginPath(); g.roundRect(cx - 11 * k, base - 72 * k - up, 22 * k, 80 + up, 8); g.fill();
        g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(cx - 11, base - 26, 22, 26);
        const sk = skin[Math.floor(rnd() * skin.length)];
        g.fillStyle = sk;
        g.beginPath(); g.arc(cx, base - 84 * k - up, 8.6 * k, 0, 7); g.fill();
        g.fillStyle = rnd() < 0.45 ? shirt : ["#1a120c", "#4a3020", "#0d0d0d", "#8a6a3a"][Math.floor(rnd() * 4)];
        g.beginPath(); g.arc(cx, base - 87 * k - up, 9 * k, Math.PI, 0); g.fill();
        if (up) { g.fillStyle = sk; g.fillRect(cx - 14, base - 112 * k, 4, 30); g.fillRect(cx + 10, base - 112 * k, 4, 30); }
      }
    }
  });
}

// ------------------------------------------------------------------ car surfaces
/** 2x2 twill weave. Texel (0.5,0.02) region is pure white: painted trim samples it. */
export function carbonTexture(): THREE.CanvasTexture {
  const S = 256, n = 16, c = S / n;
  return canvasTex(S, S, (g) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const warp = (x + y) % 4 < 2;
      const gr = warp ? g.createLinearGradient(x * c, 0, (x + 1) * c, 0) : g.createLinearGradient(0, y * c, 0, (y + 1) * c);
      const hi = warp ? "#ffffff" : "#8c8c8c", lo = warp ? "#a8a8a8" : "#565656";
      gr.addColorStop(0, lo); gr.addColorStop(0.5, hi); gr.addColorStop(1, lo);
      g.fillStyle = gr;
      g.fillRect(x * c, y * c, c, c);
    }
  });
}

/** tyre: v runs inner sidewall -> tread -> outer sidewall, u around */
export function tyreTexture(): THREE.CanvasTexture {
  const W = 2048, H = 512;
  return canvasTex(W, H, (g) => {
    g.fillStyle = "#19191b"; g.fillRect(0, 0, W, H);
    const rnd = mulberry32(41);
    // tread graining + scrubbed shoulder
    for (let i = 0; i < 16000; i++) {
      const k = 18 + rnd() * 34;
      g.fillStyle = `rgba(${k},${k},${k + 1},0.55)`;
      g.fillRect(rnd() * W, 150 + rnd() * 212, 2 + rnd() * 12, 1 + rnd() * 2);
    }
    for (const y of [150, 352]) { g.fillStyle = "rgba(92,90,88,0.3)"; g.fillRect(0, y, W, 12); }
    // both sidewalls: compound band and lettering
    for (const outer of [false, true]) {
      const yc = outer ? 72 : 440;
      g.fillStyle = "#101012"; g.fillRect(0, yc - 60, W, 120);
      g.fillStyle = "#f2c200";
      for (let k = 0; k < 2; k++) g.fillRect(k * 1024 + 330, yc + (outer ? 26 : -32), 640, 9);
      g.textAlign = "center"; g.textBaseline = "middle";
      for (let k = 0; k < 2; k++) {
        g.save();
        g.translate(k * 1024 + 650, yc - (outer ? 4 : -4));
        if (!outer) g.rotate(Math.PI);
        g.fillStyle = "#f2c200"; g.font = "italic 900 54px Arial, sans-serif"; g.fillText("PIRELLI", 0, 0);
        g.restore();
        g.save();
        g.translate(k * 1024 + 150, yc - (outer ? 4 : -4));
        if (!outer) g.rotate(Math.PI);
        g.fillStyle = "#cfcfcf"; g.font = "700 30px Arial, sans-serif"; g.fillText("P ZERO", 0, 0, 190);
        g.restore();
      }
    }
  });
}

/** soft billowing puff used by smoke, dust and spray */
export function smokeTexture(): THREE.CanvasTexture {
  const S = 128;
  const n = noiseField(S, [4, 9, 20], [0.5, 0.3, 0.2], 61);
  return canvasTex(S, S, (g) => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const v = n[y * S + x], d = Math.hypot(x / S - 0.5, y / S - 0.5) * 2;
      const a = Math.max(0, Math.min(1, (1 - d) * 1.7 - (1 - v) * 0.85));
      const o = (y * S + x) * 4, k = 170 + v * 85;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = k;
      img.data[o + 3] = a * a * (3 - 2 * a) * 255;
    }
    g.putImageData(img, 0, 0);
  }, false, false);
}
