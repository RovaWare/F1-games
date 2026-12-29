import type { HUDData } from "../game/engine";

/** Digital race dash. All values come from the engine snapshot; it holds no state. */

const tempColor = (t: number) => (t < 65 ? "#4aa3ff" : t < 74 ? "#59d0c8" : t < 108 ? "#2fd673" : t < 120 ? "#ffc81f" : "#ff3b28");
const brakeColor = (t: number) => (t < 250 ? "#4aa3ff" : t < 780 ? "#2fd673" : t < 930 ? "#ffc81f" : "#ff3b28");
const cap = "text-[10px] font-semibold leading-none tracking-[0.12em] text-white/55";
const LEDS = 15;

function Tyre({ temp, wear, right }: { temp: number; wear: number; right?: boolean }) {
  const c = tempColor(temp);
  return (
    <div className={`flex shrink-0 items-center gap-1.5 ${right ? "flex-row-reverse text-right" : ""}`}>
      <div className="relative h-[34px] w-[14px] shrink-0 overflow-hidden rounded-[4px] border" style={{ borderColor: c, background: "rgba(255,255,255,0.06)" }}>
        <div className="absolute inset-x-0 bottom-0" style={{ height: `${wear * 100}%`, background: c, opacity: 0.85 }} />
      </div>
      <div className="w-[32px] shrink-0 leading-none">
        <div className="font-display text-[15px] font-bold tabular-nums">{Math.round(temp)}°</div>
        <div className="mt-1 text-[11px] font-semibold tabular-nums text-white/60">{Math.round(wear * 100)}%</div>
      </div>
    </div>
  );
}

function Meter({ label, value, text, color }: { label: string; value: number; text: string; color: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className={cap}>{label}</span>
        <span className="whitespace-nowrap font-display text-[13px] font-bold leading-none tabular-nums">{text}</span>
      </div>
      <div className="mt-1 h-[7px] overflow-hidden rounded-[2px] bg-white/10">
        <div className="h-full" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
      </div>
    </div>
  );
}

function Drs({ state }: { state: HUDData["tel"]["drs"] }) {
  const cls = state === "OPEN" ? "border-[#20e070] bg-[#18c860] text-black" : state === "READY" ? "border-[#ffc81f] text-[#ffc81f]" : "border-white/15 text-white/35";
  return <div className={`rounded-[4px] border px-2 py-[3px] text-center font-display text-[13px] font-extrabold leading-none tracking-[0.1em] ${cls}`}>DRS</div>;
}

