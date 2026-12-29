import { PHYS, lateralGrip, stepBody, type CarBody, type CarSpec } from "./physics";
import type { DriverInfo } from "./sim";

export interface CarDef {
  id: string;
  name: string;
  team: string;
  primary: number;
  secondary: number;
  number: number;
  spec: CarSpec;
  blurb: string;
}

/** Player-selectable cars — the 2025 front-running machinery. */
export const CARS: CarDef[] = [
  { id: "redbull", name: "RB21", team: "Red Bull", primary: 0x101c3c, secondary: 0xffd200, number: 1,
    spec: { power: 1, drag: 1, grip: 1, brake: 1 }, blurb: "The championship benchmark. Strong everywhere, devastating on corner exit." },
  { id: "ferrari", name: "SF-25", team: "Ferrari", primary: 0xdc0000, secondary: 0xffffff, number: 16,
    spec: { power: 1.005, drag: 1.0, grip: 1.01, brake: 1.02 }, blurb: "The Scuderia's latest scarlet machine — mighty on the brakes and through slow corners." },
  { id: "mclaren", name: "MCL39", team: "McLaren", primary: 0xff8000, secondary: 0x14161c, number: 4,
    spec: { power: 1.0, drag: 0.99, grip: 1.03, brake: 1.0 }, blurb: "Papaya perfection. The most downforce on the grid — it simply sticks." },
  { id: "mercedes", name: "F1 W16", team: "Mercedes", primary: 0x12151a, secondary: 0x00a19b, number: 63,
    spec: { power: 1.02, drag: 0.995, grip: 0.99, brake: 1.0 }, blurb: "The Silver Arrows' powerhouse. Monster engine, razor-sharp at top speed." },
  { id: "aston", name: "AMR25", team: "Aston Martin", primary: 0x00352e, secondary: 0xcedc00, number: 14,
    spec: { power: 0.995, drag: 1.0, grip: 1.0, brake: 1.03 }, blurb: "British racing green reborn. Brave on the brakes and gentle on its tyres." },
  { id: "alpine", name: "A525", team: "Alpine", primary: 0x0090ff, secondary: 0xff69b4, number: 10,
    spec: { power: 1.0, drag: 0.97, grip: 0.975, brake: 0.99 }, blurb: "The French low-drag missile. Built to fly down the straights." },
];

/** The 2025 grid: drivers bound to their real teams. */
const GRID: { team: string; primary: number; secondary: number; drivers: [string, number][] }[] = [
  { team: "Red Bull", primary: 0x101c3c, secondary: 0xffd200, drivers: [["M. Verstappen", 1], ["Y. Tsunoda", 22]] },
  { team: "McLaren", primary: 0xff8000, secondary: 0x14161c, drivers: [["L. Norris", 4], ["O. Piastri", 81]] },
  { team: "Ferrari", primary: 0xdc0000, secondary: 0xffffff, drivers: [["C. Leclerc", 16], ["L. Hamilton", 44]] },
  { team: "Mercedes", primary: 0x12151a, secondary: 0x00a19b, drivers: [["G. Russell", 63], ["A. Antonelli", 12]] },
  { team: "Aston Martin", primary: 0x00352e, secondary: 0xcedc00, drivers: [["F. Alonso", 14], ["L. Stroll", 18]] },
  { team: "Alpine", primary: 0x0090ff, secondary: 0xff69b4, drivers: [["P. Gasly", 10], ["F. Colapinto", 43]] },
  { team: "Williams", primary: 0x041e41, secondary: 0x00a3e0, drivers: [["A. Albon", 23], ["C. Sainz", 55]] },
  { team: "VCARB", primary: 0x2b4fa3, secondary: 0xffffff, drivers: [["L. Lawson", 30], ["I. Hadjar", 6]] },
  { team: "Sauber", primary: 0x00c701, secondary: 0x101010, drivers: [["N. Hulkenberg", 27], ["G. Bortoleto", 5]] },
  { team: "Haas", primary: 0xe8e8e8, secondary: 0xd40000, drivers: [["E. Ocon", 31], ["O. Bearman", 87]] },
];

export function carStats(spec: CarSpec) {
  const top = Math.cbrt((PHYS.POWER * spec.power) / (PHYS.DRAG * spec.drag)) * 3.6;
  const bar = (v: number) => Math.round(Math.max(8, Math.min(100, 70 + (v - 1) * 420)));
  return {
    topSpeed: Math.round(top),
    bars: [
      { label: "TOP SPEED", value: bar(spec.power / spec.drag) },
      { label: "ACCELERATION", value: bar(spec.power) },
      { label: "CORNERING", value: bar(spec.grip) },
      { label: "BRAKING", value: bar(spec.brake) },
    ],
  };
}

/** performance figures measured by running the actual physics model */
export function measureCar(spec: CarSpec) {
  const c: CarBody = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, steer: 0, throttle: 1, brake: 0, handbrake: false, spec, gear: 1, rpm: 0, shiftTimer: 0, vf: 0, speed: 0, slip: 0, wheelspin: 0, latG: 0, lockup: 0 };
  const env = { mu: 1, aeroK: 1, powerK: 1, dragK: 1, slope: 0, offroad: 0 };
  const dt = 1 / 120;
  let t = 0, t100 = 0, t200 = 0;
  while (c.vf * 3.6 < 200 && t < 20) {
    stepBody(c, env, dt);
    t += dt;
    if (!t100 && c.vf * 3.6 >= 100) t100 = t;
  }
  t200 = t;
  c.throttle = 0;
  c.brake = 1;
  const z0 = c.z;
  while (c.vf > 0.7 && t < 40) { stepBody(c, env, dt); t += dt; }
  return { t100, t200, brake200: c.z - z0, latG: lateralGrip(250 / 3.6, spec.grip, 1, 1) / 9.81 };
}

/** player + N opponents; every AI driver races for their real team */
export function buildDrivers(car: CarDef, opponents: number): DriverInfo[] {
  type Seat = { team: string; primary: number; secondary: number; name: string; number: number };
  const firsts: Seat[] = [];
  const seconds: Seat[] = [];
  GRID.forEach((g) => {
    firsts.push({ team: g.team, primary: g.primary, secondary: g.secondary, name: g.drivers[0][0], number: g.drivers[0][1] });
    seconds.push({ team: g.team, primary: g.primary, secondary: g.secondary, name: g.drivers[1][0], number: g.drivers[1][1] });
  });
  // the player always has their real teammate on track
  const teammates = [...firsts, ...seconds].filter((x) => x.team === car.team);
  const others = [...firsts, ...seconds].filter((x) => x.team !== car.team);
  const seats = [...teammates, ...others].slice(0, opponents);
  // interleave so teammates start far apart
  const ordered: Seat[] = [];
  const a = [...seats];
  for (let j = 0; a.length; j++) ordered.push(a.splice(j % 2 === 0 ? 0 : a.length - 1, 1)[0]);
  const out: DriverInfo[] = [
    { name: "YOU", code: "YOU", team: car.team, color: car.primary, color2: car.secondary, number: car.number, isPlayer: true, spec: car.spec },
  ];
  for (const seat of ordered) {
    out.push({
      name: seat.name, code: seat.name.slice(3, 6).toUpperCase(), team: seat.team, color: seat.primary, color2: seat.secondary,
      number: seat.number, isPlayer: false, spec: { power: 1, drag: 1, grip: 1, brake: 1 },
    });
  }
  return out;
}
