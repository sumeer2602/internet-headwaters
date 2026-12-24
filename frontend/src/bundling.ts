// Edge bundling for the layered hierarchy.
//
// Each provider-to-customer link becomes a cubic curve. The first control point is pulled
// towards the centre of all of the provider's customers, the second towards the centre of all
// of the customer's providers. Links that leave the same provider therefore share a trunk, and
// links that arrive at the same customer merge before they land. Cheap (linear in edges) and
// stable, unlike force directed bundling.
import type { CountryView } from "./types";

export type Pt = [number, number];
export type Curve = { s: string; t: string; w: number; pts: [Pt, Pt, Pt, Pt] };

export function bundleCurves(view: CountryView, strength = 0.85): Curve[] {
  const pos = new Map<string, Pt>();
  const layer = new Map<string, string>();
  for (const n of view.nodes) {
    pos.set(n.id, [n.x, -n.y]);
    layer.set(n.id, n.layer);
  }
  const edges = view.edges.filter(
    (e) => e.rel === "p2c" && pos.has(e.source) && pos.has(e.target) && layer.get(e.source) !== layer.get(e.target),
  );
  const childSum = new Map<string, [number, number]>();
  const parentSum = new Map<string, [number, number]>();
  for (const e of edges) {
    const tx = pos.get(e.target)![0];
    const sx = pos.get(e.source)![0];
    const c = childSum.get(e.source) ?? [0, 0];
    childSum.set(e.source, [c[0] + tx, c[1] + 1]);
    const p = parentSum.get(e.target) ?? [0, 0];
    parentSum.set(e.target, [p[0] + sx, p[1] + 1]);
  }
  const b = Math.min(Math.max(strength, 0), 1);
  return edges.map((e) => {
    const [sx, sy] = pos.get(e.source)!;
    const [tx, ty] = pos.get(e.target)!;
    const [cs, cn] = childSum.get(e.source)!;
    const [ps, pn] = parentSum.get(e.target)!;
    const cx = cs / cn;
    const px = ps / pn;
    const p1: Pt = [sx + (cx - sx) * b, sy + (ty - sy) * 0.33];
    const p2: Pt = [tx + (px - tx) * b, sy + (ty - sy) * 0.67];
    return { s: e.source, t: e.target, w: e.w, pts: [[sx, sy], p1, p2, [tx, ty]] };
  });
}

/** Stroke alpha for bundled curves, lower for denser countries so trunks still read. */
export function bundleAlpha(nCurves: number): number {
  if (nCurves <= 2000) return 0.22;
  if (nCurves <= 8000) return 0.12;
  return 0.06;
}
