import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CAMERA_NAMES, RaceEngine, type HUDData, type HudMessage, type Quality, type RaceConfig } from "../game/engine";
import type { ResultRow } from "../game/sim";
import { getTrackData } from "../game/tracks";
import { audio } from "../game/audio";
import { fmtTime, hex } from "../utils/format";
import Hud from "./Hud";
import RovaLogo from "./RovaLogo";

interface Props {
  config: Omit<RaceConfig, "quality">;
  quality: Quality;
  muted: boolean;
  onQuality: (q: Quality) => void;
  onMuted: (m: boolean) => void;
  onRestart: () => void;
  onExit: () => void;
  onBestLap: (trackId: string, time: number) => void;
}

const btn = "inline-flex -skew-x-[12deg] items-center justify-center border border-white/20 bg-white/[0.04] px-4 py-2.5 font-display text-xs font-bold tracking-[0.18em] text-white/85 transition hover:border-red-500 hover:bg-red-600/15 hover:text-white";
const btnPrimary = "btn-sheen relative inline-flex -skew-x-[12deg] items-center justify-center overflow-hidden bg-red-600 px-4 py-2.5 font-display text-xs font-black tracking-[0.2em] text-white transition hover:bg-red-500";
const QUALITY_NAMES = ["LOW", "MEDIUM", "HIGH"];

