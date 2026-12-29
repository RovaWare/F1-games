import rovaMark from "../assets/rovaware-logo.png";

/** Official RovaWare lockup as on rovaware.com: R mark · divider · ROVA (white) WARE (blue), with optional monochrome variant for in-game overlays. */
export default function RovaLogo({ size = 36, className = "", tone = "brand" }: { size?: number; className?: string; tone?: "brand" | "mono" }) {
  const fontSize = Math.max(12, Math.round(size * 0.53));
  return (
    <span className={`inline-flex select-none items-center ${className}`}>
      <img
        src={rovaMark}
        alt="RovaWare"
        width={size}
        height={size}
        draggable={false}
        className="block shrink-0"
        style={{ width: size, height: size, objectFit: "contain" }}
      />
      <span aria-hidden className="mx-2 inline-block w-px shrink-0 bg-white/25" style={{ height: Math.round(size * 0.56) }} />
      <span
        className="font-brand inline-block whitespace-nowrap font-extrabold uppercase tracking-[0.04em] text-white"
        style={{ fontSize, lineHeight: 1.05 }}
      >
        ROVA<span style={{ color: tone === "mono" ? "rgba(255,255,255,0.58)" : "#4d8eff" }}>WARE</span>
      </span>
    </span>
  );
}
