import * as THREE from "three";
import { css } from "./textures";
import { mulberry32 } from "./tracks";

/**
 * Livery atlas shared by every painted panel of one car (u, v fractions of the image):
 *   fuselage   x 0..1     y 0..0.5     (unwrapped: left flank / top / right flank)
 *   airbox     x 0..0.5   y 0.5..0.75
 *   fin L / R  x 0..0.5   y 0.75..1
 *   sidepods   x 0.5..1   y 0.5..1
 * Along u the nose is at the left. Across v each strip runs -X flank -> top -> +X flank.
 */
export interface Region { x: number; y: number; w: number; h: number; z0: number; z1: number; per: number }
export const REGIONS = {
  body: { x: 0, y: 0, w: 1, h: 0.5, z0: 3.4, z1: -2.45, per: 1.7 },
  cover: { x: 0, y: 0.5, w: 0.5, h: 0.25, z0: -0.2, z1: -2.45, per: 1.1 },
  podR: { x: 0.5, y: 0.5, w: 0.5, h: 0.25, z0: 0.45, z1: -1.95, per: 1.25 },
  podL: { x: 0.5, y: 0.75, w: 0.5, h: 0.25, z0: 0.45, z1: -1.95, per: 1.25 },
  finR: { x: 0, y: 0.75, w: 0.25, h: 0.25, z0: -0.85, z1: -2.4, per: 0.5 },
  finL: { x: 0.25, y: 0.75, w: 0.25, h: 0.25, z0: -0.85, z1: -2.4, per: 0.5 },
} satisfies Record<string, Region>;

const lum = (n: number) => 0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255);
const mixHex = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

