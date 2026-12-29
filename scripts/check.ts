/* Headless verification: track geometry report + PNG, and full race simulations. */
import fs from "node:fs";
import zlib from "node:zlib";
import { TRACKS, getTrackData } from "../src/game/tracks";
import { RaceSim, type DriverInfo } from "../src/game/sim";

const mode = process.argv[2] ?? "tracks";

function writePng(file: string, w: number, h: number, rgb: Uint8Array) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]));
}

if (mode === "tracks") {
  const PW = 640, PH = 470, COLS = 3, ROWS = 2;
  const W = PW * COLS, Hh = PH * ROWS;
  const img = new Uint8Array(W * Hh * 3).fill(18);
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= Hh) return;
    const o = (y * W + x) * 3;
    img[o] = r; img[o + 1] = g; img[o + 2] = b;
  };
  TRACKS.forEach((def, ti) => {
    const t = getTrackData(def.id);
    const ox = (ti % COLS) * PW, oy = Math.floor(ti / COLS) * PH;
    const sc = Math.min((PW - 40) / (t.maxX - t.minX + 40), (PH - 40) / (t.maxZ - t.minZ + 40));
    const mx = (x: number) => ox + 20 + (x - t.minX + 20) * sc;
    const mz = (z: number) => oy + 20 + (z - t.minZ + 20) * sc;
    let maxK = 0, maxKL = 0, minH = 1e9, maxH = -1e9, maxSlope = 0;
    for (let i = 0; i < t.n; i++) {
      maxK = Math.max(maxK, Math.abs(t.curv[i]));
      maxKL = Math.max(maxKL, Math.abs(t.lineCurv[i]));
      minH = Math.min(minH, t.py[i]); maxH = Math.max(maxH, t.py[i]);
      maxSlope = Math.max(maxSlope, Math.abs(t.slope[i]));
      const shade = 70 + Math.round(((t.py[i] - 1.5) / Math.max(def.elevation, 1)) * 110);
      for (let l = -t.halfWidth; l <= t.halfWidth; l += 0.5) put(mx(t.px[i] + t.nx[i] * l), mz(t.pz[i] + t.nz[i] * l), shade, shade, shade + 10);
      for (const sd of [-1, 1]) {
        put(mx(t.px[i] + t.nx[i] * t.wallDist * sd), mz(t.pz[i] + t.nz[i] * t.wallDist * sd), 150, 90, 40);
        if (t.curb[i]) put(mx(t.px[i] + t.nx[i] * (t.halfWidth + 0.8) * sd), mz(t.pz[i] + t.nz[i] * (t.halfWidth + 0.8) * sd), 230, 30, 30);
      }
    }
    for (let i = 0; i < t.n; i++) put(mx(t.px[i] + t.nx[i] * t.lineLat[i]), mz(t.pz[i] + t.nz[i] * t.lineLat[i]), 40, 255, 90);
    for (let k = -4; k <= 4; k++) for (let m = -4; m <= 4; m++) {
      put(mx(t.px[0]) + k, mz(t.pz[0]) + m, 255, 255, 255);
      const j = Math.round(90 / t.ds);
      if (Math.abs(k) < 3 && Math.abs(m) < 3) put(mx(t.px[j]) + k, mz(t.pz[j]) + m, 255, 220, 0);
    }
    // clearance between non-adjacent parts of the lap
    let clear = 1e9;
    const gap = Math.round(140 / t.ds);
    for (let i = 0; i < t.n; i += 2) for (let j = i + gap; j < t.n; j += 2) {
      if (t.n - j + i < gap) continue;
      const d = Math.hypot(t.px[i] - t.px[j], t.pz[i] - t.pz[j]);
      if (d < clear) clear = d;
    }
    console.log(
      `${def.id.padEnd(9)} len ${(t.length / 1000).toFixed(3)}km  minR ${(1 / maxK).toFixed(1)}m  lineMinR ${(1 / maxKL).toFixed(1)}m  clearance ${clear.toFixed(1)}m  elev ${minH.toFixed(1)}..${maxH.toFixed(1)}  maxSlope ${(maxSlope * 100).toFixed(1)}%  bbox x[${t.minX.toFixed(0)},${t.maxX.toFixed(0)}] z[${t.minZ.toFixed(0)},${t.maxZ.toFixed(0)}]`
    );
  });
  writePng("/tmp/tracks.png", W, Hh, img);
}

