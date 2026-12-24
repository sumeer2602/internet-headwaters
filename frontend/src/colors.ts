export const TYPE_COLORS: Record<string, string> = {
  access: "#38bdf8",
  transit: "#f59e0b",
  hosting: "#a78bfa",
  education: "#34d399",
  government: "#f87171",
  enterprise: "#94a3b8",
  other: "#64748b",
  unknown: "#475569",
};

export const TYPE_LABELS: Record<string, string> = {
  access: "Access ISP",
  transit: "Transit",
  hosting: "Hosting / content",
  education: "Education",
  government: "Government",
  enterprise: "Enterprise",
  other: "Other",
  unknown: "Unknown",
};

export const LAYER_COLORS: Record<string, string> = {
  foreign: "#cbd5e1",
  gateway: "#f43f5e",
  edge: "#64748b",
};

export function layerColor(key: string): string {
  if (LAYER_COLORS[key]) return LAYER_COLORS[key];
  const depth = Number(key.replace("backbone", "")) || 1;
  const ramp = ["#fb923c", "#facc15", "#a3e635", "#4ade80", "#2dd4bf"];
  return ramp[Math.min(depth - 1, ramp.length - 1)];
}

export const STATE_OWNED = "#facc15";
export const EDGE_P2C = "rgba(148,163,184,0.28)";
export const EDGE_P2P = "rgba(245,158,11,0.35)";
export const DIM = "rgba(71,85,105,0.18)";

export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "k";
  return String(n);
}

export function pct(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || isNaN(x)) return "–";
  return (x * 100).toFixed(digits) + "%";
}

export function flag(cc: string | null | undefined): string {
  if (!cc || cc.length !== 2) return "";
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
