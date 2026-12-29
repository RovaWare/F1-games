import { useEffect, useRef } from "react";
import * as THREE from "three";
import { buildCar, type CarLook } from "../game/carFactory";

export type ShowView = "orbit" | "front" | "side" | "rear" | "cockpit";
interface Props extends CarLook { className?: string; view?: ShowView }

const VIEWS: Record<Exclude<ShowView, "orbit">, { yaw: number; pitch: number; zoom: number; y: number }> = {
  front: { yaw: 0.42, pitch: 0.15, zoom: 0.82, y: 0.44 },
  side: { yaw: Math.PI / 2, pitch: 0.14, zoom: 0.96, y: 0.42 },
  rear: { yaw: Math.PI - 0.45, pitch: 0.2, zoom: 0.84, y: 0.48 },
  cockpit: { yaw: 0.75, pitch: 0.5, zoom: 0.44, y: 0.72 },
};

function teamAccent(look: CarLook): number {
  const score = (hex: number) => {
    const hsl = { h: 0, s: 0, l: 0 };
    new THREE.Color(hex).getHSL(hsl);
    return hsl.s * (1 - Math.abs(hsl.l - 0.52) * 1.45);
  };
  return score(look.secondary) > score(look.primary) + 0.12 ? look.secondary : look.primary;
}

/** soft-box photo studio used only for reflections */
function studio(): THREE.Scene {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: 0x07080a, side: THREE.BackSide }));
  room.position.y = 5;
  s.add(room);
  const light = (w: number, h: number, x: number, y: number, z: number, k: number, tint = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0.5, 0);
    s.add(m);
  };
  light(3, 16, 0, 9, 0.01, 9);
  light(1.2, 16, -5, 8, 0, 7);
  light(1.2, 16, 5, 8, 0, 7);
  light(9, 1.6, 0, 3, 13, 5);
  light(9, 1.6, 0, 3, -13, 4, 0xffd8d0);
  light(1.2, 5, -13, 3, 5, 5);
  light(1.2, 5, 13, 3, -5, 6, 0xff5040);
  return s;
}

