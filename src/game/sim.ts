import { mulberry32, wrapAngle, type TrackData } from "./tracks";
import { clamp, clamp01, stepBody, type CarBody, type CarSpec, type StepEnv } from "./physics";
import { aiDrive, buildSpeedProfile, makeAiState, type AiState } from "./ai";

export type Weather = "dry" | "rain" | "dynamic";

export interface DriverInfo {
  name: string;
  code: string;
  team: string;
  color: number;
  color2: number;
  number: number;
  isPlayer: boolean;
  spec: CarSpec;
}

export interface SimConfig {
  track: TrackData;
  drivers: DriverInfo[];
  laps: number;
  difficulty: 0 | 1 | 2;
  weather: Weather;
  playerGrid: number; // 0-based grid slot of the player
  seed: number;
  /** let the AI drive the player's car (headless tests) */
  playerAuto?: number;
}

export interface PlayerInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

export type SimEvent =
  | { type: "count"; n: number }
  | { type: "go" }
  | { type: "shift"; up: boolean }
  | { type: "wall"; r: Racer; impact: number; x: number; z: number }
  | { type: "contact"; a: Racer; b: Racer; impact: number; x: number; z: number }
  | { type: "part"; r: Racer; part: "frontWing" | "rearWing" }
  | { type: "lap"; r: Racer; time: number; pb: boolean; fastest: boolean }
  | { type: "sector"; index: number; time: number; delta: number | null }
  | { type: "finish"; r: Racer; place: number }
  | { type: "reset"; r: Racer }
  | { type: "rain" };

export interface Racer extends CarBody {
  id: number;
  info: DriverInfo;
  isPlayer: boolean;
  autopilot: boolean;
  y: number;
  pitch: number;
  idx: number;
  s: number;
  lat: number;
  total: number;
  off: number;
  onCurb: boolean;
  draft: number;
  damage: number;
  frontWing: boolean;
  rearWing: boolean;
  lapCount: number; // completed laps (-1 on the grid)
  lapStart: number;
  lastLap: number;
  bestLap: number;
  sector: number;
  sectorStart: number;
  bestSectors: number[];
  finished: boolean;
  finishTime: number;
  finishPlace: number;
  position: number;
  powerK: number;
  wrongWayT: number;
  wallT: number;
  ai: AiState;
}

export interface ResultRow {
  position: number;
  name: string;
  team: string;
  color: number;
  isPlayer: boolean;
  gap: string;
  bestLap: number;
  fastest: boolean;
  points: number;
}

const DIFF = [
  { lo: 0.7, hi: 0.8, power: 0.9 },
  { lo: 0.82, hi: 0.9, power: 0.95 },
  { lo: 0.92, hi: 0.985, power: 1.0 },
];
const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const H = 1 / 120;
const CIRCLES = [2.45, 0.35, -1.75];
const RAD = 1.02;

