// Layout of the comparison flow: country A's exit networks on the left, country B's on the right,
// and the foreign upstreams they reach in the middle. Kept free of React and the DOM so it can be unit tested.
import type { CompareExit, CompareMid, CompareT } from "./types";

export type ExitBox = { side: "a" | "b"; node: CompareExit; x: number; y: number; w: number; h: number };
export type MidBox = { node: CompareMid; x: number; y: number; w: number; h: number; ha: number; hb: number };
export type Ribbon = { side: "a" | "b"; source: string; target: string; value: number; d: string; y0: number; y1: number };
export type Caption = { text: string; x: number; y: number };
export type CompareLayout = {
  k: number; // pixels per 100% of a country
  exits: { a: ExitBox[]; b: ExitBox[] };
  middle: MidBox[];
  ribbons: Ribbon[];
  captions: Caption[];
  cols: { a: number; mid: number; b: number; midW: number };
};

export type LayoutOpts = { top: number; bottom: number; labelW: number; barW: number; midW: number; pad: number; groupGap: number; minMid: number; minExit: number };
export const DEFAULT_OPTS: LayoutOpts = { top: 40, bottom: 16, labelW: 190, barW: 12, midW: 250, pad: 6, groupGap: 20, minMid: 20, minExit: 2 };

const GROUP_TEXT: Record<string, (a: string, b: string) => string> = {
  a_only: (a) => `Only ${a}`,
  shared: () => "Both",
  b_only: (_, b) => `Only ${b}`,
  other: () => "",
  none: () => "",
};

function ribbonPath(x0: number, t0: number, b0: number, x1: number, t1: number, b1: number): string {
  const xm = (x0 + x1) / 2;
  const f = (n: number) => n.toFixed(1);
  return `M${f(x0)},${f(t0)}C${f(xm)},${f(t0)} ${f(xm)},${f(t1)} ${f(x1)},${f(t1)}L${f(x1)},${f(b1)}C${f(xm)},${f(b1)} ${f(xm)},${f(b0)} ${f(x0)},${f(b0)}Z`;
}

