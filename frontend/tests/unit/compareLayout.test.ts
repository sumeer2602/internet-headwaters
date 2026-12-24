import { describe, expect, it } from "vitest";
import afpk from "../fixtures/compare_AF_PK.json";
import uscn from "../fixtures/compare_US_CN.json";
import { compareLayout } from "../../src/compareLayout";
import type { CompareT } from "../../src/types";

const cases: [string, CompareT][] = [["AF-PK", afpk as CompareT], ["US-CN", uscn as CompareT]];
const sizes: [number, number][] = [[1200, 760], [1440, 860], [1000, 560], [820, 520]];

describe("comparison layout", () => {
  for (const [name, c] of cases)
    for (const [w, h] of sizes) {
      it(`${name} at ${w}x${h}: boxes fit, columns do not overlap, ribbons conserve`, () => {
        const L = compareLayout(c, w, h);
        expect(L.k).toBeGreaterThan(0);
        const all = [...L.exits.a, ...L.exits.b, ...L.middle];
        for (const b of all) {
          expect(Number.isFinite(b.y) && Number.isFinite(b.h)).toBe(true);
          expect(b.y).toBeGreaterThanOrEqual(0);
          expect(b.y + b.h).toBeLessThanOrEqual(h + 1);
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.x + b.w).toBeLessThanOrEqual(w);
        }
        // Columns left to right, with room for ribbons between them.
        expect(L.cols.a + 12).toBeLessThan(L.cols.mid);
        expect(L.cols.mid + L.cols.midW).toBeLessThan(L.cols.b);
        // No two boxes in one column overlap.
        for (const col of [L.exits.a, L.exits.b, L.middle]) {
          const s = [...col].sort((p, q) => p.y - q.y);
          for (let i = 1; i < s.length; i++) expect(s[i].y).toBeGreaterThanOrEqual(s[i - 1].y + s[i - 1].h - 0.01);
        }
        // Every link is drawn once, and a box's attachment span holds exactly its ribbons.
        expect(L.ribbons.length).toBe(c.links.length);
        for (const m of L.middle) {
          expect(m.ha).toBeLessThanOrEqual(m.h + 0.01);
          expect(m.hb).toBeLessThanOrEqual(m.h + 0.01);
          for (const side of ["a", "b"] as const) {
            const sum = L.ribbons.filter((r) => r.side === side && r.target === m.node.id).reduce((s, r) => s + r.value, 0);
            expect(sum * L.k).toBeCloseTo(side === "a" ? m.ha : m.hb, 3);
          }
        }
        for (const r of L.ribbons) expect(r.d).toMatch(/^M[\d.]+,[\d.]+C.*Z$/);
        // The same share is the same height on both sides.
        expect(L.middle[0].ha / Math.max(L.middle[0].node.a_share, 1e-9)).toBeCloseTo(L.k, 3);
      });
    }

  it("labels the three upstream groups with country names", () => {
    const L = compareLayout(afpk as CompareT, 1200, 760);
    expect(L.captions.map((x) => x.text)).toEqual(["Only Afghanistan", "Both", "Only Pakistan"]);
  });

  it("keeps working when one side has no data or there is nothing at all", () => {
    const c = structuredClone(afpk) as CompareT;
    c.exits.b = [];
    c.links = c.links.filter((l) => l.side === "a");
    c.middle = c.middle.map((m) => ({ ...m, b_share: 0 }));
    const L = compareLayout(c, 1200, 760);
    expect(L.exits.b).toEqual([]);
    expect(L.ribbons.every((r) => r.side === "a")).toBe(true);
    const empty = compareLayout({ ...c, exits: { a: [], b: [] }, middle: [], links: [] }, 1200, 760);
    expect(empty.middle).toEqual([]);
    expect(empty.ribbons).toEqual([]);
  });
});
