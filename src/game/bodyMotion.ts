import { clamp, clamp01 } from "./physics";
import type { Racer } from "./sim";
import { WHEEL_R, type CarMesh } from "./carFactory";

/**
 * Cosmetic suspension: spring-damped pitch, roll and ride height derived from
 * the accelerations the physics already produces. Never feeds back into it.
 */
export class CarBodyMotion {
  heave = 0;
  pitch = 0; // positive = nose down
  roll = 0;
  ax = 0;
  private hv = 0;
  private pv = 0;
  private rv = 0;
  private lastV = 0;
  private seed = Math.random() * 100;

  update(r: Racer, m: CarMesh, dt: number, time: number) {
    if (dt <= 0) return;
    const raw = clamp((r.vf - this.lastV) / dt, -60, 40);
    this.lastV = r.vf;
    this.ax += (raw - this.ax) * Math.min(1, 12 * dt);
    const v = clamp01(r.speed / 90);
    const rough = r.off * 0.012 * clamp01(r.speed / 15) + (r.onCurb ? 0.009 : 0) * clamp01(r.speed / 10) + v * 0.0016;
    const n = Math.sin(time * 61 + this.seed) * 0.6 + Math.sin(time * 97 + this.seed * 3) * 0.4;
    const tp = clamp(-this.ax * 0.00062, -0.013, 0.026);
    const tr = clamp(r.latG * 0.00075, -0.026, 0.026);
    const th = -0.016 * v * v + n * rough; // downforce squats the car
    const h = Math.min(dt, 0.033);
    // stiff, slightly under-damped springs
    this.pv += ((tp - this.pitch) * 190 - this.pv * 17) * h; this.pitch += this.pv * h;
    this.rv += ((tr - this.roll) * 190 - this.rv * 17) * h; this.roll += this.rv * h;
    this.hv += ((th - this.heave) * 420 - this.hv * 24) * h; this.heave += this.hv * h;
    this.heave = clamp(this.heave, -0.035, 0.03);
    m.chassis.position.y = this.heave;
    m.chassis.rotation.set(clamp(this.pitch, -0.03, 0.04) + 0.006, 0, clamp(this.roll, -0.04, 0.04));
    // wheels ride over kerbs and rough ground independently, never below the surface
    m.pivots.forEach((p, i) => {
      p.position.y = WHEEL_R + Math.max(0, Math.sin(time * 71 + i * 2.1 + this.seed)) * rough * 1.6;
    });
  }
}