if (mode === "sim") {
  const spec = { power: 1, drag: 1, grip: 1, brake: 1 };
  const mk = (n: number): DriverInfo[] =>
    Array.from({ length: n }, (_, i) => ({
      name: i === 0 ? "YOU" : `AI ${i}`, code: `A${i}`, team: "T", color: 0, color2: 0, number: i, isPlayer: i === 0, spec,
    }));
  const only = process.argv[3];
  for (const def of TRACKS) {
    if (only && only !== def.id) continue;
    const track = getTrackData(def.id);
    // solo laps at different paces
    for (const pace of [1.0, 0.9]) {
      const sim = new RaceSim({ track, drivers: mk(1), laps: 2, difficulty: 2, weather: "dry", playerGrid: 0, seed: 1, playerAuto: pace });
      let walls = 0, vmax = 0, offT = 0;
      while (sim.state !== "finished" && sim.time < 400) {
        sim.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false });
        for (const e of sim.events) if (e.type === "wall") walls++;
        sim.events.length = 0;
        vmax = Math.max(vmax, sim.player.speed);
        if (sim.player.off > 0.5) offT += 1 / 60;
      }
      console.log(`${def.id.padEnd(9)} solo pace ${pace}: best ${sim.player.bestLap.toFixed(2)}s  vmax ${(vmax * 3.6).toFixed(0)}km/h  walls ${walls}  offTrack ${offT.toFixed(1)}s`);
    }
    for (const diff of [0, 1, 2] as const) {
      for (const weather of diff === 1 ? (["dry", "rain"] as const) : (["dry"] as const)) {
        const sim = new RaceSim({ track, drivers: mk(20), laps: 3, difficulty: diff, weather, playerGrid: 9, seed: 7 + diff, playerAuto: 0.9 });
        let walls = 0, contacts = 0, resets = 0, parts = 0, overtakes = 0;
        const lastPos = new Map<number, number>();
        const t0 = Date.now();
        let frames = 0;
        while (sim.racers.some((r) => !r.finished) && sim.time < 500) {
          sim.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false });
          frames++;
          for (const e of sim.events) {
            if (e.type === "wall") walls++;
            if (e.type === "contact") contacts++;
            if (e.type === "reset") resets++;
            if (e.type === "part") parts++;
          }
          sim.events.length = 0;
          if (frames % 30 === 0) for (const r of sim.racers) {
            const p = lastPos.get(r.id);
            if (p !== undefined && r.position < p) overtakes++;
            lastPos.set(r.id, r.position);
          }
        }
        const ms = (Date.now() - t0) / frames;
        const fin = sim.order.filter((r) => r.finished);
        const best = Math.min(...sim.racers.filter((r) => r.bestLap > 0).map((r) => r.bestLap));
        const worst = Math.max(...sim.racers.map((r) => r.bestLap));
        console.log(
          `${def.id.padEnd(9)} race d${diff} ${weather.padEnd(4)}: finished ${fin.length}/20 win ${fin[0]?.finishTime.toFixed(1)}s last ${fin[fin.length - 1]?.finishTime.toFixed(1)}s bestLap ${best.toFixed(2)}..${worst.toFixed(2)} playerP${sim.player.position} walls ${walls} contacts ${contacts} resets ${resets} parts ${parts} overtakes ${overtakes} cpu ${ms.toFixed(2)}ms/frame`
        );
      }
    }
  }
}

if (mode === "crash") {
  // a careless human: flat out, bang-bang steering, never (or barely) brakes
  const spec = { power: 1, drag: 1, grip: 1, brake: 1 };
  const me: DriverInfo[] = [{ name: "YOU", code: "YOU", team: "T", color: 0, color2: 0, number: 1, isPlayer: true, spec }];
  for (const def of TRACKS) {
    const track = getTrackData(def.id);
    for (const style of ["nobrake", "latebrake"]) {
      const sim = new RaceSim({ track, drivers: me, laps: 2, difficulty: 0, weather: "dry", playerGrid: 0, seed: 3 });
      const p = sim.player;
      let walls = 0, stuck = 0, maxStuck = 0, nan = false;
      const tmp = { x: 0, y: 0, z: 0 };
      while (sim.state !== "finished" && sim.time < 400) {
        track.posAt(p.s + 22, 0, tmp);
        let ang = Math.atan2(tmp.x - p.x, tmp.z - p.z) - p.heading;
        while (ang > Math.PI) ang -= 2 * Math.PI;
        while (ang < -Math.PI) ang += 2 * Math.PI;
        const k = Math.abs(track.curvAt(p.s + 45));
        const brake = style === "latebrake" && k > 0.012 && p.speed > 38 ? 1 : 0;
        sim.update(1 / 60, { throttle: brake ? 0 : 1, brake, steer: ang > 0.04 ? 1 : ang < -0.04 ? -1 : 0, handbrake: false });
        for (const e of sim.events) if (e.type === "wall") walls++;
        sim.events.length = 0;
        if (sim.state !== "countdown" && p.speed < 1.5) { stuck += 1 / 60; maxStuck = Math.max(maxStuck, stuck); } else stuck = 0;
        if (!Number.isFinite(p.x + p.z + p.heading + p.vx)) { nan = true; break; }
      }
      console.log(`${def.id.padEnd(9)} ${style.padEnd(9)}: finished ${sim.state === "finished"} time ${sim.time.toFixed(1)}s best ${p.bestLap.toFixed(1)}s walls ${walls} damage ${p.damage.toFixed(0)} wings ${p.frontWing}/${p.rearWing} maxStuck ${maxStuck.toFixed(1)}s nan ${nan}`);
    }
  }
}
