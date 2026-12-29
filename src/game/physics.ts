/**
 * Car dynamics. A point-mass model with a heading, where:
 *  - lateral grip is friction limited (mechanical + speed² downforce)
 *  - braking / cornering share the tyre (combined grip)
 *  - drive force is traction limited at low speed and power limited at high speed
 * Pure math — shared by the player and every AI car.
 */
export const PHYS = {
  WHEELBASE: 3.5,
  MAX_STEER: 0.34,
  G_MECH: 17.5, // lateral grip at zero speed (m/s²)
  AERO: 0.005, // extra lateral grip per (m/s)²
  BRAKE_MECH: 15,
  BRAKE_AERO: 0.0042,
  TRACTION: 10.5,
  TRACTION_AERO: 0.0022,
  POWER: 880, // W/kg
  DRAG: 0.00102,
  ROLL: 0.3,
  ENGINE_BRAKE: 1.2,
  REVERSE_MAX: 12,
  GEAR_TOP: [0, 26, 36, 46, 57, 68, 79, 90, 104],
  TOP_SPEED: 95,
};

export interface CarSpec {
  power: number;
  drag: number;
  grip: number;
  brake: number;
}

export interface StepEnv {
  mu: number; // surface grip multiplier
  aeroK: number; // downforce multiplier (wing damage)
  powerK: number;
  dragK: number;
  slope: number; // rise per metre in the direction of travel
  offroad: number; // 0..1 rolling drag of grass / gravel
}

export interface CarBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  steer: number; // -1..1, positive = left
  throttle: number;
  brake: number;
  handbrake: boolean;
  spec: CarSpec;
  gear: number;
  rpm: number; // 0..1
  shiftTimer: number;
  vf: number; // forward speed (signed)
  speed: number;
  slip: number; // sideways sliding speed
  wheelspin: number;
  latG: number;
  lockup: number;
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function lateralGrip(v: number, grip: number, mu: number, aeroK: number): number {
  return (PHYS.G_MECH + PHYS.AERO * aeroK * v * v) * grip * mu;
}

/** steering angle that uses all of the available grip at speed v */
export function steerLimit(v: number, gLat: number): number {
  if (v < 6) return PHYS.MAX_STEER;
  return Math.min(PHYS.MAX_STEER, Math.atan((PHYS.WHEELBASE * gLat * 1.04) / (v * v)));
}

/** advance one car. Returns +1 on an upshift, -1 on a downshift, else 0 */
export function stepBody(c: CarBody, env: StepEnv, dt: number): number {
  const sh = Math.sin(c.heading);
  const ch = Math.cos(c.heading);
  let vf = c.vx * sh + c.vz * ch;
  const v0 = Math.abs(vf);

  // --- steering: kinematic yaw, limited by what the tyres can hold
  const gLat = lateralGrip(v0, c.spec.grip, env.mu, env.aeroK);
  let latAvail = gLat * (1 - 0.28 * c.brake - 0.12 * c.throttle * clamp01((40 - v0) / 30));
  let dLim = steerLimit(v0, gLat);
  if (c.handbrake) {
    latAvail *= 0.42;
    dLim = Math.min(PHYS.MAX_STEER, dLim * 1.6);
  }
  const delta = c.steer * dLim;
  const yaw = (vf / PHYS.WHEELBASE) * Math.tan(delta);
  c.heading += yaw * dt;
  c.latG = vf * yaw;

  // --- velocity in the new body frame
  const sh2 = Math.sin(c.heading);
  const ch2 = Math.cos(c.heading);
  vf = c.vx * sh2 + c.vz * ch2;
  let vr = c.vx * ch2 - c.vz * sh2;

  // --- lateral tyre friction (friction limited => the car slides when overdriven)
  const maxDv = latAvail * dt;
  if (Math.abs(vr) <= maxDv) vr = 0;
  else vr -= Math.sign(vr) * maxDv;
  c.slip = Math.abs(vr);

  // --- longitudinal forces
  const va = Math.abs(vf);
  let a = 0;
  const traction = (PHYS.TRACTION + PHYS.TRACTION_AERO * env.aeroK * va * va) * c.spec.grip * env.mu;
  if (c.shiftTimer > 0) c.shiftTimer -= dt;
  c.wheelspin = 0;
  c.lockup = 0;
  if (c.throttle > 0) {
    if (vf > -0.5) {
      const pw = (PHYS.POWER * c.spec.power * env.powerK) / Math.max(va, 8);
      let drive = Math.min(pw, traction) * c.throttle;
      if (c.shiftTimer > 0) drive *= 0.2;
      a += drive;
      if (pw * c.throttle > traction * 1.6 && va < 24) c.wheelspin = c.throttle;
    } else {
      a += 14 * c.throttle;
    }
  }
  if (c.brake > 0) {
    if (vf > 0.6) {
      a -= (PHYS.BRAKE_MECH + PHYS.BRAKE_AERO * env.aeroK * va * va) * c.spec.brake * env.mu * c.brake;
      if (c.brake > 0.9 && va > 12 && va < 45 && Math.abs(c.steer) > 0.5) c.lockup = 1;
    } else if (vf > -PHYS.REVERSE_MAX) {
      a -= 7 * c.brake;
    }
  }
  a -= PHYS.DRAG * c.spec.drag * env.dragK * vf * va;
  a -= 9.81 * env.slope;
  vf += a * dt;

  const resist =
    PHYS.ROLL +
    (c.throttle < 0.05 ? PHYS.ENGINE_BRAKE : 0) +
    env.offroad * (2.5 + 0.1 * va) +
    (c.handbrake ? 9 * env.mu : 0) +
    Math.min(c.slip * 1.1, 7);
  const dv = resist * dt;
  if (Math.abs(vf) <= dv) vf = 0;
  else vf -= Math.sign(vf) * dv;

  c.vx = sh2 * vf + ch2 * vr;
  c.vz = ch2 * vf - sh2 * vr;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  c.vf = vf;
  c.speed = Math.hypot(vf, vr);

  // --- gearbox
  let shifted = 0;
  const vabs = Math.abs(vf);
  if (vf < -0.5) {
    c.gear = -1;
    c.rpm = clamp(vabs / PHYS.REVERSE_MAX, 0.12, 1);
  } else {
    let g = Math.max(c.gear, 1);
    if (g < 8 && vabs > PHYS.GEAR_TOP[g] * 0.97) {
      g++;
      c.shiftTimer = 0.06;
      shifted = 1;
    } else if (g > 1 && vabs < PHYS.GEAR_TOP[g - 1] * 0.78) {
      g--;
      shifted = -1;
    }
    c.gear = g;
    c.rpm = clamp(vabs / PHYS.GEAR_TOP[g], 0.12, 1);
  }
  return shifted;
}