function fmt(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(3)}`;
}

/** The whole race: cars, physics, collisions, timing, weather. No rendering. */
export class RaceSim {
  readonly track: TrackData;
  readonly cfg: SimConfig;
  readonly L: number;
  racers: Racer[] = [];
  player!: Racer;
  order: Racer[] = [];
  state: "countdown" | "racing" | "finished" = "countdown";
  countdown = 4.6;
  time = 0;
  rain = 0;
  wet = 0;
  gripPace = 1;
  events: SimEvent[] = [];
  leaderFinished = false;
  bestLapOverall = 0;
  bestLapHolder: Racer | null = null;
  private profile: Float32Array;
  private finishCount = 0;
  private acc = 0;
  private tick = 0;
  private lastCount = 4;
  private rainStart = -1;
  private rainAnnounced = false;
  private rnd: () => number;
  private env: StepEnv = { mu: 1, aeroK: 1, powerK: 1, dragK: 1, slope: 0, offroad: 0 };
  private offMu: number;
  private offDrag: number;

  constructor(cfg: SimConfig) {
    this.cfg = cfg;
    this.track = cfg.track;
    this.L = cfg.track.length;
    this.rnd = mulberry32(cfg.seed);
    this.profile = buildSpeedProfile(cfg.track);
    this.offMu = cfg.track.def.theme.offroadMu;
    this.offDrag = cfg.track.def.theme.offroadDrag;
    if (cfg.weather === "rain") { this.rain = 0.85; this.wet = 1; }
    if (cfg.weather === "dynamic") this.rainStart = 18 + this.rnd() * 30;
    this.gripPace = 1 - 0.15 * this.wet;
    this.buildGrid();
    this.updateOrder();
  }

  // ------------------------------------------------------------ setup
  private buildGrid() {
    const d = DIFF[this.cfg.difficulty];
    const ais = this.cfg.drivers.filter((x) => !x.isPlayer);
    const entries = ais.map((info) => {
      const pace = d.lo + (d.hi - d.lo) * this.rnd();
      return { info, pace, key: pace + (this.rnd() - 0.5) * 0.03 };
    });
    entries.sort((a, b) => b.key - a.key);
    const playerInfo = this.cfg.drivers.find((x) => x.isPlayer)!;
    const slotOfPlayer = Math.min(this.cfg.playerGrid, entries.length);
    let k = 0;
    const total = entries.length + 1;
    for (let slot = 0; slot < total; slot++) {
      let r: Racer;
      if (slot === slotOfPlayer) {
        r = this.makeRacer(playerInfo, this.cfg.playerAuto ?? 0.97, 1);
        r.autopilot = this.cfg.playerAuto !== undefined;
        this.player = r;
      } else {
        const e = entries[k++];
        r = this.makeRacer(e.info, e.pace, d.power);
      }
      r.id = slot;
      const s = this.L - 12 - slot * 7.5;
      const lat = slot % 2 === 0 ? -3 : 3;
      const p = this.track.posAt(s, lat, { x: 0, y: 0, z: 0 });
      r.x = p.x; r.z = p.z; r.y = p.y;
      r.heading = this.track.headingAt(s);
      r.idx = this.track.indexAt(s);
      const q = this.track.locate(r.x, r.z, r.idx);
      r.idx = q.idx; r.s = q.s; r.lat = q.lat;
      r.total = q.s - this.L;
      r.sector = 2;
      r.ai.offset = lat - this.track.lineLatAt(s);
      this.racers.push(r);
    }
  }

  private makeRacer(info: DriverInfo, pace: number, powerK: number): Racer {
    return {
      id: 0, info, isPlayer: info.isPlayer, autopilot: false,
      x: 0, z: 0, y: 0, vx: 0, vz: 0, heading: 0, pitch: 0,
      steer: 0, throttle: 0, brake: 0, handbrake: false,
      spec: info.spec, gear: 1, rpm: 0.12, shiftTimer: 0, vf: 0, speed: 0, slip: 0, wheelspin: 0, latG: 0, lockup: 0,
      idx: 0, s: 0, lat: 0, total: 0, off: 0, onCurb: false, draft: 0,
      damage: 0, frontWing: true, rearWing: true,
      lapCount: -1, lapStart: 0, lastLap: 0, bestLap: 0,
      sector: 2, sectorStart: 0, bestSectors: [0, 0, 0],
      finished: false, finishTime: 0, finishPlace: 0, position: 0,
      powerK, wrongWayT: 0, wallT: 0,
      ai: makeAiState(pace, 0.18 + this.rnd() * 0.3),
    };
  }

  // ------------------------------------------------------------ queries used by the AI
  profileAt(s: number): number {
    return this.profile[this.track.indexAt(s)];
  }
  surfaceMu(r: Racer): number {
    return (1 - 0.24 * this.wet) * (1 - (1 - this.offMu) * r.off);
  }
  aeroK(r: Racer): number {
    return (r.frontWing ? 1 : 0.82) * (r.rearWing ? 1 : 0.7);
  }

  // ------------------------------------------------------------ stepping
  update(dt: number, input: PlayerInput) {
    this.acc += Math.min(dt, 0.1);
    let guard = 0;
    while (this.acc >= H && guard++ < 14) {
      this.acc -= H;
      this.substep(input);
    }
  }

  private substep(input: PlayerInput) {
    this.tick++;
    if (this.state === "countdown") {
      this.countdown -= H;
      const c = Math.ceil(this.countdown);
      if (c !== this.lastCount && c >= 1 && c <= 3) {
        this.lastCount = c;
        this.events.push({ type: "count", n: c });
      }
      if (this.countdown <= 0) {
        this.state = "racing";
        this.events.push({ type: "go" });
      }
    } else {
      this.time += H;
      this.updateWeather();
    }
    const live = this.state !== "countdown";

    for (const r of this.racers) {
      if (r.isPlayer && !r.autopilot) this.applyInput(r, input);
      else aiDrive(this, r, H);
      if (live) this.stepRacer(r);
      else {
        // revving on the grid
        const target = 0.14 + r.throttle * 0.8;
        r.rpm += (target - r.rpm) * Math.min(1, 9 * H);
      }
    }
    if (live) {
      this.collide();
      if (this.tick % 6 === 0) this.updateDraft();
    }
    if (this.tick % 12 === 0) this.updateOrder();
  }

  private applyInput(r: Racer, inp: PlayerInput) {
    r.throttle = clamp01(inp.throttle);
    r.brake = clamp01(inp.brake);
    r.handbrake = inp.handbrake;
    const tgt = clamp(inp.steer, -1, 1);
    const returning = Math.abs(tgt) < Math.abs(r.steer) || tgt * r.steer < 0;
    const rate = returning ? 7 : 4.8 - 2.2 * clamp01(r.speed / 85);
    r.steer += clamp(tgt - r.steer, -rate * H, rate * H);
  }

  private stepRacer(r: Racer) {
    const tr = this.track;
    const env = this.env;
    let i = r.idx;
    env.mu = this.surfaceMu(r) * (r.off > 0 && this.wet > 0.3 ? 0.88 : 1);
    env.offroad = r.off * this.offDrag;
    env.aeroK = this.aeroK(r);
    env.powerK = r.powerK * (1 - r.damage * 0.003);
    env.dragK = (1 - 0.3 * r.draft) * (r.rearWing ? 1 : 0.9);
    const align = Math.sin(r.heading) * tr.tx[i] + Math.cos(r.heading) * tr.tz[i];
    env.slope = tr.slope[i] * align;

    const shift = stepBody(r, env, H);
    if (shift !== 0 && r.isPlayer) this.events.push({ type: "shift", up: shift > 0 });

    const q = tr.locate(r.x, r.z, r.idx);
    let d = q.s - r.s;
    if (d > this.L / 2) d -= this.L;
    else if (d < -this.L / 2) d += this.L;
    r.total += d;
    r.s = q.s;
    r.idx = q.idx;
    r.lat = q.lat;
    i = q.idx;
    r.y = tr.heightAt(q.s);
    r.pitch = Math.atan(tr.slope[i] * align);

    // surface under the car
    const al = Math.abs(r.lat);
    const edge = tr.halfWidth + (tr.curb[i] ? 1.3 : 0.3);
    r.off = clamp01((al - edge) / 1.1);
    r.onCurb = tr.curb[i] === 1 && al > tr.halfWidth - 0.6 && al < tr.halfWidth + 1.4;

    // walls: test centre, nose and tail
    const lim = tr.wallDist - 1.0;
    const nx = tr.nx[i];
    const nz = tr.nz[i];
    const fn = Math.sin(r.heading) * nx + Math.cos(r.heading) * nz;
    const lf = r.lat + 2.4 * fn;
    const lr = r.lat - 1.8 * fn;
    let worst = r.lat;
    let nose = false;
    if (Math.abs(lf) > Math.abs(worst)) { worst = lf; nose = true; }
    if (Math.abs(lr) > Math.abs(worst)) { worst = lr; nose = false; }
    const pen = Math.abs(worst) - lim;
    if (r.wallT > 0) r.wallT -= H;
    if (pen > 0) {
      const side = worst > 0 ? 1 : -1;
      r.x -= nx * side * pen;
      r.z -= nz * side * pen;
      r.lat -= side * pen;
      const vn = (r.vx * nx + r.vz * nz) * side;
      if (vn > 0) {
        r.vx -= nx * side * vn * 1.2;
        r.vz -= nz * side * vn * 1.2;
        const scrub = Math.min(0.6, 0.06 + vn * 0.045);
        r.vx *= 1 - scrub;
        r.vz *= 1 - scrub;
        if (vn > 1.2) {
          this.events.push({ type: "wall", r, impact: vn, x: r.x + nx * side, z: r.z + nz * side });
          if (r.wallT <= 0) this.hit(r, vn, nose);
        }
      }
      const k = 1 - 2.6 * H;
      r.vx *= k;
      r.vz *= k;
      const th = Math.atan2(tr.tx[i], tr.tz[i]);
      let dh = wrapAngle(th - r.heading);
      if (Math.abs(dh) > Math.PI / 2) dh = wrapAngle(dh + Math.PI);
      r.heading += dh * Math.min(1, 7 * H);
      r.wallT = 0.12;
    }

    // wrong way detection
    if (r.isPlayer) {
      if (align < -0.4 && r.vf > 3) r.wrongWayT += H;
      else r.wrongWayT = Math.max(0, r.wrongWayT - 3 * H);
    }

    this.lapLogic(r);
  }

  private hit(r: Racer, impact: number, nose: boolean) {
    r.damage = Math.min(100, r.damage + Math.max(0, impact - 6.5) * 0.7);
    if (r.frontWing && ((nose && impact > 13) || r.damage > 70)) {
      r.frontWing = false;
      this.events.push({ type: "part", r, part: "frontWing" });
    }
    if (r.rearWing && r.damage > 92) {
      r.rearWing = false;
      this.events.push({ type: "part", r, part: "rearWing" });
    }
  }

  private lapLogic(r: Racer) {
    const L = this.L;
    const lapNow = Math.floor(r.total / L);
    if (lapNow > r.lapCount) {
      r.lapCount = lapNow;
      if (lapNow === 0) {
        r.lapStart = this.time;
        r.sectorStart = this.time;
        r.sector = 0;
      } else {
        this.recordSector(r, 2);
        const lt = this.time - r.lapStart;
        r.lastLap = lt;
        const pb = r.bestLap === 0 || lt < r.bestLap;
        if (pb) r.bestLap = lt;
        const fastest = this.bestLapOverall === 0 || lt < this.bestLapOverall;
        if (fastest) { this.bestLapOverall = lt; this.bestLapHolder = r; }
        r.lapStart = this.time;
        r.sector = 0;
        if (!r.finished) {
          this.events.push({ type: "lap", r, time: lt, pb, fastest });
          if (lapNow >= this.cfg.laps || this.leaderFinished) this.finish(r);
        }
      }
      return;
    }
    if (r.lapCount < 0) return;
    const pos = ((r.total % L) + L) % L;
    const sIdx = Math.min(2, Math.floor(pos / (L / 3)));
    if (sIdx === r.sector + 1) {
      this.recordSector(r, r.sector);
      r.sector = sIdx;
    }
  }

  private recordSector(r: Racer, index: number) {
    const st = this.time - r.sectorStart;
    r.sectorStart = this.time;
    if (st < 1) return;
    const pb = r.bestSectors[index];
    const delta = pb > 0 ? st - pb : null;
    if (pb === 0 || st < pb) r.bestSectors[index] = st;
    if (r.isPlayer && !r.finished) this.events.push({ type: "sector", index, time: st, delta });
  }

  private finish(r: Racer) {
    r.finished = true;
    r.finishTime = this.time;
    r.finishPlace = ++this.finishCount;
    this.leaderFinished = true;
    this.events.push({ type: "finish", r, place: r.finishPlace });
    if (r.isPlayer) {
      r.autopilot = true;
      this.state = "finished";
    }
    this.updateOrder();
  }

  private collide() {
    const rs = this.racers;
    const n = rs.length;
    const D = RAD * 2;
    for (let i = 0; i < n; i++) {
      const a = rs[i];
      const sa = Math.sin(a.heading);
      const ca = Math.cos(a.heading);
      for (let j = i + 1; j < n; j++) {
        const b = rs[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        if (Math.abs(b.y - a.y) > 2.5 || dx * dx + dz * dz > 49) continue;
        const sb = Math.sin(b.heading);
        const cb = Math.cos(b.heading);
        let best = 0, bnx = 0, bnz = 0, bi = 0, bj = 0, cx = 0, cz = 0;
        for (let p = 0; p < 3; p++) {
          const ax = a.x + sa * CIRCLES[p];
          const az = a.z + ca * CIRCLES[p];
          for (let q = 0; q < 3; q++) {
            const bx = b.x + sb * CIRCLES[q];
            const bz = b.z + cb * CIRCLES[q];
            const ex = bx - ax;
            const ez = bz - az;
            const d2 = ex * ex + ez * ez;
            if (d2 < D * D) {
              const dd = Math.sqrt(d2) || 0.01;
              const pen = D - dd;
              if (pen > best) {
                best = pen; bnx = ex / dd; bnz = ez / dd; bi = p; bj = q;
                cx = (ax + bx) / 2; cz = (az + bz) / 2;
              }
            }
          }
        }
        if (best <= 0) continue;
        const push = best * 0.5;
        a.x -= bnx * push; a.z -= bnz * push;
        b.x += bnx * push; b.z += bnz * push;
        const rel = (b.vx - a.vx) * bnx + (b.vz - a.vz) * bnz;
        if (rel < 0) {
          const J = -rel * 0.6;
          a.vx -= bnx * J; a.vz -= bnz * J;
          b.vx += bnx * J; b.vz += bnz * J;
          const imp = -rel;
          if (imp > 2.5) {
            this.events.push({ type: "contact", a, b, impact: imp, x: cx, z: cz });
            if (imp > 7.5) {
              this.hit(a, imp * 0.6, bi === 0);
              this.hit(b, imp * 0.6, bj === 0);
            }
          }
        }
      }
    }
  }

  private updateDraft() {
    const L = this.L;
    for (const r of this.racers) {
      let t = 0;
      for (const o of this.racers) {
        if (o === r) continue;
        let d = o.s - r.s;
        if (d > L / 2) d -= L;
        else if (d < -L / 2) d += L;
        if (d > 3 && d < 55 && Math.abs(o.lat - r.lat) < 2.2 && o.speed > 30) t = Math.max(t, 1 - d / 55);
      }
      r.draft += (t - r.draft) * 0.2;
    }
  }

  private updateOrder() {
    this.order = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishPlace - b.finishPlace;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.total - a.total;
    });
    this.order.forEach((r, i) => { r.position = i + 1; });
  }

  private updateWeather() {
    if (this.cfg.weather === "dynamic") {
      const target = this.time > this.rainStart ? 0.9 : 0;
      this.rain += (target - this.rain) * (H / 5);
      if (target > 0 && !this.rainAnnounced) {
        this.rainAnnounced = true;
        this.events.push({ type: "rain" });
      }
    }
    const wetTarget = Math.min(1, this.rain * 1.2);
    this.wet += (wetTarget - this.wet) * (H / (wetTarget > this.wet ? 10 : 45));
    this.gripPace = 1 - 0.15 * this.wet;
  }

  /** put a car back on the road, stationary */
  resetRacer(r: Racer) {
    const tr = this.track;
    const lat = clamp(r.lat, -3, 3);
    const p = tr.posAt(r.s, lat, { x: 0, y: 0, z: 0 });
    r.x = p.x; r.z = p.z; r.y = p.y;
    r.vx = 0; r.vz = 0; r.vf = 0; r.speed = 0; r.steer = 0;
    r.heading = tr.headingAt(r.s);
    r.lat = lat;
    r.gear = 1;
    r.wrongWayT = 0;
    this.events.push({ type: "reset", r });
  }

  /** seconds behind the leader (approximate while racing) */
  gapToLeader(r: Racer): number {
    const lead = this.order[0];
    if (r === lead) return 0;
    if (r.finished && lead.finished) return r.finishTime - lead.finishTime;
    return Math.max(0, lead.total - r.total) / Math.max(lead.speed, 35);
  }

  results(): ResultRow[] {
    const win = this.order[0];
    return this.order.map((r, i) => {
      let gap: string;
      if (i === 0) gap = win.finished ? fmt(win.finishTime) : "Leader";
      else if (r.finished) {
        gap = r.lapCount >= win.lapCount ? `+${(r.finishTime - win.finishTime).toFixed(3)}` : `+${win.lapCount - r.lapCount} LAP`;
      } else if (win.finished) {
        const lapsAtFlag = r.lapCount + 1;
        if (lapsAtFlag >= win.lapCount) {
          const rem = this.L - (((r.total % this.L) + this.L) % this.L);
          gap = `+${(this.time + rem / 55 - win.finishTime).toFixed(3)}`;
        } else gap = `+${win.lapCount - lapsAtFlag} LAP`;
      } else gap = `+${this.gapToLeader(r).toFixed(3)}`;
      return {
        position: i + 1,
        name: r.info.name,
        team: r.info.team,
        color: r.info.color,
        isPlayer: r.isPlayer,
        gap,
        bestLap: r.bestLap,
        fastest: r === this.bestLapHolder,
        points: (POINTS[i] ?? 0) + (r === this.bestLapHolder && i < 10 ? 1 : 0),
      };
    });
  }
}
