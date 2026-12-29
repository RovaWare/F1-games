import { useMemo } from "react";
import { getTrackData } from "../game/tracks";

/** SVG outline of a circuit with the start/finish marker. */
export default function TrackMap({ trackId, color, width = 220, height = 130 }: { trackId: string; color: string; width?: number; height?: number }) {
  const { path, sx, sy } = useMemo(() => {
    const t = getTrackData(trackId);
    const pad = 10;
    const s = Math.min((width - pad * 2) / (t.maxX - t.minX), (height - pad * 2) / (t.maxZ - t.minZ));
    const ox = (width - (t.maxX - t.minX) * s) / 2 - t.minX * s;
    const oz = (height - (t.maxZ - t.minZ) * s) / 2 - t.minZ * s;
    const pts = t.outline(5);
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${(p.x * s + ox).toFixed(1)} ${(p.z * s + oz).toFixed(1)}`).join(" ") + " Z";
    return { path: d, sx: t.px[0] * s + ox, sy: t.pz[0] * s + oz };
  }, [trackId, width, height]);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="max-w-full">
      <path d={path} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={7} strokeLinejoin="round" />
      <path d={path} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
      <rect x={sx - 3.5} y={sy - 3.5} width={7} height={7} fill="#fff" />
    </svg>
  );
}
