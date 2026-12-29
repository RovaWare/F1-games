export function fmtTime(t: number): string {
  if (!t || t <= 0) return "-:--.---";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(3)}`;
}

export const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
