import { useEffect, useRef, type ReactNode } from "react";
import type { HUDData, HudMessage } from "../game/engine";
import type { TrackData } from "../game/tracks";
import Dashboard from "./Dashboard";
import { fmtTime, hex } from "../utils/format";

const panel = "hud-panel";
const label = "text-[10px] font-bold tracking-[0.14em] text-white/55";

function Minimap({ track, dots, small = false }: { track: TrackData; dots: HUDData["dots"]; small?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const W = c.width, H = c.height, pad = 16;
    const s = Math.min((W - pad * 2) / (track.maxX - track.minX), (H - pad * 2) / (track.maxZ - track.minZ));
    const ox = (W - (track.maxX - track.minX) * s) / 2 - track.minX * s;
    const oz = (H - (track.maxZ - track.minZ) * s) / 2 - track.minZ * s;
    g.clearRect(0, 0, W, H);
    g.beginPath();
    for (let i = 0; i < track.n; i += 4) {
      const x = track.px[i] * s + ox, y = track.pz[i] * s + oz;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.lineJoin = "round";
    g.strokeStyle = "rgba(0,0,0,0.6)";
    g.lineWidth = 9;
    g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.85)";
    g.lineWidth = 4;
    g.stroke();
    g.fillStyle = "#e10600";
    g.fillRect(track.px[0] * s + ox - 4, track.pz[0] * s + oz - 4, 8, 8);
    for (const d of dots) {
      g.beginPath();
      g.arc(d.x * s + ox, d.z * s + oz, d.me ? 8 : 5.5, 0, Math.PI * 2);
      g.fillStyle = d.me ? "#ffffff" : hex(d.color);
      g.fill();
      g.lineWidth = d.me ? 3 : 1.5;
      g.strokeStyle = d.me ? "#e10600" : "rgba(0,0,0,0.75)";
      g.stroke();
    }
  }, [track, dots]);
  return <canvas ref={ref} width={320} height={230} className={`block h-auto ${small ? "w-[88px]" : "w-[104px] sm:w-[160px]"}`} />;
}

const TONES: Record<HudMessage["tone"], string> = {
  info: "border-white/25 text-white",
  good: "border-emerald-400/70 text-emerald-300",
  bad: "border-amber-400/70 text-amber-300",
  purple: "border-fuchsia-400/80 text-fuchsia-300",
};

interface Props {
  hud: HUDData;
  msg: HudMessage | null;
  track: TrackData;
  touch: boolean;
  touchTopControls?: ReactNode;
}

