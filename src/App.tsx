import { useCallback, useEffect, useMemo, useState } from "react";
import CarShowcase, { type ShowView } from "./components/CarShowcase";
import RovaLogo from "./components/RovaLogo";
import RaceScreen from "./components/RaceScreen";
import TrackMap from "./components/TrackMap";
import { CARS, carStats, measureCar, type CarDef } from "./game/data";
import { TRACKS, getTrackData, type TrackDef } from "./game/tracks";
import { audio } from "./game/audio";
import type { Quality } from "./game/engine";
import type { Weather } from "./game/sim";
import { fmtTime, hex } from "./utils/format";

type Screen = "menu" | "car" | "track" | "race";

interface Settings {
  carId: string;
  trackId: string;
  laps: number;
  opponents: number;
  difficulty: 0 | 1 | 2;
  weather: Weather;
  quality: Quality;
  muted: boolean;
}

const DEFAULTS: Settings = { carId: "redbull", trackId: "silverstone", laps: 3, opponents: 11, difficulty: 0, weather: "dry", quality: 2, muted: false };

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

const btn = "group relative inline-flex -skew-x-[12deg] items-center justify-center border border-white/20 bg-white/[0.04] px-6 py-3 font-display text-xs font-bold tracking-[0.2em] text-white/85 transition hover:border-red-500 hover:bg-red-600/15 hover:text-white active:translate-y-px";
const btnPrimary = "btn-sheen pulse-glow group relative inline-flex -skew-x-[12deg] items-center justify-center overflow-hidden bg-red-600 px-8 py-3.5 font-display text-sm font-black tracking-[0.24em] text-white transition hover:bg-red-500 active:translate-y-px";
const DIFF_LABELS = ["ROOKIE", "PRO", "ELITE"] as const;
const WEATHER_LABELS: Record<Weather, string> = { dry: "CLEAR", rain: "RAIN", dynamic: "DYNAMIC" };
const SHOW_VIEWS: ShowView[] = ["orbit", "front", "side", "rear", "cockpit"];
const CAR_ARCHETYPE: Record<string, string> = {
  redbull: "ALL-ROUNDER",
  ferrari: "LATE BRAKER",
  mclaren: "MAX DOWNFORCE",
  mercedes: "POWER UNIT",
  aston: "TYRE SAVER",
  alpine: "LOW-DRAG AERO",
};
const DIFF_COLORS: Record<string, string> = {
  Easy: "text-emerald-300 bg-emerald-500/15 border border-emerald-400/30",
  Medium: "text-amber-300 bg-amber-500/15 border border-amber-400/30",
  Hard: "text-orange-300 bg-orange-500/15 border border-orange-400/30",
  Expert: "text-red-300 bg-red-500/15 border border-red-400/30",
};

function teamGlowHex(car: CarDef): string {
  const lum = (n: number) => ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
  const p = lum(car.primary), s = lum(car.secondary);
  return hex(p < 48 && s > 60 && s < 245 ? car.secondary : car.primary);
}

function HudCorners({ accent = false }: { accent?: boolean }) {
  const c = accent ? "border-red-500/80" : "border-white/25";
  return (
    <>
      <span aria-hidden className={`pointer-events-none absolute left-0 top-0 h-2.5 w-2.5 border-l-2 border-t-2 ${c}`} />
      <span aria-hidden className={`pointer-events-none absolute right-0 top-0 h-2.5 w-2.5 border-r-2 border-t-2 ${c}`} />
      <span aria-hidden className={`pointer-events-none absolute bottom-0 left-0 h-2.5 w-2.5 border-b-2 border-l-2 ${c}`} />
      <span aria-hidden className={`pointer-events-none absolute bottom-0 right-0 h-2.5 w-2.5 border-b-2 border-r-2 ${c}`} />
    </>
  );
}

function StartLights({ count = 5 }: { count?: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <span key={i} className="h-2 w-2 rounded-full bg-red-600 shadow-[0_0_8px_rgba(225,6,0,0.85)]" />
      ))}
    </div>
  );
}

function LedMeter({ label, value }: { label: string; value: number }) {
  const segs = 14;
  const lit = Math.round((value / 100) * segs);
  return (
    <div className="grid grid-cols-[98px_1fr_30px] items-center gap-2.5 text-xs">
      <span className="font-display text-[11px] font-bold tracking-[0.12em] text-white/60">{label}</span>
      <div className="flex gap-1">
        {Array.from({ length: segs }).map((_, i) => {
          const on = i < lit;
          const hot = i >= 10;
          return (
            <span
              key={i}
              className={`h-2.5 flex-1 -skew-x-[16deg] transition-colors duration-300 ${
                on
                  ? hot
                    ? "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.65)]"
                    : "bg-white/90"
                  : "bg-white/[0.08]"
              }`}
            />
          );
        })}
      </div>
      <span className="text-right font-display text-sm font-black tabular-nums text-white">{value}</span>
    </div>
  );
}

