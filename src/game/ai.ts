import { PHYS, clamp, lateralGrip, steerLimit } from "./physics";
import { wrapAngle, type TrackData } from "./tracks";
import type { RaceSim, Racer } from "./sim";

export interface AiState {
  pace: number; // fraction of the ideal speed profile this driver uses
  reaction: number; // seconds after lights out
  offset: number; // current lateral offset from the racing line
  passSide: number;
  passTarget: Racer | null;
  defendT: number;
  defendSide: number;
  defended: boolean;
  stuck: number;
}

export function makeAiState(pace: number, reaction: number): AiState {
  return { pace, reaction, offset: 0, passSide: 0, passTarget: null, defendT: 0, defendSide: 0, defended: false, stuck: 0 };
}

/**
 * Ideal speed at every sample of the racing line: corner speed from the grip
 * model, then a backward pass so every braking zone is physically reachable.
 */
export function buildSpeedProfile(track: TrackData): Float32Array {
  const n = track.n;
  const ds = track.ds;
  const v = new Float32Array(n);
  const CAP = 120;
  const use = 0.95;
  for (let i = 0; i < n; i++) {
    const k = Math.abs(track.lineCurv[i]);
    const den = k - PHYS.AERO * use;
    v[i] = den <= 1e-5 ? CAP : Math.min(CAP, Math.sqrt((PHYS.G_MECH * use) / den));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const vb = v[(i + 1) % n];
      const ab = 0.78 * (PHYS.BRAKE_MECH + PHYS.BRAKE_AERO * vb * vb) + PHYS.DRAG * vb * vb;
      const lim = Math.sqrt(vb * vb + 2 * ab * ds);
      if (v[i] > lim) v[i] = lim;
    }
  }
  return v;
}

const tmp = { x: 0, y: 0, z: 0 };

