import { describe, expect, it } from "vitest";
import pk from "../fixtures/country_PK.json";
import bt from "../fixtures/country_BT.json";
import { layerBands, layerTitle, tint } from "../../src/rulers";
import type { CountryView } from "../../src/types";

describe("layer bands", () => {
  for (const [name, v] of [["PK", pk], ["BT", bt]] as const) {
    it(`tile ${name} top to bottom and hold every node`, () => {
      const view = v as unknown as CountryView;
      const bands = layerBands(view);
      expect(bands.length).toBe(new Set(view.nodes.map((n) => n.layer)).size);
      for (let i = 0; i < bands.length; i++) {
        expect(bands[i].top).toBeLessThan(bands[i].bottom);
        if (i) expect(bands[i].top).toBeCloseTo(bands[i - 1].bottom, 9);
      }
      for (const n of view.nodes) {
        const b = bands.find((x) => x.key === n.layer)!;
        expect(n.y).toBeGreaterThan(b.top);
        expect(n.y).toBeLessThan(b.bottom);
      }
      expect(bands[0].key).toBe("foreign");
      expect(bands[bands.length - 1].key).toBe("edge");
    });
  }

  it("handles one layer, empty views, NaN positions and layers without nodes", () => {
    const one = layerBands({ nodes: [{ layer: "edge", y: 5 }] as never, layers: [{ key: "edge", y: 5, count: 1 }] as never });
    expect(one).toHaveLength(1);
    expect(one[0].top).toBeLessThan(5);
    expect(one[0].bottom).toBeGreaterThan(5);
    expect(layerBands({ nodes: [], layers: [] })).toEqual([]);
    const odd = layerBands({
      nodes: [{ layer: "gateway", y: NaN }, { layer: "edge", y: 10 }] as never,
      layers: [{ key: "gateway", y: 0, count: 1 }, { key: "edge", y: 10, count: 1 }] as never,
    });
    expect(odd.map((b) => b.key)).toEqual(["gateway", "edge"]);
    expect(odd[0].bottom).toBeCloseTo(5);
  });

  it("names and tints layers", () => {
    expect(layerTitle("backbone3")).toBe("Backbone 3");
    expect(layerTitle("gateway")).toBe("Gateways");
    expect(tint("#f43f5e", 0.2)).toBe("rgba(244,63,94,0.2)");
    expect(tint("nope", 0.1)).toBe("rgba(148,163,184,0.1)");
  });
});
