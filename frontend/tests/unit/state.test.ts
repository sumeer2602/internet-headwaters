import { describe, expect, it } from "vitest";
import { DEFAULTS, activeFilters, clampRail, cleared, readUrl, urlFor, RAIL_MIN } from "../../src/state";
import type { Settings } from "../../src/types";

const combos: Settings[] = [];
for (const mode of ["geo", "reg"] as const)
  for (const stubs of ["bundle", "all", "none"] as const)
    for (const p2p of [true, false])
      for (const sizeBy of ["users", "v4"] as const)
        for (const colorBy of ["type", "layer"] as const)
          for (const canvas of ["hierarchy", "flow"] as const)
            for (const bundle of [false, true])
              combos.push({ cc: "IR", mode, stubs, p2p, sizeBy, colorBy, canvas, bundle, vs: bundle ? "AF" : null });

describe("URL state", () => {
  it("round trips every combination of settings and selection", () => {
    expect(combos.length).toBe(192);
    for (const s of combos) {
      for (const as of [null, 17557]) {
        const back = readUrl(urlFor(s, as));
        expect(back.settings).toEqual(s);
        expect(back.as).toBe(as);
      }
    }
  });

  it("reads the comparison country and drops it when it equals the main one or is junk", () => {
    expect(readUrl("?cc=PK&view=flow&vs=af").settings.vs).toBe("AF");
    expect(readUrl("?cc=PK&vs=PK").settings.vs).toBeNull();
    for (const q of ["?vs=", "?vs=AFG", "?vs=1A", "?vs=%3Cs%3E"]) expect(readUrl(q).settings.vs).toBeNull();
    expect(urlFor({ ...DEFAULTS, vs: "PK" }, null)).toBe("?cc=PK");
    expect(cleared({ ...DEFAULTS, cc: "AF", vs: "PK", bundle: true }).vs).toBe("PK");
  });

  it("keeps default URLs short", () => {
    expect(urlFor(DEFAULTS, null)).toBe("?cc=PK");
  });

  it("falls back to defaults on junk", () => {
    const junk = [
      "", "?", "?cc=", "?cc=PAK", "?cc=1A", "?cc=<script>", "?mode=evil", "?stubs=ALL", "?p2p=false",
      "?size=foo", "?color=red", "?view=map", "?bundle=yes", "?as=-1", "?as=abc", "?as=1e5", "?as=99999999999",
      "?as=0", "?cc=pk%00", "?cc=%F0%9F%87%B5",
    ];
    for (const q of junk) {
      const r = readUrl(q);
      expect(r.settings.mode).toMatch(/^(geo|reg)$/);
      expect(["bundle", "all", "none"]).toContain(r.settings.stubs);
      expect(r.settings.cc).toMatch(/^[A-Z]{2}$/);
      expect(r.as === null || (Number.isInteger(r.as) && r.as > 0)).toBe(true);
    }
    expect(readUrl("?cc=PAK").settings.cc).toBe("PK");
    expect(readUrl("?cc=de").settings.cc).toBe("DE");
    expect(readUrl("?as=1e5").as).toBeNull();
    expect(readUrl("?as=4294967295").as).toBe(4294967295);
    expect(readUrl("?as=4294967296").as).toBeNull();
  });
});

describe("filters", () => {
  it("lists nothing for defaults and everything when all are set", () => {
    expect(activeFilters(DEFAULTS, null, false)).toEqual([]);
    const all: Settings = { ...DEFAULTS, mode: "reg", stubs: "all", p2p: false, sizeBy: "v4", colorBy: "layer", bundle: true };
    expect(activeFilters(all, "hosting", true)).toHaveLength(8);
    expect(activeFilters({ ...DEFAULTS, stubs: "none" }, null, false)).toEqual(["stubs hidden"]);
  });

  it("clear keeps the countries and canvas, resets the rest", () => {
    const s: Settings = { cc: "IR", mode: "reg", stubs: "none", p2p: false, sizeBy: "v4", colorBy: "layer", canvas: "flow", bundle: true, vs: "AF" };
    expect(cleared(s)).toEqual({ ...DEFAULTS, cc: "IR", canvas: "flow", vs: "AF" });
    expect(activeFilters(cleared(s), null, false)).toEqual([]);
  });
});

describe("panel width", () => {
  it("clamps to a sane range", () => {
    expect(clampRail(10, 1512)).toBe(RAIL_MIN);
    expect(clampRail(5000, 1512)).toBe(720);
    expect(clampRail(5000, 1000)).toBe(500);
    expect(clampRail(300, 1512)).toBe(300);
    expect(clampRail(NaN, 1512)).toBe(272);
    expect(clampRail(300, 300)).toBe(RAIL_MIN);
  });
});