export function liveryTexture(primary: number, secondary: number, number: number, team: string, width: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = width / 2;
  const g = c.getContext("2d")!;
  const S = width, H = width / 2; // atlas size in pixels
  let seed = 7;
  for (const ch of team) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = mulberry32(seed);
  const style = seed % 3;
  const P = css(primary), Q = css(secondary);
  const dark = css(mixHex(primary, 0x000000, 0.45));
  const onP = lum(primary) > 130 ? "#101114" : "#ffffff";
  const carbon = "#0d0e11";
  const yellow = "#ffcc00";

  const SP: Record<string, { pod: string; side: string; box: string }> = {
    "RED BULL": { pod: "ORACLE", side: "BYBIT", box: "HONDA" },
    FERRARI: { pod: "HP", side: "SHELL", box: "HP" },
    MCLAREN: { pod: "OKX", side: "GOOGLE", box: "OKX" },
    MERCEDES: { pod: "PETRONAS", side: "AMG", box: "PETRONAS" },
    "ASTON MARTIN": { pod: "ARAMCO", side: "ARAMCO", box: "COGNIZANT" },
    ALPINE: { pod: "BWT", side: "BWT", box: "BWT" },
    WILLIAMS: { pod: "ATLASSIAN", side: "DURACELL", box: "ATLASSIAN" },
    VCARB: { pod: "VISA", side: "CASH APP", box: "VISA" },
    SAUBER: { pod: "STAKE", side: "STAKE", box: "STAKE" },
    HAAS: { pod: "MONEYGRAM", side: "TOYOTA", box: "MONEYGRAM" },
  };
  const sp = SP[team.toUpperCase()] ?? { pod: "APEX", side: "NITRON", box: "ORBITAL" };
  const main = sp.pod;

  const clip = (r: Region, f: () => void) => {
    g.save();
    g.beginPath();
    g.rect(r.x * S, r.y * H, r.w * S, r.h * H);
    g.clip();
    f();
    g.restore();
  };
  const px = (r: Region, z: number) => (r.x + ((r.z0 - z) / (r.z0 - r.z1)) * r.w) * S;
  const py = (r: Region, t: number) => (r.y + t * r.h) * H;
  /** text in metres; rot in quarter turns clockwise */
  const text = (r: Region, z: number, t: number, size: number, str: string, color: string, rot: number, max = 9, per = r.per) => {
    g.save();
    g.translate(px(r, z), py(r, t));
    g.scale((r.w * S) / (r.z0 - r.z1) / 100, (r.h * H) / per / 100);
    g.rotate((rot * Math.PI) / 2);
    g.font = `italic 900 ${size * 100}px Arial, Helvetica, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.fillText(str, 0, 0, max * 100);
    g.restore();
  };
  const poly = (r: Region, pts: [number, number][], color: string) => {
    g.fillStyle = color;
    g.beginPath();
    pts.forEach(([z, t], i) => (i ? g.lineTo(px(r, z), py(r, t)) : g.moveTo(px(r, z), py(r, t))));
    g.closePath();
    g.fill();
  };
  /** mirrored on both flanks */
  const both = (r: Region, pts: [number, number][], color: string) => {
    poly(r, pts, color);
    poly(r, pts.map(([z, t]) => [z, 1 - t] as [number, number]), color);
  };

  g.fillStyle = P;
  g.fillRect(0, 0, S, S / 2);

  // ---- fuselage
  const B = REGIONS.body;
  clip(B, () => {
    // exposed carbon along the lower tub
    both(B, [[3.4, 0], [3.4, 0.1], [2, 0.12], [0.8, 0.2], [-2.5, 0.2], [-2.5, 0]], carbon);
    both(B, [[3.4, 0.1], [2, 0.12], [0.8, 0.2], [-2.5, 0.2], [-2.5, 0.215], [0.8, 0.215], [2, 0.135], [3.4, 0.115]], Q);
    if (style === 0) {
      both(B, [[3.4, 0.36], [2.3, 0.37], [1.1, 0.31], [1.1, 0.27], [2.3, 0.33], [3.4, 0.33]], Q);
      poly(B, [[3.4, 0], [3.4, 1], [3.1, 1], [3.02, 0.5], [3.1, 0]], Q);
    } else if (style === 1) {
      poly(B, [[3.4, 0.4], [1.0, 0.44], [1.0, 0.56], [3.4, 0.6]], Q);
      both(B, [[1.9, 0.215], [1.5, 0.4], [1.3, 0.4], [1.7, 0.215]], Q);
    } else {
      poly(B, [[3.4, 0], [3.4, 1], [2.55, 1], [2.25, 0.5], [2.55, 0]], Q);
      both(B, [[2.2, 0.2], [1.9, 0.5], [1.84, 0.5], [2.14, 0.2]], Q);
    }
    // cockpit opening
    poly(B, [[0.86, 0.392], [0.86, 0.608], [-0.2, 0.608], [-0.2, 0.392]], "#08090b");
    const nose = style === 2 || style === 1 ? (lum(secondary) > 130 ? "#101114" : "#ffffff") : onP;
    text(B, style === 0 ? 2.7 : 2.78, 0.5, 0.25, String(number), nose, 1, 0.26, 1.15);
    text(B, 1.35, 0.5, 0.1, sp.side, style === 1 ? (lum(secondary) > 130 ? "#101114" : "#fff") : onP, 1, 0.34, 1.5);
    for (const [t, rot] of [[0.72, 0], [0.28, 2]] as const) {
      text(B, 1.62, t, 0.13, sp.side, onP, rot, 0.6);
      text(B, 0.85, t - (rot ? -0.01 : 0.01), 0.1, "PIRELLI", onP, rot, 0.42);
    }
  });

  // ---- sidepods: the outer flank of podR is t ~0.72, of podL t ~0.28
  for (const [r, t, rot] of [[REGIONS.podR, 0.7, 0], [REGIONS.podL, 0.3, 2]] as const) {
    const f = (v: number) => (rot ? 1 - v : v);
    clip(r, () => {
      poly(r, [[0.45, f(0.86)], [-1.95, f(0.8)], [-1.95, f(1)], [0.45, f(1)]], carbon);
      if (style === 0) poly(r, [[-0.2, f(0.38)], [-1.95, f(0.3)], [-1.95, f(0.8)], [-1.0, f(0.83)]], Q);
      else if (style === 1) { poly(r, [[0.45, f(0.3)], [-1.95, f(0.45)], [-1.95, f(0.56)], [0.45, f(0.5)]], Q); }
      else poly(r, [[0.45, f(0.25)], [0.05, f(0.25)], [-0.25, f(0.86)], [0.45, f(0.86)]], Q);
      poly(r, [[0.45, f(0.86)], [-1.95, f(0.8)], [-1.95, f(0.815)], [0.45, f(0.875)]], yellow);
      const col = style === 1 ? (lum(primary) > 130 ? "#101114" : "#fff") : onP;
      text(r, -0.82, f(0.67), 0.19, main, col, rot, 0.9);
      text(r, -0.62, f(0.42), 0.1, sp.side, style === 0 ? (lum(secondary) > 130 ? "#101114" : "#fff") : onP, rot, 0.6);
      void t;
    });
  }

  // ---- airbox / engine cover
  const C = REGIONS.cover;
  clip(C, () => {
    g.fillStyle = P;
    g.fillRect(px(C, C.z0), py(C, 0), C.w * S, C.h * H);
    both(C, [[-0.2, 0.3], [-0.55, 0.3], [-0.95, 0.5], [-0.2, 0.5]], Q);
    both(C, [[-1.7, 0], [-2.45, 0], [-2.45, 0.5], [-2.1, 0.5]], dark);
    for (const [t, rot] of [[0.71, 0], [0.29, 2]] as const) text(C, -1.25, t, 0.13, sp.box, onP, rot, 0.62);
  });

  // ---- shark fin: number and stripe
  for (const [r, rot] of [[REGIONS.finR, 0], [REGIONS.finL, 2]] as const) {
    clip(r, () => {
      const f = (v: number) => (rot ? 1 - v : v);
      poly(r, [[-0.85, f(0)], [-2.4, f(0)], [-2.4, f(0.22)], [-0.85, f(0.12)]], Q);
      text(r, -1.95, f(0.5), 0.24, String(number), onP, rot, 0.4);
      text(r, -1.52, f(0.56), 0.075, "APEX GP", onP, rot, 0.36);
    });
  }

  // fine panel gaps + quick-release fasteners
  g.strokeStyle = "rgba(0,0,0,0.5)";
  g.lineWidth = Math.max(1, S / 1400);
  for (const z of [2.62, 1.05, -0.5]) { g.beginPath(); g.moveTo(px(B, z), py(B, 0.18)); g.lineTo(px(B, z), py(B, 0.82)); g.stroke(); }
  for (const z of [-0.75, -1.65]) { g.beginPath(); g.moveTo(px(C, z), py(C, 0)); g.lineTo(px(C, z), py(C, 1)); g.stroke(); }
  g.fillStyle = "rgba(0,0,0,0.55)";
  for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(px(B, 2.62 - (i % 2) * 1.57 + 0.04), py(B, 0.2 + (i / 26) * 0.6), S / 900, 0, 7); g.fill(); }
  // light road grime towards the rear
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(25,22,18,${rnd() * 0.05})`; g.fillRect(rnd() * S, rnd() * H, rnd() * S * 0.02, 1 + rnd() * 2); }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}
