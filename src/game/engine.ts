import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { getTrackData, wrapAngle, type TrackData } from "./tracks";
import { RaceSim, type Racer, type ResultRow, type Weather } from "./sim";
import { clamp, clamp01, lateralGrip, steerLimit, PHYS } from "./physics";
import { buildCar, RAIN_BRIGHT, RAIN_DIM, WheelFleet, WHEEL_POS, WHEEL_R, type CarMesh } from "./carFactory";
import { CarBodyMotion } from "./bodyMotion";
import { Telemetry, type TelemetryData } from "./telemetry";
import { buildDrivers, type CarDef } from "./data";
import { buildWorld, type World } from "./world";
import { Particles, Rain, SkidMarks } from "./effects";
import { InputManager } from "./input";
import { audio } from "./audio";
import { fmtTime } from "../utils/format";

export type Quality = 0 | 1 | 2;

export interface RaceConfig {
  trackId: string;
  car: CarDef;
  opponents: number;
  laps: number;
  difficulty: 0 | 1 | 2;
  weather: Weather;
  quality: Quality;
}

export interface TowerRow {
  pos: number;
  code: string;
  color: number;
  gap: number;
  isPlayer: boolean;
}

export interface HUDData {
  tel: TelemetryData;
  speed: number;
  gear: number;
  rpm: number;
  throttle: number;
  brake: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalCars: number;
  lapTime: number;
  lastLap: number;
  bestLap: number;
  raceTime: number;
  damage: number;
  frontWing: boolean;
  rearWing: boolean;
  wrongWay: boolean;
  offTrack: boolean;
  draft: boolean;
  rain: number;
  camera: number;
  lights: number; // start lights lit, -1 when hidden
  go: boolean;
  finished: boolean;
  tower: TowerRow[];
  dots: { x: number; z: number; color: number; me: boolean }[];
}

export interface HudMessage {
  id: number;
  text: string;
  sub?: string;
  tone: "info" | "good" | "bad" | "purple";
}

export interface EngineCallbacks {
  onHud: (h: HUDData) => void;
  onMessage: (m: HudMessage) => void;
  onResults: (rows: ResultRow[]) => void;
  onPauseRequest: () => void;
  onQuality: (q: Quality) => void;
}

const SpeedBlurShader = {
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 0 }, uVignette: { value: 0.25 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uStrength; uniform float uVignette; varying vec2 vUv;
    void main(){
      vec2 dir = vUv - vec2(0.5, 0.46);
      float d = length(dir);
      float amt = uStrength * smoothstep(0.1, 0.8, d);
      vec3 col = vec3(0.0);
      for (int i = 0; i < 10; i++) {
        col += texture2D(tDiffuse, vUv - dir * amt * (float(i) / 9.0)).rgb;
      }
      col /= 10.0;
      col *= 1.0 - uVignette * smoothstep(0.35, 1.0, d);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export const CAMERA_NAMES = ["CHASE", "COCKPIT", "NOSE", "TOP-DOWN"];

const M4 = new THREE.Matrix4();

/** soft occlusion under each car so the tyres sit on the road in any light */
function contactShadows(scene: THREE.Scene, n: number): THREE.InstancedMesh {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d")!;
  g.filter = "blur(9px)";
  g.fillStyle = "rgba(0,0,0,0.8)";
  g.fillRect(34, 40, 60, 176);
  g.fillStyle = "#000";
  // canvas maps to 2.8 x 7.4 m centred on the car
  for (const w of WHEEL_POS) g.fillRect(64 + (w.x / 2.8) * 128 - 12, 128 - (w.z / 7.4) * 256 - 13, 24, 26);
  const geo = new THREE.PlaneGeometry(2.8, 7.4);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI);
  const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }), n);
  m.frustumCulled = false;
  m.renderOrder = 1;
  scene.add(m);
  return m;
}