export default function RaceScreen({ config, quality, muted, onQuality, onMuted, onRestart, onExit, onBestLap }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<RaceEngine | null>(null);
  const [hud, setHud] = useState<HUDData | null>(null);
  const [msg, setMsg] = useState<HudMessage | null>(null);
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedBest = useRef(false);
  const track = useMemo(() => getTrackData(config.trackId), [config.trackId]);
  const touch = useMemo(() => "ontouchstart" in window || navigator.maxTouchPoints > 0, []);

  useEffect(() => {
    if (!host.current) return;
    let e: RaceEngine;
    try {
      e = new RaceEngine(host.current, { ...config, quality }, {
        onHud: setHud,
        onMessage: setMsg,
        onResults: setResults,
        onPauseRequest: () => setPaused((p) => !p),
        onQuality,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "WebGL is not available in this browser.");
      return;
    }
    engine.current = e;
    audio.setMuted(muted);
    return () => {
      e.dispose();
      engine.current = null;
    };
    // the engine is created once per mount; restart remounts this component
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engine.current?.setPaused(paused && !results);
  }, [paused, results]);

  useEffect(() => {
    if (!msg) return;
    const id = msg.id;
    const t = setTimeout(() => setMsg((m) => (m && m.id === id ? null : m)), 3200);
    return () => clearTimeout(t);
  }, [msg]);

  useEffect(() => {
    if (!results || savedBest.current) return;
    const me = results.find((r) => r.isPlayer);
    if (me && me.bestLap > 0) {
      savedBest.current = true;
      onBestLap(config.trackId, me.bestLap);
    }
  }, [results, config.trackId, onBestLap]);

  const bind = useCallback((key: "throttle" | "brake" | "left" | "right" | "handbrake") => {
    const set = (v: boolean) => { if (engine.current) engine.current.input.touch[key] = v; };
    return {
      onPointerDown: (ev: React.PointerEvent) => { ev.preventDefault(); (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId); set(true); },
      onPointerUp: () => set(false),
      onPointerCancel: () => set(false),
      onLostPointerCapture: () => set(false),
      onContextMenu: (ev: React.MouseEvent) => ev.preventDefault(),
    };
  }, []);

  const setQ = (q: Quality) => { audio.click(); engine.current?.setQuality(q); onQuality(q); };
  const setM = (m: boolean) => { audio.setMuted(m); if (!m) audio.click(); onMuted(m); };
  const me = results?.find((r) => r.isPlayer);
  const tb = "touch-btn pointer-events-auto flex items-center justify-center rounded-full border-2 font-display text-[11px] font-black tracking-widest text-white backdrop-blur-sm";
  const camName = CAMERA_NAMES[hud?.camera ?? 0] ?? "CHASE";

  return (
    <div className="relative h-full w-full overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0 touch-none" />
      {!hud && !error && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 text-white">
          <div className="text-[10px] font-bold tracking-[0.3em] text-red-500">{track.def.tag.toUpperCase()}</div>
          <div className="font-display text-2xl font-black italic tracking-[0.14em]">{track.def.name.toUpperCase()}</div>
          <div className="mt-1 text-xs font-semibold tracking-[0.22em] text-white/50">PREPARING STARTING GRID...</div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center text-white">
          <div className="font-display text-xl font-black tracking-widest text-red-500">3D GRAPHICS UNAVAILABLE</div>
          <p className="max-w-md text-white/70">This game needs WebGL. Enable hardware acceleration or try another browser. ({error})</p>
          <button className={btn} onClick={onExit}>BACK TO MENU</button>
        </div>
      )}

      {hud && !results && (
        <Hud
          hud={hud}
          msg={msg}
          track={track}
          touch={touch}
          touchTopControls={
            touch ? (
              <div className="pointer-events-auto flex items-center gap-1">
                <button
                  className="rounded-md border border-white/20 bg-[#0b0c10]/85 px-2 py-2 font-display text-[11px] font-bold tracking-wider text-white backdrop-blur-sm active:bg-red-600/60"
                  onClick={() => { audio.click(); engine.current?.cycleCamera(); }}
                >
                  CAM · {camName.slice(0, 4)}
                </button>
                <button
                  className="rounded-md border border-white/20 bg-[#0b0c10]/85 px-2.5 py-2 font-display text-[11px] font-bold tracking-wider text-white backdrop-blur-sm active:bg-red-600/60"
                  onClick={() => { audio.click(); setPaused(true); }}
                >
                  PAUSE
                </button>
              </div>
            ) : undefined
          }
        />
      )}

      {/* in-race buttons */}
      {!touch && !results && !error && (
        <div className="absolute bottom-2.5 right-2.5 flex flex-col items-end gap-1.5 sm:right-4">
          <button className="rounded-md border border-white/15 bg-[#090a0d]/85 px-3 py-1.5 font-display text-[11px] font-bold tracking-[0.16em] text-white/85 backdrop-blur-md transition hover:border-red-500 hover:text-white" onClick={() => { audio.click(); engine.current?.cycleCamera(); }}>
            CAM: <span className="text-white">{camName}</span> <span className="text-white/45">· C</span>
          </button>
          <button className="rounded-md border border-white/15 bg-[#090a0d]/85 px-3 py-1.5 font-display text-[11px] font-bold tracking-[0.16em] text-white/85 backdrop-blur-md transition hover:border-red-500 hover:text-white" onClick={() => { audio.click(); engine.current?.resetCar(); }}>
            RESET <span className="text-white/45">· R</span>
          </button>
          <button className="rounded-md border border-white/15 bg-[#090a0d]/85 px-3 py-1.5 font-display text-[11px] font-bold tracking-[0.16em] text-white/85 backdrop-blur-md transition hover:border-red-500 hover:text-white" onClick={() => { audio.click(); setPaused(true); }}>
            PAUSE <span className="text-white/45">· ESC</span>
          </button>
        </div>
      )}

      {/* touch controls */}
      {touch && !results && !paused && !error && (
        <>
          <div className="absolute bottom-3 left-2 flex gap-2 min-[400px]:gap-3">
            <button {...bind("left")} aria-label="Steer left" className={`${tb} h-16 w-16 border-white/30 bg-white/10 text-2xl min-[400px]:h-20 min-[400px]:w-20`}>◀</button>
            <button {...bind("right")} aria-label="Steer right" className={`${tb} h-16 w-16 border-white/30 bg-white/10 text-2xl min-[400px]:h-20 min-[400px]:w-20`}>▶</button>
          </div>
          <div className="absolute bottom-3 right-2 flex items-end gap-1.5 min-[400px]:gap-2.5">
            <div className="flex flex-col gap-1.5">
              <button {...bind("handbrake")} className={`${tb} h-9 w-14 border-amber-400/50 bg-amber-500/20 !text-[9px] min-[400px]:h-11 min-[400px]:w-16`}>H-BRAKE</button>
              <button {...bind("brake")} className={`${tb} h-14 w-14 border-red-500/60 bg-red-600/30 min-[400px]:h-16 min-[400px]:w-16`}>BRAKE</button>
            </div>
            <button {...bind("throttle")} className={`${tb} h-[86px] w-[86px] border-emerald-400/60 bg-emerald-500/30 text-xs min-[400px]:h-24 min-[400px]:w-24 min-[400px]:text-sm`}>GAS</button>
          </div>
        </>
      )}

      {/* pause menu */}
      {paused && !results && (
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-black/75 p-2 backdrop-blur-sm sm:p-4">
          <div className="pause-card fade-up game-panel carbon relative max-h-full min-h-0 w-full max-w-sm overflow-y-auto border border-white/15 p-5 shadow-2xl sm:p-6">
            <span aria-hidden className="pointer-events-none absolute left-0 top-0 h-2.5 w-2.5 border-l-2 border-t-2 border-red-500/80" />
            <span aria-hidden className="pointer-events-none absolute right-0 top-0 h-2.5 w-2.5 border-r-2 border-t-2 border-red-500/80" />
            <span aria-hidden className="pointer-events-none absolute bottom-0 left-0 h-2.5 w-2.5 border-b-2 border-l-2 border-red-500/80" />
            <span aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-2.5 w-2.5 border-b-2 border-r-2 border-red-500/80" />
            <div className="mb-3 flex justify-center"><RovaLogo size={24} tone="mono" className="opacity-85" /></div>
            <div className="text-center text-[10px] font-bold tracking-[0.28em] text-red-500">{track.def.name.toUpperCase()}</div>
            <h2 className="mt-0.5 text-center font-display text-2xl font-black italic tracking-[0.2em] text-white">RACE PAUSED</h2>
            <div className="mt-5 flex flex-col gap-2 px-1">
              <button className={btnPrimary} onClick={() => { audio.click(); setPaused(false); }}>
                <span className="inline-block skew-x-[12deg]">RESUME RACE</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button className={`${btn} !px-3`} onClick={() => { audio.click(); onRestart(); }}>
                  <span className="inline-block skew-x-[12deg]">RESTART</span>
                </button>
                <button className={`${btn} !px-3`} onClick={() => { audio.click(); engine.current?.cycleCamera(); }}>
                  <span className="inline-block skew-x-[12deg]">CAM: {camName}</span>
                </button>
              </div>
              <div className="mt-1 space-y-2 border border-white/10 bg-black/35 p-3">
                <div className="text-[10px] font-bold tracking-[0.22em] text-white/45">GRAPHICS QUALITY</div>
                <div className="flex gap-2">
                  {([0, 1, 2] as Quality[]).map((q) => (
                    <button key={q} className={`flex-1 ${quality === q ? btnPrimary : btn} !px-2 !py-2 !text-[11px]`} onClick={() => setQ(q)}>
                      <span className="inline-block skew-x-[12deg]">{QUALITY_NAMES[q]}</span>
                    </button>
                  ))}
                </div>
                <button className={`${btn} w-full !py-2`} onClick={() => setM(!muted)}>
                  <span className="inline-block skew-x-[12deg]">
                    AUDIO: <span className={muted ? "text-white/45" : "text-emerald-400"}>{muted ? "MUTED" : "ON"}</span>
                  </span>
                </button>
              </div>
              <button className={btn} onClick={onExit}>
                <span className="inline-block skew-x-[12deg]">QUIT TO PADDOCK</span>
              </button>
            </div>
            <p className="mt-4 text-center text-[11px] leading-relaxed text-white/45">
              W/↑ throttle · S/↓ brake · A/D steer · SPACE handbrake<br />C camera · R reset car · ESC pause · gamepad supported
            </p>
          </div>
        </div>
      )}

      {/* results */}
      {results && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm">
          <div className="fade-up game-panel carbon relative flex max-h-full min-h-0 w-full max-w-2xl flex-col border border-white/15 p-4 shadow-2xl sm:p-6">
            <span aria-hidden className="pointer-events-none absolute left-0 top-0 h-3 w-3 border-l-2 border-t-2 border-red-500/80" />
            <span aria-hidden className="pointer-events-none absolute right-0 top-0 h-3 w-3 border-r-2 border-t-2 border-red-500/80" />
            <span aria-hidden className="pointer-events-none absolute bottom-0 left-0 h-3 w-3 border-b-2 border-l-2 border-red-500/80" />
            <span aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-3 w-3 border-b-2 border-r-2 border-red-500/80" />
            <div className="shrink-0 text-center">
              <div className="mb-2 flex justify-center"><RovaLogo size={24} tone="mono" className="opacity-85" /></div>
              <div className="text-[10px] font-bold tracking-[0.28em] text-red-500">RACE CLASSIFICATION · {track.def.name.toUpperCase()}</div>
              <h2 className="mt-1 font-display text-3xl font-black italic text-white sm:text-4xl">
                {me?.position === 1 ? "VICTORY" : me && me.position <= 3 ? `PODIUM · P${me.position}` : `FINISHED P${me?.position ?? "-"}`}
              </h2>
              {me && <div className="mt-1 text-sm font-semibold text-white/60">Best lap {fmtTime(me.bestLap)} · {me.points} championship points</div>}
            </div>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto border border-white/10 bg-black/30">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-[#121318] text-left text-[10px] tracking-[0.2em] text-white/50">
                  <tr>
                    <th className="px-2 py-2.5 sm:px-3">POS</th>
                    <th className="px-2 py-2.5 sm:px-3">DRIVER</th>
                    <th className="hidden px-3 py-2.5 sm:table-cell">TEAM</th>
                    <th className="px-2 py-2.5 text-right sm:px-3">TIME / GAP</th>
                    <th className="px-2 py-2.5 text-right sm:px-3">BEST</th>
                    <th className="px-2 py-2.5 text-right sm:px-3">PTS</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => {
                    const posColor = r.position === 1 ? "text-amber-300" : r.position === 2 ? "text-zinc-300" : r.position === 3 ? "text-orange-300" : "text-white/65";
                    return (
                      <tr key={r.name} className={`border-t border-white/[0.06] ${r.isPlayer ? "border-l-2 border-l-red-500 bg-red-600/20 text-white" : "text-white/80"}`}>
                        <td className={`px-2 py-2 font-display font-bold sm:px-3 ${posColor}`}>{r.position}</td>
                        <td className="px-2 py-2 font-bold sm:px-3">
                          <span className="mr-2 inline-block h-3.5 w-1 rounded-sm align-middle" style={{ background: hex(r.color) }} />
                          {r.name}
                        </td>
                        <td className="hidden px-3 py-2 text-white/55 sm:table-cell">{r.team}</td>
                        <td className="px-2 py-2 text-right font-display text-xs tabular-nums sm:px-3">{r.gap}</td>
                        <td className={`px-2 py-2 text-right font-display text-xs tabular-nums sm:px-3 ${r.fastest ? "font-black text-fuchsia-300" : ""}`}>{fmtTime(r.bestLap)}</td>
                        <td className="px-2 py-2 text-right font-display text-xs font-bold sm:px-3">{r.points || <span className="text-white/25">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex shrink-0 flex-wrap gap-3 px-1">
              <button className={`${btnPrimary} flex-1 py-3`} onClick={onRestart}>
                <span className="inline-block skew-x-[12deg]">RACE AGAIN</span>
              </button>
              <button className={`${btn} flex-1 py-3`} onClick={onExit}>
                <span className="inline-block skew-x-[12deg]">PADDOCK MENU</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