/** Studio presentation of a car: eased orbit camera, drag to rotate, mirror floor. */
export default function CarShowcase({ primary, secondary, number, team, className, view = "orbit" }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ setCar: (l: CarLook) => void; setView: (v: ShowView) => void } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.cssText = "display:block;cursor:grab;touch-action:pan-y";
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromScene(studio(), 0.01, 0.1, 60).texture;
    scene.environment = env;
    pm.dispose();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(3, 8, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.normalBias = 0.02;
    key.shadow.camera.left = -4; key.shadow.camera.right = 4; key.shadow.camera.top = 4; key.shadow.camera.bottom = -4;
    const rim = new THREE.DirectionalLight(0xcfe0ff, 1.15);
    rim.position.set(-4.5, 4, -5.5);
    scene.add(key, rim);

    // glossy turntable disc over a mirrored copy of the car, fading smoothly to transparent before canvas edges
    const fade = document.createElement("canvas");
    fade.width = fade.height = 512;
    const fg = fade.getContext("2d")!;
    const gr = fg.createRadialGradient(256, 256, 18, 256, 256, 256);
    gr.addColorStop(0, "rgba(18,20,27,0.58)");
    gr.addColorStop(0.55, "rgba(11,12,16,0.78)");
    gr.addColorStop(0.85, "rgba(10,11,14,0.26)");
    gr.addColorStop(1, "rgba(10,11,14,0)");
    fg.fillStyle = gr;
    fg.fillRect(0, 0, 512, 512);
    // subtle turntable calibration ticks around the perimeter inside the ring
    fg.save();
    fg.translate(256, 256);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const major = i % 6 === 0;
      fg.strokeStyle = major ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.08)";
      fg.lineWidth = major ? 2 : 1;
      fg.beginPath();
      fg.moveTo(Math.cos(a) * (major ? 196 : 202), Math.sin(a) * (major ? 196 : 202));
      fg.lineTo(Math.cos(a) * 212, Math.sin(a) * 212);
      fg.stroke();
    }
    fg.restore();
    const ft = new THREE.CanvasTexture(fade);
    ft.colorSpace = THREE.SRGBColorSpace;
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(3.55, 96),
      new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false })
    );
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(3.55, 96), new THREE.ShadowMaterial({ opacity: 0.55 }));
    for (const f of [floor, shadow]) { f.rotation.x = -Math.PI / 2; scene.add(f); }
    shadow.position.y = 0.002;
    shadow.receiveShadow = true;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.0, 3.035, 128),
      new THREE.MeshBasicMaterial({ color: 0xe10600, transparent: true, opacity: 0.9, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    const innerRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.48, depthWrite: false });
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(2.66, 2.678, 128), innerRingMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.003;
    scene.add(ring, innerRing);

    let car: THREE.Group | null = null;
    let mirror: THREE.Object3D | null = null;
    const drop = () => {
      if (!car) return;
      scene.remove(car);
      if (mirror) scene.remove(mirror);
      const seen = new Set<THREE.Material>();
      car.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
        const mt = m.material as THREE.MeshPhysicalMaterial | undefined;
        if (mt?.isMeshPhysicalMaterial && !seen.has(mt)) { seen.add(mt); mt.map?.dispose(); mt.dispose(); }
      });
    };
    let intro = 0;
    const setCar = (l: CarLook) => {
      drop();
      const accent = teamAccent(l);
      innerRingMat.color.setHex(accent);
      rim.color.setHex(accent).lerp(new THREE.Color(0xdbe8ff), 0.55);
      car = buildCar(l, { player: true, standaloneWheels: true, textureSize: 2048 }).group;
      car.position.z = -0.3;
      mirror = car.clone(true);
      mirror.scale.y = -1;
      mirror.position.y = -0.004;
      mirror.traverse((o) => { o.castShadow = o.receiveShadow = false; });
      scene.add(car, mirror);
      intro = 1;
    };

    // eased spherical camera
    const cur = { yaw: 2.1, pitch: 0.28, zoom: 1.24, y: 0.42 };
    const goal = { yaw: 0.72, pitch: 0.21, zoom: 1.02, y: 0.36 };
    let mode: ShowView = "orbit";
    let idle = 0;
    const setView = (v: ShowView) => {
      mode = v;
      idle = 0;
      const t = v === "orbit" ? { yaw: goal.yaw, pitch: 0.21, zoom: 1.02, y: 0.36 } : VIEWS[v];
      // take the short way round
      const d = Math.atan2(Math.sin(t.yaw - cur.yaw), Math.cos(t.yaw - cur.yaw));
      Object.assign(goal, t, { yaw: cur.yaw + d });
    };
    api.current = { setCar, setView };
    setCar({ primary, secondary, number, team });
    setView(view);

    let drag: { x: number; y: number } | null = null;
    const cv = renderer.domElement;
    const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); cv.style.cursor = "grabbing"; };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      goal.yaw -= (e.clientX - drag.x) * 0.008;
      goal.pitch = Math.min(1.2, Math.max(0.04, goal.pitch + (e.clientY - drag.y) * 0.005));
      drag = { x: e.clientX, y: e.clientY };
      idle = 2.5;
    };
    const up = () => { drag = null; cv.style.cursor = "grab"; };
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);

    const resize = () => {
      const w = el.clientWidth || 1, h = el.clientHeight || 1;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let raf = 0;
    let last = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (idle > 0) idle -= dt;
      else if (mode === "orbit" && !drag) goal.yaw += dt * 0.32;
      const k = 1 - Math.exp(-3.2 * dt);
      cur.yaw += (goal.yaw - cur.yaw) * k;
      cur.pitch += (goal.pitch - cur.pitch) * k;
      cur.zoom += (goal.zoom - cur.zoom) * k;
      cur.y += (goal.y - cur.y) * k;
      intro *= Math.exp(-3 * dt);
      const dist = Math.max(9.8, 9.8 * (1.5 / Math.max(camera.aspect, 0.52))) * cur.zoom * (1 + intro * 0.12);
      camera.position.set(Math.sin(cur.yaw) * Math.cos(cur.pitch) * dist, cur.y + Math.sin(cur.pitch) * dist, Math.cos(cur.yaw) * Math.cos(cur.pitch) * dist);
      camera.lookAt(0, cur.y, 0);
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      api.current = null;
      drop();
      env.dispose();
      renderer.dispose();
      if (cv.parentElement === el) el.removeChild(cv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    api.current?.setCar({ primary, secondary, number, team });
  }, [primary, secondary, number, team]);
  useEffect(() => { api.current?.setView(view); }, [view]);

  return <div ref={host} className={className} />;
}