export class RaceEngine {
  readonly track: TrackData;
  readonly input: InputManager;
  private container: HTMLElement;
  private cb: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private blurPass: ShaderPass | null = null;
  private world: World;
  private sim: RaceSim;
  private cars: CarMesh[] = [];
  private wheels: WheelFleet;
  private motion: CarBodyMotion[] = [];
  private discTemp: Float32Array;
  private telemetry: Telemetry;
  private contact: THREE.InstancedMesh;
  private mirrorRT: THREE.WebGLRenderTarget;
  private mirrorCam = new THREE.PerspectiveCamera(26, 7.2, 0.4, 900);
  private frameNo = 0;
  private displayT = 0;
  private ledColor = new THREE.Color();
  private camRoll = 0;
  private smoke: Particles;
  private flame: Particles;
  private prevThr!: Float32Array;
  private sparks: Particles;
  private rainFx: Rain;
  private skids: SkidMarks;
  private clock = new THREE.Clock();
  private raf = 0;
  private disposed = false;
  private paused = false;
  private quality: Quality;
  private camMode = 0;
  private camYaw = 0;
  private camPush = 0;
  private fov = 60;
  private shake = 0;
  private orbit = 0;
  private elapsed = 0;
  private hudT = 0;
  private goT = 0;
  private lights = -1;
  private msgId = 0;
  private resultsT = -1;
  private fxAcc: Float32Array;
  private lastCam = new THREE.Vector3();
  private camVel = new THREE.Vector3();
  private frameEma = 16;
  private slowT = 0;
  private dust = new THREE.Color();
  private demoSteps = 1;

  constructor(container: HTMLElement, cfg: RaceConfig, cb: EngineCallbacks) {
    this.container = container;
    this.cb = cb;
    this.quality = cfg.quality;
    this.track = getTrackData(cfg.trackId);
    const th = this.track.def.theme;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = th.exposure;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.3, 9000);

    this.world = buildWorld(this.scene, this.renderer, this.track, cfg.quality === 2 ? 2048 : 1024);
    this.dust.set(th.runoff).lerp(new THREE.Color(th.ground), 0.4);

    // "#demo" in the URL lets the AI drive the player's car (attract mode / testing)
    const demo = /demo(?:=(\d+))?/.exec(window.location.hash);
    this.sim = new RaceSim({
      track: this.track,
      drivers: buildDrivers(cfg.car, cfg.opponents),
      laps: cfg.laps,
      difficulty: cfg.difficulty,
      weather: cfg.weather,
      playerGrid: Math.round(cfg.opponents * 0.55),
      seed: (Date.now() & 0xfffff) + 1,
      playerAuto: demo ? 0.9 : undefined,
    });
    this.demoSteps = demo ? Math.max(1, Number(demo[1] ?? 1)) : 1;
    for (const r of this.sim.racers) {
      const mesh = buildCar(
        { primary: r.info.color, secondary: r.info.color2, number: r.info.number, team: r.info.team },
        { player: r.isPlayer, textureSize: r.isPlayer && cfg.quality > 0 ? 2048 : 1024 }
      );
      this.scene.add(mesh.group);
      this.cars.push(mesh);
      this.motion.push(new CarBodyMotion());
    }
    this.wheels = new WheelFleet(this.scene, this.cars);
    this.discTemp = new Float32Array(this.cars.length).fill(180);
    this.telemetry = new Telemetry(cfg.laps, this.track.length);
    this.contact = contactShadows(this.scene, this.cars.length);
    this.mirrorRT = new THREE.WebGLRenderTarget(768, 108, { type: THREE.HalfFloatType });
    const rig = this.cars[this.sim.racers.indexOf(this.sim.player)].cockpit;
    if (rig) { rig.mirrors.map = this.mirrorRT.texture; rig.mirrors.color.set(0xffffff); }
    this.fxAcc = new Float32Array(this.sim.racers.length);
    this.prevThr = new Float32Array(this.sim.racers.length);

    this.smoke = new Particles(this.scene, 1000);
    this.sparks = new Particles(this.scene, 260, true);
    this.flame = new Particles(this.scene, 420, true);
    this.rainFx = new Rain(this.scene);
    this.skids = new SkidMarks(this.scene);

