import { clamp, clamp01 } from "./physics";
import type { RaceSim } from "./sim";

export interface TelemetryData {
  tyreTemp: [number, number, number, number]; // FL FR RL RR, °C
  tyreWear: [number, number, number, number]; // remaining life 0..1
  brakeFront: number;
  brakeRear: number;
  fuelKg: number;
  fuelLaps: number;
  fuelFrac: number;
  battery: number; // 0..1
  ers: "DEPLOY" | "HARVEST" | "BALANCED";
  drs: "OFF" | "READY" | "OPEN";
}

const KG_PER_KM = 0.42;

/**
 * Dashboard telemetry for the player's car. It is derived from the live
 * simulation state (load, slip, braking energy, throttle) and is read-only:
 * nothing here changes grip, power or lap time.
 */
export class Telemetry {
  readonly data: TelemetryData;
  private readonly kmPerLap: number;
  private readonly startFuel: number;
  private t: number[] = [82, 82, 84, 84];

  constructor(laps: number, trackLength: number) {
    this.kmPerLap = trackLength / 1000;
    this.startFuel = (laps + 1) * this.kmPerLap * KG_PER_KM;
    this.data = {
      tyreTemp: [82, 82, 84, 84], tyreWear: [1, 1, 1, 1], brakeFront: 240, brakeRear: 220,
      fuelKg: this.startFuel, fuelLaps: laps + 1, fuelFrac: 1, battery: 1, ers: "BALANCED", drs: "OFF",
    };
  }

  update(sim: RaceSim, dt: number) {
    const d = this.data, p = sim.player;
    if (dt <= 0 || sim.state === "countdown") return;
    const v = p.speed;
    const lat = p.latG / 40; // positive = turning left, loading the right-hand tyres
    const target = 78 - sim.wet * 24 + v * 0.13;
    for (let i = 0; i < 4; i++) {
      const front = i < 2, right = i % 2 === 1;
      const load = clamp(1 + (right ? lat : -lat) * 0.75, 0.25, 2);
      const work = Math.abs(lat) * 26 * load + p.slip * 5 + (front ? p.brake * 17 + p.lockup * 30 : p.throttle * 6 + p.wheelspin * 28);
      this.t[i] = clamp(this.t[i] + (target + work * (v > 3 ? 1 : 0.2) - this.t[i]) * dt * 0.14, 40, 140);
      d.tyreTemp[i] = this.t[i];
      const km = (v * dt) / 1000;
      const over = 1 + clamp01((this.t[i] - 105) / 25) * 1.5;
      d.tyreWear[i] = clamp01(d.tyreWear[i] - (km * 0.0065 * (0.6 + Math.abs(lat) * load) + p.slip * dt * 0.0006) * over);
    }
    const bf = p.brake * v * 9.5;
    d.brakeFront = clamp(d.brakeFront + (bf - (d.brakeFront - 160) * (0.22 + v * 0.006)) * dt, 120, 1050);
    d.brakeRear = clamp(d.brakeRear + (bf * 0.78 - (d.brakeRear - 150) * (0.22 + v * 0.006)) * dt, 110, 900);

    if (!p.finished) d.fuelKg = Math.max(0, d.fuelKg - ((v * dt) / 1000) * KG_PER_KM * (0.35 + p.throttle * 0.85));
    d.fuelFrac = d.fuelKg / this.startFuel;
    d.fuelLaps = d.fuelKg / (KG_PER_KM * this.kmPerLap);

    const deploying = p.throttle > 0.9 && v > 30 && d.battery > 0.04;
    const harvesting = (p.brake > 0.1 || p.throttle < 0.05) && v > 12;
    if (deploying) d.battery = clamp01(d.battery - dt * 0.028);
    else if (harvesting) d.battery = clamp01(d.battery + dt * 0.12);
    d.ers = deploying ? "DEPLOY" : harvesting ? "HARVEST" : "BALANCED";

    // DRS arms on straights from lap 2, in the dry, within a second of the car ahead
    const ahead = sim.order[p.position - 2];
    const gap = ahead ? (ahead.total - p.total) / Math.max(v, 20) : 9;
    let straight = true;
    for (let k = 0; k <= 160; k += 20) if (Math.abs(sim.track.curvAt(p.s + k)) > 0.0025) { straight = false; break; }
    const armed = p.lapCount >= 1 && sim.wet < 0.2 && gap < 1.05 && p.rearWing;
    if (d.drs === "OPEN") { if (p.brake > 0.05 || p.throttle < 0.5 || Math.abs(sim.track.curvAt(p.s + 40)) > 0.004) d.drs = "OFF"; }
    else d.drs = armed && straight ? (p.throttle > 0.9 && v > 50 ? "OPEN" : "READY") : "OFF";
  }
}