export default function Hud({ hud, msg, track, touch, touchTopControls }: Props) {
  const statusChips = (
    <>
      {hud.rain > 0.08 && (
        <div className="flex items-center gap-1 rounded border border-sky-400/40 bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-black tracking-[0.12em] text-sky-200 sm:text-[11px] sm:tracking-[0.18em]">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-300" />
          <span>{hud.rain > 0.55 ? "HEAVY RAIN" : "WET TRACK"}</span>
        </div>
      )}
      {hud.draft && <div className="rounded bg-cyan-400/90 px-1.5 py-0.5 text-[9px] font-black tracking-[0.1em] text-black sm:text-[11px] sm:tracking-[0.2em]">SLIPSTREAM</div>}
      {hud.offTrack && <div className="rounded bg-amber-400/90 px-1.5 py-0.5 text-[9px] font-black tracking-[0.1em] text-black sm:text-[11px] sm:tracking-[0.2em]">OFF TRACK</div>}
      {!hud.frontWing && <div className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black tracking-[0.08em] sm:text-[11px]">NO F-WING</div>}
      {!hud.rearWing && <div className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black tracking-[0.08em] sm:text-[11px]">NO R-WING</div>}
      {hud.damage > 0 && (
        <div className={`${panel} w-[92px] px-1.5 py-1 sm:w-36 sm:px-2`}>
          <div className="flex justify-between">
            <span className={label}>DMG</span>
            <span className={`text-[10px] font-black ${hud.damage > 55 ? "text-red-400" : "text-amber-300"}`}>{hud.damage}%</span>
          </div>
          <div className="mt-0.5 h-1.5 overflow-hidden rounded bg-white/10">
            <div className="h-full bg-gradient-to-r from-amber-400 to-red-600" style={{ width: `${hud.damage}%` }} />
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="pointer-events-none absolute inset-0 select-none text-white">
      {/* ---- single flex top bar: left, centre and right can never overlap each other */}
      <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-3">
        {/* left: position + tower + status */}
        <div className="flex shrink-0 flex-col items-start gap-1.5">
          <div className={`${panel} flex items-baseline gap-1 border-l-2 border-l-red-600 px-2.5 py-1.5 sm:gap-2 sm:px-3`}>
            <span className="font-display text-2xl font-black leading-none sm:text-4xl">P{hud.position}</span>
            <span className="text-xs font-bold text-white/45 sm:text-sm">/{hud.totalCars}</span>
          </div>
          <div className={`${panel} short-hide hidden w-44 overflow-hidden border-t-2 border-t-red-600/80 py-1 sm:block`}>
            {hud.tower.map((r, i) => (
              <div key={r.code + r.pos}>
                {i > 0 && r.pos - hud.tower[i - 1].pos > 1 && <div className="mx-2 my-0.5 border-t border-dashed border-white/15" />}
                <div className={`flex items-center gap-2 px-2 py-[3px] text-[13px] font-bold ${r.isPlayer ? "border-l-2 border-l-red-500 bg-white/[0.14]" : ""}`}>
                  <span className="w-5 text-right font-display text-[11px] text-white/55">{r.pos}</span>
                  <span className="h-3.5 w-1 rounded-sm" style={{ background: hex(r.color) }} />
                  <span className="tracking-wider">{r.code}</span>
                  <span className="ml-auto font-display text-[11px] tabular-nums text-white/60">
                    {r.pos === 1 ? "LEADER" : `+${r.gap.toFixed(1)}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
          {statusChips}
        </div>

        {/* centre: lap + lap time */}
        <div className="flex shrink-0 flex-col items-center">
          <div className={`${panel} flex flex-col items-center border-t-2 border-t-red-600 px-3 py-1.5 sm:flex-row sm:gap-3.5 sm:px-4 sm:py-2`}>
            <div className="text-center">
              <div className={label}>LAP</div>
              <div className="font-display text-lg font-black leading-none sm:text-xl">
                {hud.lap}<span className="text-white/40">/{hud.totalLaps}</span>
              </div>
            </div>
            <div className="mt-1 font-display text-[11px] font-bold tabular-nums leading-none text-white/80 sm:mt-0 sm:border-l sm:border-white/20 sm:pl-3.5 sm:text-base sm:leading-normal sm:text-white">
              {fmtTime(hud.lapTime)}
            </div>
          </div>
        </div>

        {/* right: touch buttons + minimap (desktop has buttons bottom-right) */}
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {touch ? (
            <>
              {touchTopControls}
              <div className={`${panel} p-1`}><Minimap track={track} dots={hud.dots} small /></div>
            </>
          ) : (
            <>
              <div className={`${panel} short-hide hidden w-44 px-3 py-2 md:block`}>
                {[
                  ["LAST", fmtTime(hud.lastLap), hud.lastLap > 0 ? "text-white" : "text-white/30"],
                  ["BEST", fmtTime(hud.bestLap), hud.bestLap > 0 ? "text-emerald-400" : "text-white/30"],
                  ["RACE", fmtTime(hud.raceTime), "text-white/75"],
                ].map(([l, v, c]) => (
                  <div key={l} className="flex items-baseline justify-between">
                    <span className={label}>{l}</span>
                    <span className={`font-display text-sm font-bold tabular-nums ${c}`}>{v}</span>
                  </div>
                ))}
              </div>
              <div className={`${panel} p-1`}><Minimap track={track} dots={hud.dots} /></div>
            </>
          )}
        </div>
      </div>

      {/* ---- centre overlays (start lights, GO, messages, wrong way) — clear of the top bar */}
      <div className="pointer-events-none absolute left-1/2 top-[116px] flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col items-center gap-2 text-center sm:top-[92px]">
        {hud.lights >= 0 && (
          <div className="flex flex-col items-center gap-1.5 rounded-lg border border-white/15 bg-[#090a0d]/90 px-3 py-2.5 shadow-2xl sm:px-5 sm:py-3">
            <div className="text-[9px] font-bold tracking-[0.26em] text-white/45">STANDING START</div>
            <div className="flex gap-2 sm:gap-3.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-5 w-5 rounded-full border-2 border-white/15 transition-all duration-100 sm:h-10 sm:w-10"
                  style={i < hud.lights ? { background: "#ff1a1a", boxShadow: "0 0 24px rgba(255,26,26,0.95)" } : { background: "#220707" }}
                />
              ))}
            </div>
          </div>
        )}
        {hud.go && (
          <div className="go-flash font-display text-5xl font-black italic tracking-wider text-emerald-400 drop-shadow-[0_0_24px_rgba(34,255,120,0.8)] sm:text-8xl">
            GO!
          </div>
        )}
        {msg && !hud.go && (
          <div key={msg.id} className={`fade-up max-w-[210px] sm:max-w-full rounded-md border bg-black/75 px-3 py-1.5 text-center backdrop-blur-sm ${TONES[msg.tone]}`}>
            <div className="font-display text-xs font-black tracking-[0.12em] sm:text-base sm:tracking-[0.18em]">{msg.text}</div>
            {msg.sub && <div className="font-display text-xs font-bold tabular-nums opacity-90">{msg.sub}</div>}
          </div>
        )}
        {hud.wrongWay && (
          <div className="blink-warn rounded-md bg-red-600 px-3 py-1.5 font-display text-xs font-black tracking-[0.14em] sm:text-sm sm:tracking-[0.2em]">WRONG WAY</div>
        )}
      </div>

      <Dashboard hud={hud} touch={touch} />
    </div>
  );
}