    this.input = new InputManager({
      onCamera: () => this.cycleCamera(),
      onReset: () => this.resetCar(),
      onPause: () => this.cb.onPauseRequest(),
    });
    this.camYaw = this.sim.player.heading;
    this.buildComposer();
    this.setQuality(this.quality);
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.onVisibility);
    audio.start();
    this.syncCars(0);
    this.clock.start();
    this.frame();
  }

  // ------------------------------------------------------------ public API
  setPaused(p: boolean) {
    this.paused = p;
    if (p) audio.silence();
  }
  cycleCamera() {
    this.camMode = (this.camMode + 1) % 4;
    audio.click();
  }
  resetCar() {
    if (this.sim.state === "racing" && !this.paused) this.sim.resetRacer(this.sim.player);
  }
  setQuality(q: Quality) {
    this.quality = q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 2 ? 1.5 : q === 1 ? 1.25 : 1));
    this.world.sun.castShadow = q > 0;
    this.world.setDetail(q);
    for (const c of this.cars) { c.paint.clearcoat = q > 0 ? 1 : 0; c.paint.needsUpdate = true; }
    this.resize();
  }

  // ------------------------------------------------------------ setup
  private buildComposer() {
    try {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      const comp = new EffectComposer(this.renderer, rt);
      comp.addPass(new RenderPass(this.scene, this.camera));
      const night = this.track.def.theme.night;
      comp.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), night ? 0.7 : 0.25, 0.7, night ? 0.9 : 1.02));
      this.blurPass = new ShaderPass(SpeedBlurShader);
      comp.addPass(this.blurPass);
      comp.addPass(new OutputPass());
      this.composer = comp;
    } catch {
      this.composer = null;
    }
  }

  private resize = () => {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
  };

  private onVisibility = () => {
    if (document.hidden && !this.paused && this.sim.state !== "finished") this.cb.onPauseRequest();
  };

  private say(text: string, tone: HudMessage["tone"] = "info", sub?: string) {
    this.cb.onMessage({ id: ++this.msgId, text, tone, sub });
  }

  // ------------------------------------------------------------ frame
  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 0.1);
    if (!this.paused) {
      this.elapsed += dt;
      const inp = this.input.poll();
      for (let k = 0; k < this.demoSteps; k++) this.sim.update(dt, inp);
      this.handleEvents();
      this.syncCars(dt);
      this.telemetry.update(this.sim, dt * this.demoSteps);
      this.updateCockpit(dt);
      this.updateFx(dt);
      this.updateAudio();
      if (this.goT > 0) this.goT -= dt;
      if (this.resultsT >= 0) {
        this.resultsT -= dt;
        if (this.resultsT < 0) {
          this.cb.onResults(this.sim.results());
          this.resultsT = this.sim.racers.every((r) => r.finished) ? -1 : 1.5;
        }
      }
    }
    this.updateCamera(this.paused ? 0 : dt);
    this.world.update(this.camera.position, this.paused ? 0 : dt, this.sim.rain, this.sim.wet);
    if (dt > 0) this.camVel.copy(this.camera.position).sub(this.lastCam).divideScalar(Math.max(dt, 0.001));
    this.lastCam.copy(this.camera.position);
    this.rainFx.update(this.camera.position, this.camVel, this.elapsed, this.sim.rain);

    this.renderMirrors();
    const speedN = clamp01(this.sim.player.speed / PHYS.TOP_SPEED);
    if (this.quality === 2 && this.composer && this.blurPass) {
      this.blurPass.uniforms.uStrength.value = this.camMode === 3 ? 0 : speedN * speedN * (this.camMode === 1 ? 0.03 : 0.07);
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // automatic quality step-down on slow machines
    if (!this.paused && this.elapsed > 5) {
      this.frameEma += (raw * 1000 - this.frameEma) * 0.05;
      if (this.frameEma > 38 && this.quality > 0) {
        this.slowT += raw;
        if (this.slowT > 2.5) {
          this.slowT = 0;
          this.frameEma = 16;
          this.setQuality((this.quality - 1) as Quality);
          this.cb.onQuality(this.quality);
        }
      } else this.slowT = 0;
    }

    this.hudT += raw;
    if (this.hudT > 0.05) {
      this.hudT = 0;
      this.cb.onHud(this.snapshot());
    }
  };

  private handleEvents() {
    const sim = this.sim;
    const me = sim.player;
    for (const e of sim.events) {
      switch (e.type) {
        case "count":
          this.lights = (4 - e.n) * 2 - 1;
          this.world.setStartLights(this.lights);
          audio.beep(false);
          break;
        case "go":
          this.lights = -1;
          this.goT = 1.4;
          this.world.setStartLights(0);
          audio.beep(true);
          break;
        case "shift":
          audio.shift(e.up);
          break;
        case "wall": {
          const near = e.r === me || this.near(e.x, e.z, 70);
          if (near) this.burst(e.x, e.r.y + 0.4, e.z, Math.min(14, 3 + e.impact));
          if (e.r === me) {
            audio.collision(Math.min(1, e.impact / 18));
            this.shake = Math.max(this.shake, Math.min(1, e.impact / 12));
          }
          break;
        }
        case "contact": {
          if (this.near(e.x, e.z, 70)) this.burst(e.x, e.a.y + 0.4, e.z, Math.min(10, 2 + e.impact));
          if (e.a === me || e.b === me) {
            audio.collision(Math.min(1, e.impact / 16));
            this.shake = Math.max(this.shake, Math.min(1, e.impact / 12));
          }
          break;
        }
        case "part": {
          for (let i = 0; i < 10; i++) {
            this.smoke.emit(e.r.x, e.r.y + 0.5, e.r.z, (Math.random() - 0.5) * 8, 2 + Math.random() * 4, (Math.random() - 0.5) * 8, 0.6, 0.9, 0.08, 0.08, 0.09);
          }
          if (e.r === me) this.say(e.part === "frontWing" ? "FRONT WING LOST" : "REAR WING LOST", "bad", "Downforce reduced");
          break;
        }
        case "lap":
          if (e.r === me) {
            const left = sim.cfg.laps - me.lapCount;
            this.say(
              e.fastest ? "FASTEST LAP" : e.pb ? "PERSONAL BEST" : `LAP ${me.lapCount} COMPLETE`,
              e.fastest ? "purple" : e.pb ? "good" : "info",
              left === 1 ? `${fmtTime(e.time)}  ·  FINAL LAP` : fmtTime(e.time)
            );
            if (left === 1) audio.chime();
          }
          break;
        case "sector": {
          const d = e.delta;
          this.say(
            `SECTOR ${e.index + 1}  ${e.time.toFixed(3)}`,
            d === null ? "info" : d < 0 ? "good" : "bad",
            d === null ? undefined : `${d < 0 ? "−" : "+"}${Math.abs(d).toFixed(3)}`
          );
          break;
        }
        case "finish":
          if (e.r === me) {
            this.say(e.place === 1 ? "RACE WINNER" : `FINISHED P${e.place}`, e.place <= 3 ? "good" : "info", "Chequered flag");
            audio.chime();
            this.resultsT = 2.4;
          }
          break;
        case "rain":
          this.say("RAIN IS FALLING", "info", "Track grip is dropping");
          break;
        default:
          break;
      }
    }
    sim.events.length = 0;
  }

  private near(x: number, z: number, d: number): boolean {
    const dx = x - this.camera.position.x;
    const dz = z - this.camera.position.z;
    return dx * dx + dz * dz < d * d;
  }

  private burst(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.sparks.emit(x, y, z, (Math.random() - 0.5) * 14, 2 + Math.random() * 6, (Math.random() - 0.5) * 14, 0.05 + Math.random() * 0.05, 1, 2.4, 1.1, 0.3);
    }
    this.smoke.emit(x, y, z, 0, 1.5, 0, 1.2, 0.8, 0.7, 0.7, 0.7);
  }

  private syncCars(dt: number) {
    const sim = this.sim;
    const blink = Math.sin(this.elapsed * 14) > 0;
    sim.racers.forEach((r, i) => {
      const m = this.cars[i];
      m.group.position.set(r.x, r.y, r.z);
      m.group.rotation.set(-r.pitch, r.heading, 0);
      this.motion[i].update(r, m, dt, this.elapsed);
      // carbon discs heat with braking energy and cool in the airflow
      const heat = r.brake * r.speed * 9.5;
      this.discTemp[i] += (heat - (this.discTemp[i] - 160) * (0.22 + r.speed * 0.006)) * dt;
      this.discTemp[i] = clamp(this.discTemp[i], 120, 1050);
      const spin = (r.vf * dt) / WHEEL_R + (r.wheelspin > 0 ? r.wheelspin * 40 * dt : 0);
      const front = r.lockup > 0 ? 0.15 : 1;
      m.wheels[0].rotation.x += ((r.vf * dt) / WHEEL_R) * front;
      m.wheels[1].rotation.x += ((r.vf * dt) / WHEEL_R) * front;
      m.wheels[2].rotation.x += spin;
      m.wheels[3].rotation.x += spin;
      const vis = r.steer * Math.min(PHYS.MAX_STEER, steerLimit(r.speed, lateralGrip(r.speed, 1, 1, 1)) * 2.4);
      m.frontPivots[0].rotation.y = vis;
      m.frontPivots[1].rotation.y = vis;
      if (m.cockpit) {
        const w = m.cockpit.wheel.rotation;
        w.z += (clamp(-vis * 1.6 - r.steer * 0.3, -0.95, 0.95) - w.z) * (dt > 0 ? 1 - Math.exp(-14 * dt) : 1);
        m.cockpit.poseArms();
      }
      // rear-wing flap opens on the straights (visual only, the physics model is untouched)
      const open = r.isPlayer ? this.telemetry.data.drs === "OPEN" : r.draft > 0.3 && r.throttle > 0.9 && r.speed > 62 && Math.abs(this.track.curvAt(r.s + 90)) < 0.002;
      m.drsFlap.rotation.x += ((open ? 0.38 : 0) - m.drsFlap.rotation.x) * Math.min(1, 9 * dt);
      m.frontWing.visible = r.frontWing;
      m.rearWing.visible = r.rearWing;
      m.rainLight.material = r.brake > 0.15 || (sim.wet > 0.3 && blink) ? RAIN_BRIGHT : RAIN_DIM;
      M4.makeRotationFromEuler(m.group.rotation).setPosition(r.x, r.y + 0.018, r.z);
      this.contact.setMatrixAt(i, M4);
    });
    this.contact.instanceMatrix.needsUpdate = true;
    this.wheels.sync(this.discTemp);
  }

  /** wheel display, shift LEDs */
  private updateCockpit(dt: number) {
    const p = this.sim.player;
    const rig = this.cars[this.sim.racers.indexOf(p)].cockpit;
    this.displayT -= dt;
    if (!rig || this.camMode !== 1 || this.displayT > 0) return;
    this.displayT = 0.06;
    const lit = p.rpm > 0.965 && Math.sin(this.elapsed * 50) < 0 ? 0 : Math.round(clamp01((p.rpm - 0.6) / 0.37) * 15);
    for (let i = 0; i < 15; i++) {
      if (i >= lit) this.ledColor.setRGB(0.03, 0.03, 0.035);
      else if (i < 5) this.ledColor.setRGB(0.1, 3, 0.4);
      else if (i < 10) this.ledColor.setRGB(3.4, 0.12, 0.08);
      else this.ledColor.setRGB(0.3, 0.45, 4);
      rig.leds.setColorAt(i, this.ledColor);
    }
    if (rig.leds.instanceColor) rig.leds.instanceColor.needsUpdate = true;
    const t = this.telemetry.data;
    const lt = p.lapCount >= 0 && !p.finished ? this.sim.time - p.lapStart : 0;
    rig.drawDisplay({
      gear: p.gear < 0 ? "R" : p.speed < 0.6 && p.throttle === 0 ? "N" : String(p.gear),
      speed: Math.round(p.speed * 3.6), rpm: p.rpm, battery: t.battery,
      lap: `${clamp(p.lapCount + 1, 1, this.sim.cfg.laps)}/${this.sim.cfg.laps}`,
      time: `${Math.floor(lt / 60)}:${(lt % 60).toFixed(1).padStart(4, "0")}`, drs: t.drs === "OPEN", delta: "",
    });
  }

  /** live rear view for the mirrors: cockpit camera only, every other frame */
  private renderMirrors() {
    this.frameNo++;
    if (this.camMode !== 1 || this.sim.state === "finished" || this.quality === 0 || this.frameNo % 2) return;
    const p = this.sim.player;
    const sh = Math.sin(p.heading), ch = Math.cos(p.heading);
    this.mirrorCam.position.set(p.x - sh * 0.7, p.y + 1.16, p.z - ch * 0.7);
    this.mirrorCam.lookAt(p.x - sh * 20, p.y + 0.35 - Math.sin(p.pitch) * 20, p.z - ch * 20);
    const shadows = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setRenderTarget(this.mirrorRT);
    this.renderer.render(this.scene, this.mirrorCam);
    this.renderer.setRenderTarget(null);
    this.renderer.shadowMap.autoUpdate = shadows;
  }

  /** backfire: a short crackle of flame out of the exhaust, plus a pop on the player's car */
  private backfire(x: number, y: number, z: number, sh: number, ch: number, isPlayer: boolean) {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) {
      const s = 3 + Math.random() * 4;
      this.flame.emit(x + (Math.random() - 0.5) * 0.06, y + (Math.random() - 0.5) * 0.04, z + (Math.random() - 0.5) * 0.06,
        -sh * s, 0.4 + Math.random() * 0.8, -ch * s, 0.3 + Math.random() * 0.3, 0.14 + Math.random() * 0.1, 3.4, 1.4, 0.35);
    }
    this.flame.emit(x, y, z, 0, 0, 0, 0.7, 0.07, 3.6, 1.8, 0.5);
    if (isPlayer) audio.backfire();
  }

  private updateFx(dt: number) {
    const sim = this.sim;
    const wet = sim.wet;
    const lum = this.track.def.theme.night ? 0.4 : 1;
    sim.racers.forEach((r, i) => {
      const sh = Math.sin(r.heading), ch = Math.cos(r.heading);
      const v = r.speed;
      const sliding = r.slip > 2.4 || r.lockup > 0 || (r.handbrake && v > 6);
      for (let w = 0; w < 2; w++) {
        const sx = w === 0 ? -0.8 : 0.8;
        this.skids.mark(i * 2 + w, sliding && r.off < 0.3 && wet < 0.5, r.x - sh * 1.55 + ch * sx, r.y, r.z - ch * 1.55 - sh * sx, ch, -sh);
      }
      // exhaust exit, just behind the rear wing (cosmetic only)
      const ex = r.x - sh * 2.55, ey = r.y + 0.55, ez = r.z - ch * 2.55;
      // lift-off at high revs = backfire (one-frame event, so checked before the throttle gate)
      const lift = this.prevThr[i] - r.throttle;
      this.prevThr[i] = r.throttle;
      if (lift > 0.5 && r.rpm > 0.55 && v > 30 && this.near(r.x, r.z, 200)) this.backfire(ex, ey, ez, sh, ch, r.isPlayer);
      if (!this.near(r.x, r.z, 160)) return;
      this.fxAcc[i] += dt;
      const bx = r.x - sh * 1.9, bz = r.z - ch * 1.9, by = r.y + 0.25;
      const j = () => (Math.random() - 0.5) * 1.6;
      if (this.fxAcc[i] < 0.028) return;
      this.fxAcc[i] = 0;
      if (r.wheelspin > 0.9 && v < 10 && !sliding) {
        this.smoke.emit(bx + j() * 0.4, by - 0.1, bz + j() * 0.4, j() * 0.6, 0.45, j() * 0.6, 0.3, 0.38, 0.86, 0.86, 0.86);
      } else if (sliding && v > 7) {
        this.smoke.emit(bx + j(), by, bz + j(), j(), 1 + Math.random(), j(), 0.9, 1, 0.86 * lum, 0.86 * lum, 0.87 * lum);
        this.smoke.emit(bx + j(), by, bz + j(), j(), 1 + Math.random(), j(), 0.9, 1, 0.86 * lum, 0.86 * lum, 0.87 * lum);
      } else if (r.off > 0.3 && v > 6) {
        this.smoke.emit(bx + j(), by, bz + j(), j(), 1.2, j(), 1.3, 0.9, this.dust.r, this.dust.g, this.dust.b);
      } else if (wet > 0.25 && v > 16) {
        this.smoke.emit(bx + j(), by + 0.2, bz + j(), r.vx * 0.25 + j(), 2.4, r.vz * 0.25 + j(), 1.0 + v * 0.014, wet * 0.36, 0.78 * lum, 0.83 * lum, 0.9 * lum);
      }
      // sustained exhaust flame: only under full throttle at high revs, sparse and short
      if (r.throttle > 0.9 && r.rpm > 0.8 && v > 25 && Math.random() < 0.45) {
        this.flame.emit(ex + j() * 0.03, ey + j() * 0.02, ez + j() * 0.03, -sh * v * 0.12, j() * 0.2, -ch * v * 0.12, 0.2 + Math.random() * 0.12, 0.13, 3.0, 1.2, 0.3);
      }
      if (r.damage >= 95 && Math.random() < 0.28) {
        this.smoke.emit(
          r.x - sh * 1.6, r.y + 0.65, r.z - ch * 1.6,
          -sh * 2.2 + j() * 0.4, 0.85, -ch * 2.2 + j() * 0.4,
          0.34, 0.55, 0.22, 0.22, 0.24
        );
      }
      // skid-block sparks at very high speed
      if (v > 78 && wet < 0.3 && Math.random() < 0.10) {
        for (let k = 0; k < 4; k++) this.sparks.emit(r.x - sh * 2.3 + j() * 0.3, r.y + 0.06, r.z - ch * 2.3 + j() * 0.3, r.vx * 0.55 + j() * 1.5, 0.8 + Math.random() * 2.2, r.vz * 0.55 + j() * 1.5, 0.035, 0.7, 2.6, 1.3, 0.4);
      }
      if (r.wallT > 0 && v > 10) {
        this.sparks.emit(r.x + j(), r.y + 0.3, r.z + j(), j() * 4, 2 + Math.random() * 3, j() * 4, 0.06, 0.8, 2.4, 1.1, 0.3);
      }
    });
    this.smoke.update(dt, -0.4, 2.6, 1.15);
    this.sparks.update(dt, 14, 0, 2.2);
    this.flame.update(dt, -1.2, 1.4, 4.2);
  }

  private updateAudio() {
    const sim = this.sim;
    const p = sim.player;
    let best = 1e9;
    let rival: Racer | null = null;
    for (const r of sim.racers) {
      if (r === p) continue;
      const d = (r.x - p.x) ** 2 + (r.y - p.y) ** 2 + (r.z - p.z) ** 2;
      if (d < best) { best = d; rival = r; }
    }
    const v = p.speed;
    let screech = clamp01((p.slip - 1.5) / 5) + p.lockup * 0.6 + (p.handbrake && v > 6 ? 0.5 : 0) + (p.wheelspin > 0.5 ? 0.3 : 0);
    if (p.off > 0.4) screech = 0;
    screech *= 1 - 0.5 * sim.wet;
    audio.update({
      rpm: p.rpm,
      throttle: p.throttle,
      speed: clamp01(v / PHYS.TOP_SPEED),
      screech,
      curb: p.onCurb && v > 8,
      offroad: p.off,
      rain: sim.rain,
      rivalRpm: rival ? rival.rpm : 0,
      rivalGain: rival ? clamp01(1 - Math.sqrt(best) / 45) : 0,
      crowd: clamp01(1 - Math.min(p.s, sim.L - p.s) / 280),
    });
  }

  private updateCamera(dt: number) {
    const sim = this.sim;
    const p = sim.player;
    const cam = this.camera;
    const sh = Math.sin(p.heading), ch = Math.cos(p.heading);
    const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
    const speedN = clamp01(p.speed / PHYS.TOP_SPEED);
    if (dt > 0) {
      this.camYaw += wrapAngle(p.heading - this.camYaw) * (1 - Math.exp(-7 * dt));
      const push = p.brake > 0.2 ? -0.55 : p.throttle * 0.45 * (1 - speedN);
      this.camPush += (push - this.camPush) * (1 - Math.exp(-3 * dt));
      this.shake *= Math.exp(-5 * dt);
      if (sim.state === "finished") this.orbit += dt;
    }
    const near = this.camMode === 1 && sim.state !== "finished" ? 0.06 : 0.3;
    if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    let fovT = 60;
    let mode = this.camMode;
    if (sim.state === "finished") mode = 4;
    cam.up.set(0, 1, 0);
    const me = this.cars[sim.racers.indexOf(p)];
    for (const part of me.cockpitHide) part.visible = mode !== 1;

    if (mode === 0) {
      const intro = sim.state === "countdown" ? clamp01((sim.countdown - 2.6) / 2) : 0;
      const e = intro * intro;
      const yaw = this.camYaw + e * 2.3;
      const dist = 7.4 + speedN * 1.4 + this.camPush + e * 5;
      cam.position.set(p.x - Math.sin(yaw) * dist, p.y + 2.5 + e * 1.5, p.z - Math.cos(yaw) * dist);
      cam.lookAt(p.x + sh * 5, p.y + 1.0, p.z + ch * 5);
      fovT = 58 + speedN * 14;
    } else if (mode === 1) {
      const mo = this.motion[sim.racers.indexOf(p)];
      const rx = ch, rz = -sh; // car's left
      const lean = clamp(p.latG * 0.0011, -0.045, 0.045);
      const fwd = 0.1 + clamp(-mo.ax * 0.0011, -0.02, 0.035);
      cam.position.set(p.x + sh * fwd - rx * lean, p.y + 0.865 + mo.heave * 1.4, p.z + ch * fwd - rz * lean);
      const look = p.steer * 0.07;
      const lx = Math.sin(p.heading + look), lz = Math.cos(p.heading + look);
      cam.lookAt(cam.position.x + lx * cp * 20, cam.position.y + sp * 20 - 3.7 - mo.pitch * 9, cam.position.z + lz * cp * 20);
      this.camRoll = clamp(p.latG * 0.0009, -0.035, 0.035);
      cam.rotateZ(-this.camRoll);
      fovT = 66 + speedN * 8;
    } else if (mode === 2) {
      cam.position.set(p.x + sh * 3.75, p.y + 0.48 + sp * 3.75, p.z + ch * 3.75);
      cam.lookAt(cam.position.x + sh * cp * 20, cam.position.y + sp * 20 - 0.3, cam.position.z + ch * cp * 20);
      fovT = 74 + speedN * 10;
    } else if (mode === 3) {
      const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
      cam.up.set(fx, 0, fz);
      cam.position.set(p.x + fx * 7, p.y + 52, p.z + fz * 7);
      cam.lookAt(p.x + fx * 7, p.y, p.z + fz * 7);
      fovT = 50;
    } else {
      const yaw = this.camYaw + 2.6 + this.orbit * 0.35;
      cam.position.set(p.x - Math.sin(yaw) * 9, p.y + 2.6, p.z - Math.cos(yaw) * 9);
      cam.lookAt(p.x, p.y + 0.7, p.z);
      fovT = 52;
    }

    // shake: impacts, kerbs, rough ground, high speed buzz
    let s = this.shake * 0.35;
    if (mode < 3 && dt > 0) {
      if (p.onCurb && p.speed > 10) s += 0.02;
      s += p.off * 0.035 * clamp01(p.speed / 30);
      s += speedN * speedN * (mode === 1 ? 0.0035 : 0.006);
      if (mode === 1) s *= 0.55;
    }
    if (s > 0.0005) {
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
    }

    if (Math.abs(fovT - this.fov) > 0.02) {
      this.fov += (fovT - this.fov) * (dt > 0 ? 1 - Math.exp(-4 * dt) : 1);
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
      const h = this.renderer.domElement.height;
      this.smoke.setViewport(h, this.fov);
      this.sparks.setViewport(h, this.fov);
      this.flame.setViewport(h, this.fov);
    }

    // shadow frustum follows the player
    this.world.sun.target.position.set(p.x, p.y, p.z);
    this.world.sun.position.set(p.x, p.y, p.z).addScaledVector(this.world.sunDir, 260);
  }

  private snapshot(): HUDData {
    const sim = this.sim;
    const p = sim.player;
    const order = sim.order;
    const idx = order.indexOf(p);
    // timing tower: top three plus the cars around the player
    const show = new Set<number>([0, 1, 2]);
    for (let k = idx - 2; k <= idx + 2; k++) if (k >= 0 && k < order.length) show.add(k);
    const tower: TowerRow[] = [...show].sort((a, b) => a - b).slice(0, 8).map((k) => ({
      pos: k + 1,
      code: order[k].info.code,
      color: order[k].info.color,
      gap: sim.gapToLeader(order[k]),
      isPlayer: order[k] === p,
    }));
    const dots = sim.racers.filter((r) => r !== p).map((r) => ({ x: r.x, z: r.z, color: r.info.color, me: false }));
    dots.push({ x: p.x, z: p.z, color: 0xffffff, me: true });
    return {
      tel: { ...this.telemetry.data },
      speed: Math.round(p.speed * 3.6),
      gear: p.gear,
      rpm: p.rpm,
      throttle: p.throttle,
      brake: p.brake,
      lap: clamp(p.lapCount + 1, 1, sim.cfg.laps),
      totalLaps: sim.cfg.laps,
      position: p.position,
      totalCars: sim.racers.length,
      lapTime: p.lapCount >= 0 && !p.finished ? sim.time - p.lapStart : 0,
      lastLap: p.lastLap,
      bestLap: p.bestLap,
      raceTime: sim.time,
      damage: Math.round(p.damage),
      frontWing: p.frontWing,
      rearWing: p.rearWing,
      wrongWay: p.wrongWayT > 1,
      offTrack: p.off > 0.5,
      draft: p.draft > 0.35 && p.speed > 40,
      rain: sim.rain,
      camera: this.camMode,
      lights: sim.state === "countdown" ? Math.max(this.lights, 0) : -1,
      go: this.goT > 0,
      finished: sim.state === "finished",
      tower,
      dots,
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.input.dispose();
    audio.silence();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !mesh.geometry.userData.shared) mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) {
        if (m.userData.shared) continue;
        const sm = m as THREE.MeshStandardMaterial;
        sm.map?.dispose();
        sm.emissiveMap?.dispose();
        m.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.composer?.dispose();
    this.mirrorRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) this.container.removeChild(this.renderer.domElement);
  }
}