function Segmented<T extends string | number>({ label, options, value, onChange }: { label: string; options: { v: T; t: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold tracking-[0.22em] text-white/50">
        <span>{label}</span>
        <span className="h-px flex-1 ml-2 bg-white/10" />
      </div>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button
            key={String(o.v)}
            onClick={() => { audio.click(); onChange(o.v); }}
            aria-pressed={value === o.v}
            className={`rounded-sm py-2 font-display text-[11px] font-bold tracking-wider transition ${
              value === o.v
                ? "bg-red-600 text-white shadow-[0_0_14px_rgba(225,6,0,0.4)] ring-1 ring-red-400/40"
                : "border border-white/12 bg-black/30 text-white/60 hover:border-white/35 hover:text-white"
            }`}
          >
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

function LiveryBar({ car, className = "h-full w-1.5" }: { car: CarDef; className?: string }) {
  return (
    <span className={`flex shrink-0 flex-col overflow-hidden rounded-[2px] ${className}`} aria-hidden>
      <span className="flex-1" style={{ background: hex(car.primary) }} />
      <span className="h-[38%]" style={{ background: hex(car.secondary) }} />
    </span>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [s, setS] = useState<Settings>(() => load("apex-settings", DEFAULTS));
  const [best, setBest] = useState<Record<string, number>>(() => load("apex-best", {}));
  const [raceKey, setRaceKey] = useState(0);
  const [help, setHelp] = useState(false);
  const [view, setView] = useState<ShowView>("orbit");
  const [confirmReset, setConfirmReset] = useState(false);

  const update = useCallback((patch: Partial<Settings>) => {
    setS((prev) => {
      const next = { ...prev, ...patch };
      save("apex-settings", next);
      return next;
    });
  }, []);

  const car = CARS.find((c) => c.id === s.carId) ?? CARS[0];
  const track = TRACKS.find((t) => t.id === s.trackId) ?? TRACKS[0];
  const trackInfo = useMemo(
    () => Object.fromEntries(TRACKS.map((t) => {
      const d = getTrackData(t.id);
      return [t.id, { km: d.length / 1000, corners: t.realCorners }];
    })),
    []
  );
  const stats = useMemo(() => ({ ...carStats(car.spec), ...measureCar(car.spec) }), [car]);
  const recordedCount = useMemo(() => TRACKS.filter((t) => (best[t.id] ?? 0) > 0).length, [best]);
  const activeBest = best[track.id] ?? 0;
  const glowColor = teamGlowHex(car);

  useEffect(() => {
    if (!help) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setHelp(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help]);

  useEffect(() => {
    if (screen !== "car" || help) return;
    const onKey = (e: KeyboardEvent) => {
      const idx = CARS.findIndex((c) => c.id === s.carId);
      if (e.key === "ArrowLeft") {
        audio.start(); audio.click();
        update({ carId: CARS[(idx - 1 + CARS.length) % CARS.length].id });
      } else if (e.key === "ArrowRight") {
        audio.start(); audio.click();
        update({ carId: CARS[(idx + 1) % CARS.length].id });
      } else if (e.key >= "1" && e.key <= "5") {
        audio.click();
        setView(SHOW_VIEWS[Number(e.key) - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, help, s.carId, update]);

  useEffect(() => {
    if (!confirmReset) return;
    const t = setTimeout(() => setConfirmReset(false), 3000);
    return () => clearTimeout(t);
  }, [confirmReset]);

  const go = (to: Screen) => { audio.start(); audio.click(); setScreen(to); };
  const selectTrack = (nextTrack: TrackDef) => {
    audio.start();
    audio.click();
    const isFullGp = s.laps === track.realLaps;
    update(isFullGp ? { trackId: nextTrack.id, laps: nextTrack.realLaps } : { trackId: nextTrack.id });
  };
  const startRace = () => {
    audio.start();
    audio.setMuted(s.muted);
    audio.chime();
    setRaceKey((k) => k + 1);
    setScreen("race");
  };
  const resetBests = () => {
    audio.click();
    if (!confirmReset) { setConfirmReset(true); return; }
    setBest({});
    save("apex-best", {});
    setConfirmReset(false);
  };
  const onBestLap = useCallback((trackId: string, time: number) => {
    setBest((prev) => {
      if (prev[trackId] && prev[trackId] <= time) return prev;
      const next = { ...prev, [trackId]: time };
      save("apex-best", next);
      return next;
    });
  }, []);

  if (screen === "race") {
    return (
      <RaceScreen
        key={raceKey}
        config={{ trackId: track.id, car, opponents: s.opponents, laps: s.laps, difficulty: s.difficulty, weather: s.weather }}
        quality={s.quality}
        muted={s.muted}
        onQuality={(q) => update({ quality: q })}
        onMuted={(m) => update({ muted: m })}
        onRestart={() => setRaceKey((k) => k + 1)}
        onExit={() => setScreen("menu")}
        onBestLap={onBestLap}
      />
    );
  }

  const navItems: { id: Exclude<Screen, "race">; label: string }[] = [
    { id: "menu", label: "PADDOCK" },
    { id: "car", label: "GARAGE" },
    { id: "track", label: "CIRCUITS" },
  ];

  return (
    <div className="carbon relative flex h-full w-full flex-col overflow-y-auto overflow-x-hidden text-white">
      {/* Motorsport Studio Atmosphere */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="tech-grid absolute inset-0 opacity-65 [mask-image:radial-gradient(ellipse_at_60%_45%,black_25%,transparent_80%)]" />
        <div className="streak absolute top-[24%] h-px w-[30rem] bg-gradient-to-r from-transparent via-red-600/35 to-transparent" />
        <div className="streak absolute top-[72%] h-px w-[34rem] bg-gradient-to-r from-transparent via-white/10 to-transparent" style={{ animationDelay: "1.6s" }} />
        <div className="absolute -right-32 top-[15%] h-[36rem] w-[36rem] rounded-full bg-red-600/[0.11] blur-3xl" />
        <div className="absolute -left-24 bottom-0 h-[26rem] w-[26rem] rounded-full bg-white/[0.025] blur-3xl" />
      </div>

      {/* Top Game Command Bar */}
      <header className="relative z-20 mx-auto flex w-full max-w-[1440px] shrink-0 items-center justify-between gap-3 px-4 py-3.5 sm:px-8 sm:py-4">
        <button onClick={() => go("menu")} className="group flex min-w-0 items-center gap-2.5 text-left transition hover:opacity-95" aria-label="Apex Formula 2027 — Main menu">
          <span className="flex shrink-0 items-center gap-1" aria-hidden>
            <span className="h-5 w-1.5 -skew-x-[18deg] bg-red-600 shadow-[0_0_12px_rgba(225,6,0,0.65)]" />
            <span className="h-5 w-1 -skew-x-[18deg] bg-white/80" />
          </span>
          <span className="truncate font-display text-lg font-black italic tracking-[0.08em] text-white sm:text-xl">
            APEX <span className="text-red-600">FORMULA</span>
          </span>
          <span className="shrink-0 rounded-sm border border-red-500/45 bg-red-600/15 px-1.5 py-0.5 font-display text-[10px] font-black tracking-[0.18em] text-red-400">2027</span>
        </button>

        {/* Skewed Racing Tabs */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-1.5 md:flex">
          {navItems.map((item, idx) => {
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                onClick={() => go(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative -skew-x-[12deg] border px-5 py-1.5 font-display text-[11px] font-black tracking-[0.22em] transition ${
                  active
                    ? "border-red-500 bg-red-600 text-white shadow-[0_0_20px_rgba(225,6,0,0.45)]"
                    : "border-white/12 bg-black/40 text-white/60 hover:border-white/35 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <span className="inline-flex skew-x-[12deg] items-center gap-1.5">
                  <span className={active ? "text-white/80" : "text-white/30"}>0{idx + 1}</span>
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 gap-2">
          <button
            className={`-skew-x-[12deg] border px-3 py-2 font-display text-[10px] font-bold tracking-[0.16em] transition sm:px-3.5 sm:text-xs sm:tracking-[0.18em] ${
              help
                ? "border-red-500 bg-red-600/25 text-white shadow-[0_0_14px_rgba(225,6,0,0.35)]"
                : "border-white/18 bg-black/45 text-white/80 hover:border-red-500/80 hover:text-white"
            }`}
            aria-expanded={help}
            onClick={() => { audio.click(); setHelp((h) => !h); }}
          >
            <span className="inline-flex skew-x-[12deg] items-center gap-1.5">
              <svg className="h-3.5 w-3.5 opacity-80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <rect x="2" y="6" width="20" height="12" rx="2" />
                <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
              </svg>
              <span>CONTROLS</span>
            </span>
          </button>
          <button
            className={`-skew-x-[12deg] border border-white/18 bg-black/45 px-3 py-2 font-display text-[10px] font-bold tracking-[0.16em] transition hover:border-red-500/80 hover:text-white sm:px-3.5 sm:text-xs sm:tracking-[0.18em] ${
              s.muted ? "text-white/45" : "text-white/85"
            }`}
            onClick={() => { audio.start(); audio.setMuted(!s.muted); update({ muted: !s.muted }); }}
          >
            <span className="inline-flex skew-x-[12deg] items-center gap-1.5">
              {s.muted ? (
                <svg className="h-3.5 w-3.5 text-white/45" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg className="h-3.5 w-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
              <span>SFX {s.muted ? "OFF" : "ON"}</span>
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Nav Strip */}
      <nav aria-label="Mobile navigation" className="relative z-20 mx-4 mb-2 flex gap-1.5 md:hidden">
        {navItems.map((item) => {
          const active = screen === item.id;
          return (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              className={`flex-1 border py-1.5 font-display text-[11px] font-black tracking-[0.18em] transition ${
                active ? "border-red-500 bg-red-600 text-white" : "border-white/12 bg-black/45 text-white/60 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Controls Overlay Modal */}
      {help && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setHelp(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Driving controls"
        >
          <div
            className="fade-up game-panel relative w-full max-w-lg border border-white/15 p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <HudCorners accent />
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-bold tracking-[0.26em] text-red-500">
                  <StartLights count={3} />
                  <span>RACE ENGINEER BRIEFING</span>
                </div>
                <h2 className="mt-1 font-display text-xl font-black tracking-[0.14em]">DRIVER CONTROLS</h2>
              </div>
              <button
                onClick={() => { audio.click(); setHelp(false); }}
                className="border border-white/20 bg-white/[0.04] px-2.5 py-1 font-display text-xs font-bold tracking-wider text-white/75 transition hover:border-red-500 hover:text-white"
              >
                ESC
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {[
                ["W / ↑", "Accelerate"],
                ["S / ↓", "Brake / Reverse"],
                ["A / ←", "Steer left"],
                ["D / →", "Steer right"],
                ["SPACE", "Handbrake"],
                ["C", "Cycle camera"],
                ["R", "Reset to track"],
                ["ESC / P", "Pause race"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between border-b border-white/[0.07] py-1.5">
                  <kbd className="border border-white/20 bg-white/[0.06] px-2 py-0.5 font-display text-[11px] font-bold text-white">{k}</kbd>
                  <span className="text-xs font-medium text-white/70">{v}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 border-l-2 border-red-600 bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-white/65">
              Brake in a straight line before turning in, then feed throttle smoothly on exit — tyres share grip between braking and cornering. Tuck behind rivals for a slipstream tow. Touch controls and gamepads are supported automatically.
            </p>
          </div>
        </div>
      )}

      {/* ------------------------------------------------ MAIN MENU / PADDOCK */}
      {screen === "menu" && (
        <main className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center px-4 pb-4 pt-2 sm:px-8">
          <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1.36fr)] lg:gap-10">
            <div className="fade-up order-2 lg:order-1">
              <div className="inline-flex items-center gap-2.5 border border-white/12 bg-black/45 px-3 py-1.5 text-[10px] font-bold tracking-[0.26em] text-white/75 backdrop-blur-sm">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
                <span>PADDOCK LIVE</span>
                <span className="text-white/25">//</span>
                <span>{TRACKS.length} CIRCUITS · {s.opponents + 1} CARS</span>
              </div>

              <h1 className="mt-4 font-display text-5xl font-black italic leading-[0.9] tracking-tight sm:text-7xl">
                APEX<br />
                <span className="text-red-600 drop-shadow-[0_0_24px_rgba(225,6,0,0.35)]">FORMULA</span>
              </h1>
              <div className="mt-3 flex items-center gap-1.5" aria-hidden>
                <span className="h-1 w-16 -skew-x-[24deg] bg-red-600" />
                <span className="h-1 w-5 -skew-x-[24deg] bg-white/40" />
                <span className="h-1 w-2 -skew-x-[24deg] bg-white/20" />
              </div>

              <p className="mt-4 max-w-md text-[15px] font-normal leading-relaxed text-white/65 sm:text-base">
                Race real Grand Prix circuits with the 2027 grid — authentic liveries, thermal tyre grip, slipstreaming, car damage, and changeable weather.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3.5 pl-1">
                <button className={btnPrimary} onClick={startRace}>
                  <span className="inline-flex skew-x-[12deg] items-center gap-2.5">
                    <span>RACE NOW</span>
                    <svg className="h-4 w-4 transition-transform group-hover:translate-x-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                </button>
                <button className={btn} onClick={() => go("car")}>
                  <span className="inline-flex skew-x-[12deg] items-center gap-2">GARAGE</span>
                </button>
                <button className={btn} onClick={() => go("track")}>
                  <span className="inline-flex skew-x-[12deg] items-center gap-2">CIRCUITS</span>
                </button>
              </div>

              {/* Pitwall Quick-Launch Cards */}
              <div className="mt-7 grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  onClick={() => go("car")}
                  className="game-panel group relative flex items-stretch gap-3 overflow-hidden border border-white/10 p-3.5 text-left transition hover:border-red-500/60"
                >
                  <HudCorners />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute -bottom-2 right-2 font-display text-5xl font-black italic leading-none text-white/[0.045] transition group-hover:text-white/[0.08]"
                  >
                    #{car.number}
                  </span>
                  <LiveryBar car={car} className="w-1.5 self-stretch" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold tracking-[0.22em] text-white/45">ACTIVE CHASSIS</span>
                      <span className="font-display text-[10px] font-bold tracking-[0.18em] text-red-400 opacity-75 transition group-hover:opacity-100">SWAP →</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="truncate font-display text-lg font-black italic text-white">{car.name}</span>
                      <span className="font-display text-xs font-extrabold text-white/55">#{car.number}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-white/60">
                      <span className="truncate">{car.team}</span>
                      <span className="text-white/25">·</span>
                      <span className="font-display text-[11px] font-bold text-white/75">{stats.topSpeed} KM/H</span>
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => go("track")}
                  className="game-panel group relative flex items-center justify-between gap-3 overflow-hidden border border-white/10 p-3.5 text-left transition hover:border-red-500/60"
                >
                  <HudCorners />
                  <span className="w-1.5 shrink-0 self-stretch rounded-[2px]" style={{ background: track.accent }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold tracking-[0.22em] text-white/45">NEXT GRAND PRIX</span>
                      <span className="font-display text-[10px] font-bold tracking-[0.18em] text-red-400 opacity-75 transition group-hover:opacity-100">SETUP →</span>
                    </div>
                    <div className="mt-1 truncate font-display text-base font-black text-white">{track.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-display text-[11px] font-bold tracking-wider text-white/60">
                      <span>{s.laps}L · {DIFF_LABELS[s.difficulty]} · {WEATHER_LABELS[s.weather]}</span>
                      {activeBest > 0 && <span className="text-emerald-400">BEST {fmtTime(activeBest)}</span>}
                    </div>
                  </div>
                  <div className="shrink-0 opacity-75 transition group-hover:opacity-100">
                    <TrackMap trackId={track.id} color={track.accent} width={54} height={36} />
                  </div>
                </button>
              </div>
            </div>

            {/* 3D Paddock Stage */}
            <div className="relative order-1 lg:order-2">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-4 rounded-full blur-2xl transition-colors duration-500"
                style={{ background: `radial-gradient(ellipse at 50% 58%, ${glowColor}26, rgba(225,6,0,0.08) 45%, transparent 70%)` }}
              />
              {/* Giant driver number / chassis watermark */}
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-2 flex select-none items-center justify-between px-4 lg:top-4 lg:px-8">
                <span className="font-display text-6xl font-black italic tracking-tighter text-white/[0.035] sm:text-8xl lg:text-[9.5rem]">
                  {car.name}
                </span>
                <span className="font-display text-6xl font-black italic text-white/[0.045] sm:text-8xl lg:text-[9.5rem]">
                  #{car.number}
                </span>
              </div>

              {/* Framing HUD Reticles */}
              <div className="relative">
                <span aria-hidden className="pointer-events-none absolute left-2 top-2 z-10 h-4 w-4 border-l-2 border-t-2 border-white/20" />
                <span aria-hidden className="pointer-events-none absolute right-2 top-2 z-10 h-4 w-4 border-r-2 border-t-2 border-white/20" />
                <span aria-hidden className="pointer-events-none absolute bottom-2 left-2 z-10 h-4 w-4 border-b-2 border-l-2 border-white/20" />
                <span aria-hidden className="pointer-events-none absolute bottom-2 right-2 z-10 h-4 w-4 border-b-2 border-r-2 border-white/20" />
                <CarShowcase
                  primary={car.primary}
                  secondary={car.secondary}
                  number={car.number}
                  team={car.team}
                  className="h-[34vh] min-h-[230px] w-full lg:h-[60vh] lg:min-h-[410px]"
                />
              </div>

              {/* Live Stage Telemetry Strip */}
              <div className="pointer-events-none mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-2 pt-2 text-[10px] font-bold tracking-[0.2em] text-white/45">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-red-600" />
                  <span className="text-white/75">{car.team.toUpperCase()} // {car.name}</span>
                  <span className="hidden text-white/25 sm:inline">·</span>
                  <span className="hidden sm:inline">DRAG 360°</span>
                </div>
                <div className="flex items-center gap-3 font-display tabular-nums">
                  <span>TOP <b className="text-white/85">{stats.topSpeed}</b> KM/H</span>
                  <span>0–100 <b className="text-white/85">{stats.t100.toFixed(2)}</b>S</span>
                  <span className="hidden sm:inline">GRIP <b className="text-white/85">{stats.latG.toFixed(2)}</b>G</span>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* ------------------------------------------------ GARAGE */}
      {screen === "car" && (
        <main className="relative z-10 mx-auto w-full max-w-[1440px] flex-1 px-4 pb-8 pt-1 sm:px-8">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_370px] lg:items-center">
            <section className="relative min-w-0">
              <div className="pointer-events-none mb-2 flex flex-wrap items-end justify-between gap-2 lg:absolute lg:left-3 lg:top-2 lg:z-10 lg:mb-0">
                <div>
                  <div className="flex items-center gap-2 text-[10px] font-bold tracking-[0.26em] text-red-500">
                    <span className="h-1.5 w-1.5 bg-red-500" />
                    <span>CONSTRUCTOR GARAGE</span>
                  </div>
                  <h2 className="mt-0.5 font-display text-3xl font-black italic leading-none sm:text-5xl">{car.name}</h2>
                  <div className="mt-1.5 flex items-center gap-2 text-sm font-bold text-white/75 sm:text-base">
                    <span className="h-3.5 w-1.5" style={{ background: hex(car.primary) }} />
                    <span className="h-3.5 w-1.5" style={{ background: hex(car.secondary) }} />
                    <span className="tracking-wide">{car.team.toUpperCase()}</span>
                    <span className="-skew-x-[12deg] border border-white/20 bg-white/10 px-2 py-0.5 font-display text-xs font-black text-white">
                      <span className="inline-block skew-x-[12deg]">#{car.number}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Wind-tunnel stage */}
              <div className="relative">
                <div aria-hidden className="pointer-events-none absolute right-4 top-2 hidden select-none font-display text-8xl font-black italic text-white/[0.035] lg:block">
                  #{car.number}
                </div>
                <span aria-hidden className="pointer-events-none absolute left-1 top-1 z-10 h-3.5 w-3.5 border-l-2 border-t-2 border-white/20" />
                <span aria-hidden className="pointer-events-none absolute right-1 top-1 z-10 h-3.5 w-3.5 border-r-2 border-t-2 border-white/20" />
                <span aria-hidden className="pointer-events-none absolute bottom-1 left-1 z-10 h-3.5 w-3.5 border-b-2 border-l-2 border-white/20" />
                <span aria-hidden className="pointer-events-none absolute bottom-1 right-1 z-10 h-3.5 w-3.5 border-b-2 border-r-2 border-white/20" />
                <CarShowcase
                  primary={car.primary}
                  secondary={car.secondary}
                  number={car.number}
                  team={car.team}
                  view={view}
                  className="h-[36vh] min-h-[240px] w-full lg:h-[53vh] lg:min-h-[385px] lg:max-h-[520px]"
                />
              </div>

              <div className="mt-2 flex flex-col items-center gap-1.5">
                <div className="inline-flex gap-1 border border-white/15 bg-black/70 p-1 backdrop-blur-md">
                  {SHOW_VIEWS.map((v, idx) => (
                    <button
                      key={v}
                      onClick={() => { audio.click(); setView(v); }}
                      aria-pressed={view === v}
                      className={`px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider transition sm:px-4 ${
                        view === v
                          ? "bg-red-600 text-white shadow-[0_0_12px_rgba(225,6,0,0.45)]"
                          : "text-white/60 hover:bg-white/[0.08] hover:text-white"
                      }`}
                    >
                      <span className="hidden text-white/40 sm:inline">{idx + 1}·</span>{v}
                    </button>
                  ))}
                </div>
                <div className="hidden font-display text-[10px] font-bold tracking-[0.2em] text-white/35 lg:block">
                  ← / → SWAP CHASSIS · 1–5 CAMERA · DRAG TO ROTATE
                </div>
              </div>
            </section>

            {/* Telemetry Spec Card */}
            <aside className="game-panel relative border border-white/12 p-5 backdrop-blur-sm">
              <HudCorners accent />
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <span className="text-[10px] font-bold tracking-[0.24em] text-red-500">CHASSIS TELEMETRY</span>
                <div className="flex items-center gap-2">
                  <span className="border border-white/15 bg-white/[0.05] px-1.5 py-0.5 font-display text-[9px] font-black tracking-[0.16em] text-white/80">
                    {CAR_ARCHETYPE[car.id] ?? "F1 SPEC"}
                  </span>
                  <span className="font-display text-[10px] font-bold tracking-[0.18em] text-white/40">2027</span>
                </div>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-white/75">{car.blurb}</p>

              <dl className="mt-4 divide-y divide-white/[0.08] border-y border-white/10">
                {[
                  ["TOP SPEED", `${stats.topSpeed}`, "KM/H"],
                  ["0–100 KM/H", stats.t100.toFixed(2), "S"],
                  ["0–200 KM/H", stats.t200.toFixed(2), "S"],
                  ["BRAKING 200→0", stats.brake200.toFixed(0), "M"],
                  ["CORNERING @ 250", stats.latG.toFixed(2), "G"],
                ].map(([k, v, u]) => (
                  <div key={k} className="flex items-baseline justify-between py-2">
                    <dt className="font-display text-[11px] font-bold tracking-[0.12em] text-white/55">{k}</dt>
                    <dd className="font-display text-lg font-black tabular-nums text-white">
                      {v}<span className="ml-1 text-[11px] font-bold text-white/45">{u}</span>
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="mt-4 space-y-2.5">
                {stats.bars.map((b) => (
                  <LedMeter key={b.label} label={b.label} value={b.value} />
                ))}
              </div>

              <div className="mt-6 flex gap-3 pl-1">
                <button className={`${btnPrimary} flex-1 !px-4 !py-3`} onClick={() => go("track")}>
                  <span className="inline-flex skew-x-[12deg] items-center gap-2">CIRCUITS →</span>
                </button>
                <button className={`${btn} !px-4 !py-3`} onClick={() => go("menu")}>
                  <span className="inline-block skew-x-[12deg]">BACK</span>
                </button>
              </div>
            </aside>
          </div>

          {/* Constructor Paddock Selector */}
          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {CARS.map((c) => {
              const selected = c.id === car.id;
              return (
                <button
                  key={c.id}
                  onClick={() => { audio.start(); audio.click(); update({ carId: c.id }); }}
                  aria-pressed={selected}
                  className={`game-panel relative overflow-hidden border px-3.5 py-3 text-left transition ${
                    selected
                      ? "border-red-500 shadow-[0_0_22px_rgba(225,6,0,0.22)]"
                      : "border-white/12 hover:border-white/35"
                  }`}
                >
                  {selected && <HudCorners accent />}
                  <span
                    className="pointer-events-none absolute inset-y-0 right-0 w-12 opacity-90"
                    style={{
                      background: `linear-gradient(108deg, transparent 0px, transparent 10px, ${hex(c.primary)} 10px, ${hex(c.primary)} 29px, ${hex(c.secondary)} 29px, ${hex(c.secondary)} 48px)`,
                    }}
                  />
                  <div className="flex items-center gap-1.5">
                    <span className="font-display text-base font-black italic leading-tight text-white">{c.name}</span>
                    <span className="font-display text-[11px] font-bold text-white/45">#{c.number}</span>
                  </div>
                  <span className="mt-0.5 block pr-9 text-xs font-semibold leading-tight text-white/60">{c.team}</span>
                </button>
              );
            })}
          </div>
        </main>
      )}

      {/* ------------------------------------------------ CIRCUITS + RACE CONTROL */}
      {screen === "track" && (
        <main className="relative z-10 mx-auto w-full max-w-[1440px] flex-1 px-4 pb-10 pt-1 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <div className="flex items-center gap-2 text-[10px] font-bold tracking-[0.26em] text-red-500">
                <StartLights />
                <span>2027 GRAND PRIX CALENDAR</span>
              </div>
              <h2 className="mt-1 font-display text-2xl font-black italic tracking-[0.1em] sm:text-3xl">
                CIRCUITS <span className="text-red-600">// RACE CONTROL</span>
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="border border-white/12 bg-black/45 px-2.5 py-1 font-display text-[11px] font-bold tracking-[0.16em] text-white/70">
                RECORDS <b className={recordedCount > 0 ? "text-emerald-400" : "text-white/45"}>{recordedCount}/{TRACKS.length}</b>
              </span>
              {recordedCount > 0 && (
                <button
                  onClick={resetBests}
                  className={`border px-2.5 py-1 font-display text-[10px] font-bold tracking-[0.18em] transition ${
                    confirmReset
                      ? "border-red-500 bg-red-600/25 text-red-200"
                      : "border-white/15 bg-black/40 text-white/50 hover:border-red-500/60 hover:text-white"
                  }`}
                >
                  {confirmReset ? "CONFIRM CLEAR?" : "RESET BESTS"}
                </button>
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
            <div className="grid gap-3.5 sm:grid-cols-2">
              {TRACKS.map((t) => {
                const selected = t.id === track.id;
                const lapRecord = best[t.id] ?? 0;
                return (
                  <button
                    key={t.id}
                    onClick={() => selectTrack(t)}
                    aria-pressed={selected}
                    className={`game-panel relative flex flex-col justify-between overflow-hidden border p-4 text-left transition ${
                      selected
                        ? "border-red-500 shadow-[0_0_26px_rgba(225,6,0,0.2)]"
                        : "border-white/12 hover:border-white/35"
                    }`}
                  >
                    <span className="pointer-events-none absolute inset-x-0 top-0 h-[2px]" style={{ background: selected ? "#e10600" : t.accent, opacity: selected ? 1 : 0.65 }} />
                    {selected && <HudCorners accent />}

                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-display text-base font-black leading-tight text-white">{t.name}</div>
                          <div className="mt-0.5 text-[10px] font-bold tracking-[0.18em]" style={{ color: t.accent }}>
                            {t.tag.toUpperCase()} · {t.country.toUpperCase()}
                          </div>
                        </div>
                        <span className={`shrink-0 px-2 py-0.5 font-display text-[10px] font-black tracking-widest ${DIFF_COLORS[t.difficulty]}`}>
                          {t.difficulty.toUpperCase()}
                        </span>
                      </div>

                      <div className="tech-grid mt-3 flex justify-center border border-white/[0.07] bg-black/35 py-2.5">
                        <TrackMap trackId={t.id} color={t.accent} width={186} height={92} />
                      </div>

                      <p className="mt-3 text-xs leading-relaxed text-white/60 sm:text-[13px]">{t.description}</p>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-2.5 font-display text-[11px] font-bold tracking-wider text-white/60">
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        <span>{trackInfo[t.id].km.toFixed(2)} KM</span>
                        <span>{trackInfo[t.id].corners} TURNS</span>
                        <span>{t.theme.night ? "NIGHT" : "DAY"}</span>
                        <span>GP {t.realLaps}L</span>
                      </div>
                      <span className={lapRecord > 0 ? "text-emerald-400" : "text-white/30"}>
                        BEST {fmtTime(lapRecord)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <aside className="game-panel relative space-y-4 border border-white/15 p-5 backdrop-blur-sm lg:sticky lg:top-4">
              <HudCorners accent />
              <div className="border-b border-white/10 pb-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-[0.24em] text-red-500">RACE CONTROL</span>
                  <StartLights />
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2.5 border border-white/10 bg-black/45 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <LiveryBar car={car} className="h-8 w-1.5" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-display text-sm font-black italic text-white">{car.name} · #{car.number}</span>
                        <span className="hidden border border-white/15 px-1 py-0.5 font-display text-[9px] font-bold tracking-wider text-white/60 sm:inline">{CAR_ARCHETYPE[car.id] ?? "F1"}</span>
                      </div>
                      <div className="truncate text-[11px] font-medium text-white/55">{track.name} · {WEATHER_LABELS[s.weather]}</div>
                    </div>
                  </div>
                  <TrackMap trackId={track.id} color={track.accent} width={44} height={30} />
                </div>
              </div>

              <div className="space-y-3.5">
                <Segmented
                  label="RACE LENGTH"
                  value={s.laps}
                  onChange={(v) => update({ laps: v })}
                  options={[
                    { v: 3, t: "3 LAPS" },
                    { v: 5, t: "5 LAPS" },
                    { v: 10, t: "10 LAPS" },
                    { v: track.realLaps, t: "FULL GP" },
                  ]}
                />
                <Segmented
                  label="GRID SIZE"
                  value={s.opponents}
                  onChange={(v) => update({ opponents: v })}
                  options={[
                    { v: 11, t: "12 CARS" },
                    { v: 15, t: "16 CARS" },
                    { v: 19, t: "20 CARS" },
                  ]}
                />
                <Segmented
                  label="AI DIFFICULTY"
                  value={s.difficulty}
                  onChange={(v) => update({ difficulty: v })}
                  options={[
                    { v: 0, t: "ROOKIE" },
                    { v: 1, t: "PRO" },
                    { v: 2, t: "ELITE" },
                  ]}
                />
                <Segmented
                  label="WEATHER"
                  value={s.weather}
                  onChange={(v) => update({ weather: v })}
                  options={[
                    { v: "dry", t: "CLEAR" },
                    { v: "rain", t: "RAIN" },
                    { v: "dynamic", t: "DYNAMIC" },
                  ]}
                />
                <Segmented
                  label="GRAPHICS QUALITY"
                  value={s.quality}
                  onChange={(v) => update({ quality: v })}
                  options={[
                    { v: 0, t: "LOW" },
                    { v: 1, t: "MEDIUM" },
                    { v: 2, t: "HIGH" },
                  ]}
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="px-1">
                  <button className={`${btnPrimary} w-full !px-4 !py-3.5`} onClick={startRace}>
                    <span className="inline-flex skew-x-[12deg] items-center gap-2.5">
                      <span>LIGHTS OUT · START</span>
                      <svg className="h-4 w-4 transition-transform group-hover:translate-x-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 px-1">
                  <button className={`${btn} !px-3 !py-2.5`} onClick={() => go("car")}>
                    <span className="inline-block skew-x-[12deg]">GARAGE</span>
                  </button>
                  <button className={`${btn} !px-3 !py-2.5`} onClick={() => go("menu")}>
                    <span className="inline-block skew-x-[12deg]">PADDOCK</span>
                  </button>
                </div>
              </div>
            </aside>
          </div>
        </main>
      )}

      {/* Studio Credit Footer */}
      <footer className="relative z-10 mx-auto flex w-full max-w-[1440px] shrink-0 items-center justify-between gap-4 border-t border-white/[0.08] px-4 py-3 text-[10px] font-bold tracking-[0.2em] text-white/40 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span>DEVELOPED BY</span>
          <a
            href="https://rovaware.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center transition hover:opacity-90"
            aria-label="RovaWare website"
          >
            <RovaLogo size={20} />
          </a>
        </div>
        <span className="hidden sm:inline">KEYBOARD · GAMEPAD · TOUCH TELEMETRY</span>
      </footer>
    </div>
  );
}