export default function Dashboard({ hud, touch }: { hud: HUDData; touch: boolean }) {
  const t = hud.tel;
  const lit = Math.round(Math.max(0, Math.min(1, (hud.rpm - 0.55) / 0.41)) * LEDS);
  const shift = hud.rpm > 0.955;
  const gear = hud.gear === -1 ? "R" : hud.speed < 2 && hud.throttle === 0 ? "N" : String(hud.gear);
  const ersColor = t.ers === "HARVEST" ? "#2fd673" : t.battery < 0.2 ? "#ff3b28" : "#ffc81f";
  // side modules only appear on non-touch wide desktops, so touch controls always own the corners
  const side = "dash-side hidden w-[204px] shrink-0 items-center px-3 py-2.5 lg:flex";

  const tyresInner = (
    <div className="flex w-full items-center justify-between gap-2">
      <div className="space-y-1.5">
        <Tyre temp={t.tyreTemp[0]} wear={t.tyreWear[0]} />
        <Tyre temp={t.tyreTemp[2]} wear={t.tyreWear[2]} />
      </div>
      <div className="flex shrink-0 flex-col items-center gap-1.5 text-center">
        <span className={cap}>BRK</span>
        {[t.brakeFront, t.brakeRear].map((b, i) => (
          <span key={i} className="whitespace-nowrap font-display text-[12px] font-bold leading-none tabular-nums" style={{ color: brakeColor(b) }}>
            {i ? "R" : "F"} {Math.round(b / 5) * 5}
          </span>
        ))}
      </div>
      <div className="space-y-1.5">
        <Tyre temp={t.tyreTemp[1]} wear={t.tyreWear[1]} right />
        <Tyre temp={t.tyreTemp[3]} wear={t.tyreWear[3]} right />
      </div>
    </div>
  );

  const energyInner = (
    <div className="flex w-full flex-col gap-2">
      <div className="flex items-center justify-between gap-1.5">
        <Drs state={t.drs} />
        <span className="whitespace-nowrap font-display text-[11px] font-bold tracking-[0.04em]" style={{ color: t.ers === "BALANCED" ? "rgba(255,255,255,0.5)" : ersColor }}>
          {t.ers === "DEPLOY" ? "DEPLOYING" : t.ers === "HARVEST" ? "CHARGING" : "ERS READY"}
        </span>
      </div>
      <Meter label="BATTERY" value={t.battery} text={`${Math.round(t.battery * 100)}%`} color={ersColor} />
      <Meter label="FUEL" value={t.fuelFrac} text={`${t.fuelKg.toFixed(1)} kg · ${t.fuelLaps.toFixed(1)} laps`} color={t.fuelLaps < 0.6 ? "#ff3b28" : "#f4f4f4"} />
    </div>
  );

  // Cockpit on desktop: tyre and energy modules sit in the corners, steering wheel screen carries gear/speed.
  if (hud.camera === 1 && !hud.finished) {
    return (
      <>
        {!touch && (
          <>
            <div className="dash dash-side carbon-weave absolute bottom-3 left-4 hidden w-[204px] px-3 py-2.5 lg:flex">{tyresInner}</div>
            <div className="dash dash-side carbon-weave absolute bottom-3 right-[148px] hidden w-[204px] px-3.5 py-2.5 lg:flex">{energyInner}</div>
          </>
        )}
        <div className={`dash dash-mini carbon-weave absolute left-1/2 flex -translate-x-1/2 items-center gap-2.5 px-3 py-1 ${touch ? "hud-cluster-touch" : "bottom-2"} lg:hidden`}>
          <span className="font-display text-3xl font-extrabold leading-none" style={{ color: shift ? "#ff2d1c" : "#ffc81f" }}>{gear}</span>
          <span className="w-14 text-right font-display text-3xl font-extrabold leading-none tabular-nums">{hud.speed}</span>
          <span className="text-[11px] font-semibold text-white/55">KM/H</span>
        </div>
      </>
    );
  }

  return (
    <div className={`absolute left-1/2 -translate-x-1/2 ${touch ? "hud-cluster-touch" : "bottom-2.5"}`}>
      <div className="dash carbon-weave flex items-stretch divide-x divide-white/10">
        {!touch && <div className={side}>{tyresInner}</div>}

        {/* rpm, gear, speed */}
        <div className="w-[286px] px-3 pb-2 pt-2 sm:w-[348px] sm:px-4">
          <div className="flex justify-between gap-[3px]">
            {Array.from({ length: LEDS }).map((_, i) => {
              const c = i < 5 ? "#23e06b" : i < 10 ? "#ff2d1c" : "#5b7bff";
              const on = i < lit;
              return <span key={i} className="h-[9px] flex-1 rounded-full" style={{ background: on ? c : "rgba(255,255,255,0.09)", boxShadow: on ? `0 0 8px ${c}` : undefined }} />;
            })}
          </div>
          <div className="mt-1.5 flex items-center gap-2.5 sm:gap-3">
            <div className="flex h-[58px] items-end gap-1" aria-hidden>
              {[[hud.throttle, "#23e06b"], [hud.brake, "#ff2d1c"]].map(([v, c], i) => (
                <div key={i} className="relative h-full w-[7px] overflow-hidden rounded-[2px] bg-white/10">
                  <div className="absolute inset-x-0 bottom-0" style={{ height: `${(v as number) * 100}%`, background: c as string }} />
                </div>
              ))}
            </div>
            <div
              className="flex h-[62px] w-[58px] items-center justify-center rounded-[5px] border font-display text-[54px] font-extrabold leading-none"
              style={shift ? { background: "#ff2d1c", borderColor: "#ff2d1c", color: "#fff" } : { background: "rgba(0,0,0,0.55)", borderColor: "rgba(255,255,255,0.14)", color: "#ffc81f" }}
            >
              {gear}
            </div>
            <div className="flex-1 text-right">
              <span className="font-display text-[60px] font-extrabold leading-[0.95] tabular-nums tracking-[-0.02em]">{hud.speed}</span>
              <span className="ml-1 text-[12px] font-semibold text-white/55 sm:ml-1.5">KM/H</span>
            </div>
          </div>
          <div className="relative mt-1 h-[8px] overflow-hidden rounded-[2px] bg-white/10">
            <div className="absolute inset-y-0 right-0 w-[6%] bg-[#ff2d1c]/45" />
            <div className="absolute inset-y-0 left-0" style={{ width: `${hud.rpm * 100}%`, background: shift ? "#ff2d1c" : "#f4f4f4" }} />
            {Array.from({ length: 11 }).map((_, i) => <span key={i} className="absolute inset-y-0 w-px bg-black/70" style={{ left: `${((i + 1) / 12) * 100}%` }} />)}
          </div>
          <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-semibold leading-none tabular-nums text-white/60 sm:text-[11px]">
            <span className="whitespace-nowrap"><b className="font-display text-[12px] text-white sm:text-[13px]">{Math.round((4000 + hud.rpm * 8500) / 10) * 10}</b> RPM</span>
            <span className="lg:hidden" style={{ color: ersColor }}>ERS {Math.round(t.battery * 100)}%</span>
            <span className="hidden min-[400px]:inline lg:hidden">FUEL {t.fuelKg.toFixed(1)}</span>
            <span className="lg:hidden" style={{ color: tempColor(Math.max(...t.tyreTemp)) }}>TYRE {Math.round(Math.max(...t.tyreTemp))}°</span>
            <span className={t.drs === "OPEN" ? "hidden font-extrabold text-[#23e06b] min-[380px]:inline lg:hidden" : t.drs === "READY" ? "hidden text-[#ffc81f] min-[380px]:inline lg:hidden" : "hidden lg:hidden"}>DRS</span>
            <span className="hidden lg:inline">LAP {hud.lap}/{hud.totalLaps}</span>
          </div>
        </div>

        {!touch && <div className={side}>{energyInner}</div>}
      </div>
    </div>
  );
}
