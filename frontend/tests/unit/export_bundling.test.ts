import { describe, expect, it } from "vitest";
import { edgesCSV, esc, graphML, nodesCSV, xml, flowSVGString } from "../../src/export";
import { bundleAlpha, bundleCurves } from "../../src/bundling";
import type { CountryView } from "../../src/types";
import pk from "../fixtures/country_PK.json";
import bt from "../fixtures/country_BT.json";

const PK = pk as unknown as CountryView;
const BT = bt as unknown as CountryView;

// Minimal RFC 4180 parser, enough to check that our CSV round trips.
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

describe("CSV export", () => {
  it("escapes awkward values", () => {
    expect(esc('a "b", c')).toBe('"a ""b"", c"');
    expect(esc("line\nbreak")).toBe('"line\nbreak"');
    expect(esc("cr\rhere")).toBe('"cr\rhere"');
    expect(esc(null)).toBe("");
    expect(esc(0)).toBe("0");
  });

  it("round trips every node of a real country with a fixed column count", () => {
    for (const v of [PK, BT]) {
      const rows = parseCSV(nodesCSV(v));
      expect(rows.length).toBe(v.nodes.length + 1);
      const width = rows[0].length;
      for (const r of rows) expect(r.length).toBe(width);
      const names = new Set(rows.slice(1).map((r) => r[3]));
      for (const n of v.nodes) expect(names.has(n.name)).toBe(true);
      const e = parseCSV(edgesCSV(v));
      expect(e.length).toBe(v.edges.length + 1);
    }
  });

  it("survives hostile names", () => {
    const v = { ...BT, nodes: BT.nodes.map((n, i) => ({ ...n, name: i % 2 ? 'Evil, "Inc"\nLine2' : "=cmd|' /C calc'!A0" })) };
    const rows = parseCSV(nodesCSV(v));
    expect(rows.length).toBe(v.nodes.length + 1);
    expect(rows[2][3]).toBe('Evil, "Inc"\nLine2');
  });
});

describe("GraphML export", () => {
  it("is well formed XML with every node and edge", () => {
    for (const v of [PK, BT]) {
      const doc = new DOMParser().parseFromString(graphML(v), "application/xml");
      expect(doc.getElementsByTagName("parsererror").length).toBe(0);
      expect(doc.getElementsByTagName("node").length).toBe(v.nodes.length);
      expect(doc.getElementsByTagName("edge").length).toBe(v.edges.length);
    }
  });
  it("strips characters XML cannot hold", () => {
    expect(xml("a\u0000b\u0007c<&>")).toBe("abc&lt;&amp;&gt;");
    const v = { ...BT, nodes: BT.nodes.map((n) => ({ ...n, name: "bad\u0001name <x> & 'q'" })) };
    const doc = new DOMParser().parseFromString(graphML(v), "application/xml");
    expect(doc.getElementsByTagName("parsererror").length).toBe(0);
  });
});

describe("flow SVG export", () => {
  it("returns null without an svg and a standalone document with one", () => {
    expect(flowSVGString(null)).toBeNull();
    const host = document.createElement("div");
    host.innerHTML = '<svg width="10" height="10"><text class="flow-label">PTCL <tspan>47%</tspan></text></svg>';
    document.body.appendChild(host);
    const s = flowSVGString(host.querySelector("svg"))!;
    expect(s.startsWith("<?xml")).toBe(true);
    expect(s).toContain('xmlns="http://www.w3.org/2000/svg"');
    const doc = new DOMParser().parseFromString(s, "image/svg+xml");
    expect(doc.getElementsByTagName("parsererror").length).toBe(0);
  });
});

describe("edge bundling", () => {
  it("makes one curve per cross layer provider link, anchored on the nodes", () => {
    for (const v of [PK, BT]) {
      const layer = new Map(v.nodes.map((n) => [n.id, n.layer]));
      const want = v.edges.filter((e) => e.rel === "p2c" && layer.get(e.source) !== layer.get(e.target)).length;
      const curves = bundleCurves(v);
      expect(curves.length).toBe(want);
      const pos = new Map(v.nodes.map((n) => [n.id, [n.x, -n.y]]));
      for (const c of curves) {
        expect(c.pts[0]).toEqual(pos.get(c.s));
        expect(c.pts[3]).toEqual(pos.get(c.t));
        for (const [x, y] of c.pts) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        }
        const [lo, hi] = [Math.min(c.pts[0][1], c.pts[3][1]), Math.max(c.pts[0][1], c.pts[3][1])];
        expect(c.pts[1][1]).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(c.pts[2][1]).toBeLessThanOrEqual(hi + 1e-9);
      }
    }
  });

  it("shares a trunk for links from the same provider", () => {
    const curves = bundleCurves(PK);
    const bySource = new Map<string, Set<string>>();
    for (const c of curves) {
      if (!bySource.has(c.s)) bySource.set(c.s, new Set());
      bySource.get(c.s)!.add(c.pts[1][0].toFixed(6));
    }
    // Same provider and same target layer distance share the first control point x.
    for (const xs of bySource.values()) expect(xs.size).toBe(1);
  });

  it("strength 0 gives straight-ish curves and bad strengths are clamped", () => {
    const c0 = bundleCurves(BT, 0)[0];
    expect(c0.pts[1][0]).toBe(c0.pts[0][0]);
    expect(c0.pts[2][0]).toBe(c0.pts[3][0]);
    expect(() => bundleCurves(BT, 7)).not.toThrow();
    expect(() => bundleCurves(BT, -3)).not.toThrow();
  });

  it("handles empty views and picks lower alpha for dense ones", () => {
    expect(bundleCurves({ ...BT, nodes: [], edges: [] })).toEqual([]);
    expect(bundleAlpha(10)).toBeGreaterThan(bundleAlpha(5000));
    expect(bundleAlpha(5000)).toBeGreaterThan(bundleAlpha(50000));
  });
});