export function compareLayout(c: CompareT, width: number, height: number, opts: Partial<LayoutOpts> = {}): CompareLayout {
  const o = { ...DEFAULT_OPTS, ...opts };
  // Narrow screens: shrink the middle column and the label space before the ribbons get too short.
  const spare = width - 2 * (o.labelW + o.barW) - o.midW;
  if (spare < 220) {
    const cut = Math.min(220 - spare, o.midW - 170 + 2 * (o.labelW - 130));
    const midCut = Math.min(o.midW - 170, cut / 2);
    o.midW -= Math.max(midCut, 0);
    o.labelW -= Math.max((cut - midCut) / 2, 0);
  }
  const avail = Math.max(height - o.top - o.bottom, 60);
  const xa = o.labelW; // left edge of A's bars
  const xb = width - o.labelW - o.barW; // left edge of B's bars
  const xm = (xa + o.barW + xb) / 2 - o.midW / 2; // left edge of the middle boxes

  const mids = c.middle;
  const nGroups = new Set(mids.map((m) => m.group)).size;
  // Short screens with many upstreams: shrink the gaps and the minimum box height together until they fit.
  {
    const need = mids.length * o.minMid + o.pad * Math.max(mids.length - 1, 0) + o.groupGap * Math.max(nGroups - 1, 0);
    const room = avail * 0.85;
    if (need > room && need > 0) {
      const f = room / need;
      o.minMid *= f;
      o.pad *= f;
      o.groupGap = Math.max(o.groupGap * f, 12);
    }
  }
  const fixedMid = o.pad * Math.max(mids.length - 1, 0) + o.groupGap * Math.max(nGroups - 1, 0);
  const sumMax = mids.reduce((s, m) => s + Math.max(m.a_share, m.b_share), 0);

  // Pixels per 100%: the same for every column, so a share looks the same size on both sides.
  let k = sumMax > 0 ? Math.max((avail - fixedMid) / sumMax, 0) : avail;
  for (let i = 0; i < 6; i++) {
    const used = fixedMid + mids.reduce((s, m) => s + Math.max(o.minMid, Math.max(m.a_share, m.b_share) * k), 0);
    if (used <= avail + 0.5 || k <= 0) break;
    k *= Math.max((avail - fixedMid - mids.length * 0.5) / (used - fixedMid), 0.1);
  }
  for (const side of ["a", "b"] as const) {
    const n = c.exits[side].length;
    const sum = c.exits[side].reduce((s, x) => s + x.share, 0);
    if (n && sum > 0) k = Math.min(k, (avail - o.pad * (n - 1) - n * o.minExit) / sum);
  }
  k = Math.max(k, 1);

  const exits = { a: [] as ExitBox[], b: [] as ExitBox[] };
  for (const side of ["a", "b"] as const) {
    const list = c.exits[side];
    const hs = list.map((x) => Math.max(o.minExit, x.share * k));
    const total = hs.reduce((s, h) => s + h, 0) + o.pad * Math.max(list.length - 1, 0);
    let y = o.top + Math.max((avail - total) / 2, 0);
    list.forEach((x, i) => {
      exits[side].push({ side, node: x, x: side === "a" ? xa : xb, y, w: o.barW, h: hs[i] });
      y += hs[i] + o.pad;
    });
  }

  const middle: MidBox[] = [];
  const captions: Caption[] = [];
  const mh = mids.map((m) => Math.max(o.minMid, Math.max(m.a_share, m.b_share) * k));
  const midTotal = mh.reduce((s, h) => s + h, 0) + fixedMid;
  let y = o.top + Math.max((avail - midTotal) / 2, 0);
  let lastGroup: string | null = null;
  mids.forEach((m, i) => {
    if (lastGroup !== null && m.group !== lastGroup) y += o.groupGap;
    if (m.group !== lastGroup) {
      const text = GROUP_TEXT[m.group]?.(c.a.name, c.b.name) ?? "";
      if (text) captions.push({ text, x: xm + o.midW / 2, y: y - 5 });
    }
    lastGroup = m.group;
    middle.push({ node: m, x: xm, y, w: o.midW, h: mh[i], ha: m.a_share * k, hb: m.b_share * k });
    y += mh[i] + o.pad;
  });

  // Ribbons: stack each node's links in the order of the node at the other end, so they do not cross inside a node.
  const exitBy = new Map<string, ExitBox>();
  for (const e of [...exits.a, ...exits.b]) exitBy.set(e.node.id, e);
  const midBy = new Map(middle.map((m) => [m.node.id, m]));
  const centre = (b: { y: number; h: number }) => b.y + b.h / 2;
  const ribbons: Ribbon[] = [];
  for (const side of ["a", "b"] as const) {
    const links = c.links.filter((l) => l.side === side && exitBy.has(l.source) && midBy.has(l.target));
    const atExit = new Map<string, number>();
    const atMid = new Map<string, number>();
    const byExitOrder = [...links].sort((p, q) => centre(midBy.get(p.target)!) - centre(midBy.get(q.target)!));
    const exitOff = new Map<typeof links[number], number>();
    for (const l of byExitOrder) {
      const off = atExit.get(l.source) ?? 0;
      exitOff.set(l, off);
      atExit.set(l.source, off + l.value * k);
    }
    const byMidOrder = [...links].sort((p, q) => centre(exitBy.get(p.source)!) - centre(exitBy.get(q.source)!));
    for (const l of byMidOrder) {
      const e = exitBy.get(l.source)!;
      const m = midBy.get(l.target)!;
      const th = l.value * k;
      // Exit bars may be stretched to the minimum height; spread the links over the bar in that case.
      const eScale = e.node.share * k > 0 ? e.h / (e.node.share * k) : 1;
      const t0 = e.y + exitOff.get(l)! * eScale;
      const b0 = t0 + th * eScale;
      const span = side === "a" ? m.ha : m.hb;
      const off = atMid.get(l.target) ?? 0;
      atMid.set(l.target, off + th);
      const t1 = m.y + (m.h - span) / 2 + off;
      const b1 = t1 + th;
      const x0 = side === "a" ? e.x + e.w : e.x;
      const x1 = side === "a" ? m.x : m.x + m.w;
      ribbons.push({ side, source: l.source, target: l.target, value: l.value, d: ribbonPath(x0, t0, b0, x1, t1, b1), y0: (t0 + b0) / 2, y1: (t1 + b1) / 2 });
    }
  }
  return { k, exits, middle, ribbons, captions, cols: { a: xa, mid: xm, b: xb, midW: o.midW } };
}
