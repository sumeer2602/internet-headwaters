// Horizontal bands, one per layer, that tile the drawing from top to bottom. They are in graph
// coordinates (y grows downward, as in the API), so they scale and pan with the camera.
import type { CountryView } from "./types";

export type Band = {
  key: string;
  title: string;
  count: number;
  top: number; // upper edge
  bottom: number; // lower edge
  minY: number; // first row of nodes
  maxY: number; // last row of nodes
};

export function layerTitle(key: string): string {
  if (key === "foreign") return "Foreign";
  if (key === "gateway") return "Gateways";
  if (key === "edge") return "Edge";
  return `Backbone ${key.replace("backbone", "")}`;
}

/**
 * Each band runs from halfway to the previous layer to halfway to the next one, so every node sits
 * inside its own band and neighbouring bands meet without a gap or an overlap.
 */
export function layerBands(view: Pick<CountryView, "nodes" | "layers">): Band[] {
  const ext = new Map<string, [number, number]>();
  for (const n of view.nodes) {
    if (!Number.isFinite(n.y)) continue;
    const e = ext.get(n.layer);
    if (!e) ext.set(n.layer, [n.y, n.y]);
    else {
      if (n.y < e[0]) e[0] = n.y;
      if (n.y > e[1]) e[1] = n.y;
    }
  }
  const rows = view.layers
    .map((l) => {
      const e = ext.get(l.key) ?? (Number.isFinite(l.y) ? [l.y, l.y] : null);
      return e ? { key: l.key, count: l.count, minY: e[0], maxY: e[1] } : null;
    })
    .filter((r): r is { key: string; count: number; minY: number; maxY: number } => r !== null)
    .sort((a, b) => a.minY - b.minY);
  if (!rows.length) return [];

  // Gaps between consecutive layers; the outer bands get the same half gap as their neighbour.
  const gaps = rows.slice(1).map((r, i) => Math.max(r.minY - rows[i].maxY, 0));
  const fallback = gaps.length ? Math.max(...gaps) : 1;
  const half = (g: number | undefined) => (g && g > 0 ? g : fallback || 1) / 2;
  return rows.map((r, i) => ({
    key: r.key,
    title: layerTitle(r.key),
    count: r.count,
    minY: r.minY,
    maxY: r.maxY,
    top: i === 0 ? r.minY - half(gaps[0]) : (rows[i - 1].maxY + r.minY) / 2,
    bottom: i === rows.length - 1 ? r.maxY + half(gaps[gaps.length - 1]) : (r.maxY + rows[i + 1].minY) / 2,
  }));
}

/** "#rrggbb" to "rgba(r,g,b,a)". */
export function tint(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(148,163,184,${alpha})`;
  const v = parseInt(m[1], 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alpha})`;
}