/** fills throttle / brake / steer for one AI-driven car */
export function aiDrive(sim: RaceSim, r: Racer, dt: number) {
  const tr = sim.track;
  const ai = r.ai;
  const L = tr.length;
  const v = r.speed;
  r.handbrake = false;

  if (sim.state === "countdown" || sim.time < ai.reaction) {
    r.throttle = 0;
    r.brake = 1;
    r.steer = 0;
    return;
  }

  // ---- recover if stuck against a wall / another car
  if (v < 2) ai.stuck += dt;
  else ai.stuck = 0;
  if (ai.stuck > 3.2) {
    ai.stuck = 0;
    sim.resetRacer(r);
    return;
  }

  const maxLat = tr.halfWidth - 1.3;
  let pace = ai.pace * sim.gripPace;
  if (!r.frontWing) pace *= 0.93;
  if (!r.rearWing) pace *= 0.92;
  if (r.finished) pace *= 0.62;
  let vt = sim.profileAt(r.s + 3 + v * 0.12) * pace;

  // ---- traffic scan
  let ahead: Racer | null = null;
  let aheadGap = 1e9;
  let behind: Racer | null = null;
  let behindGap = 1e9;
  let sidePush = 0;
  for (const o of sim.racers) {
    if (o === r) continue;
    let d = o.s - r.s;
    if (d > L / 2) d -= L;
    else if (d < -L / 2) d += L;
    if (d > 0 && d < aheadGap) { aheadGap = d; ahead = o; }
    else if (d <= 0 && -d < behindGap) { behindGap = -d; behind = o; }
    if (Math.abs(d) < 8) {
      const dl = r.lat - o.lat;
      const ad = Math.abs(dl);
      if (ad < 3.4) sidePush += (dl >= 0 ? 1 : -1) * (3.4 - ad);
    }
  }

  // ---- overtaking: pick a side, pull out, or tuck in behind if there is no room
  let wantLat = NaN;
  if (ahead && aheadGap < 36) {
    const closing = v - ahead.speed;
    const dl = ahead.lat - r.lat;
    if (closing > 0.3 || aheadGap < 14) {
      if (ai.passSide === 0 || ai.passTarget !== ahead) {
        const roomNeg = ahead.lat + maxLat;
        const roomPos = maxLat - ahead.lat;
        const k = tr.curvAt(r.s + 40 + v * 0.8);
        const inside = k > 0.004 ? -1 : k < -0.004 ? 1 : 0;
        let side = roomPos > roomNeg ? 1 : -1;
        if (inside !== 0 && (inside > 0 ? roomPos : roomNeg) > 2.9) side = inside;
        if (Math.abs(dl) > 1.2) {
          const cur = dl > 0 ? -1 : 1;
          if ((cur > 0 ? roomPos : roomNeg) > 2.6) side = cur;
        }
        ai.passSide = side;
        ai.passTarget = ahead;
      }
      wantLat = ahead.lat + ai.passSide * 3.0;
      if (Math.abs(dl) < 2.6) {
        const safe = 7.8 + Math.max(0, closing) * 0.6;
        if (aheadGap < safe + 14) vt = Math.min(vt, ahead.speed + (aheadGap - safe) * 0.8);
      }
    }
  } else {
    ai.passSide = 0;
    ai.passTarget = null;
  }

  // ---- defending: one covering move on a straight when a faster car closes in
  if (
    behind && behindGap < 16 && behindGap > 5 && behind.speed - v > 0.8 &&
    ai.defendT <= 0 && !ai.defended && Math.abs(tr.curvAt(r.s + 30)) < 0.003
  ) {
    ai.defended = true;
    ai.defendT = 2.2;
    ai.defendSide = behind.lat > r.lat ? 1 : -1;
  }
  if (!behind || behindGap > 32) ai.defended = false;

  // ---- lateral target relative to the racing line
  const Ld = Math.max(9, v * 0.32);
  const lineLat = tr.lineLatAt(r.s + Ld);
  let target = lineLat;
  if (!Number.isNaN(wantLat)) target = wantLat;
  else if (ai.defendT > 0) target = lineLat + ai.defendSide * 1.7;
  if (ai.defendT > 0) ai.defendT -= dt;
  target = clamp(target + sidePush * 1.5, -maxLat, maxLat);
  const want = target - lineLat;
  // hold grid lanes for the launch, then converge on the racing line
  const latRate = sim.time < 6 ? 1.0 : 4.5;
  ai.offset += clamp(want - ai.offset, -latRate * dt, latRate * dt);
  const finalLat = clamp(lineLat + ai.offset, -maxLat, maxLat);

  // ---- pure-pursuit steering
  tr.posAt(r.s + Ld, finalLat, tmp);
  const dx = tmp.x - r.x;
  const dz = tmp.z - r.z;
  const dist = Math.hypot(dx, dz);
  const ang = wrapAngle(Math.atan2(dx, dz) - r.heading);
  const delta = Math.atan((2 * PHYS.WHEELBASE * Math.sin(ang)) / Math.max(dist, 1));
  const gLat = lateralGrip(v, r.spec.grip, sim.surfaceMu(r), sim.aeroK(r));
  const avail = steerLimit(v, gLat);
  const cmd = clamp(delta / avail, -1, 1);
  r.steer += clamp(cmd - r.steer, -8 * dt, 8 * dt);

  // running out of grip or off the road: back off
  if (Math.abs(delta) > avail * 0.97 && v > 14) vt = Math.min(vt, v - 1.5);
  if (r.off > 0.3) vt = Math.min(vt, 32);
  if (Math.abs(ang) > 1.2) vt = Math.min(vt, 9);

  // ---- speed control
  const err = vt - v;
  if (err > 0) {
    r.throttle = clamp(err * 0.5 + 0.2, 0, 1);
    r.brake = 0;
  } else if (err > -1) {
    r.throttle = 0;
    r.brake = 0;
  } else {
    r.throttle = 0;
    r.brake = clamp((-err - 1) * 0.35 + 0.15, 0, 1);
  }
}
