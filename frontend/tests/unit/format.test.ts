import { describe, expect, it } from "vitest";
import { shortName } from "../../src/names";
import { fmt, pct, flag, layerColor, TYPE_COLORS, TYPE_LABELS } from "../../src/colors";

describe("shortName", () => {
  it.each([
    ["Pakistan Telecommunication Company Limited", "Pakistan Telecommunication"],
    ["Cyber Internet Services (Pvt) Ltd.", "Cyber Internet Services"],
    ["Cloudflare, Inc.", "Cloudflare"],
    ["Transworld Associates (Pvt.) Ltd.", "Transworld Associates"],
    ["IX Peering for", "IX Peering"],
    ["Deutsche Telekom AG", "Deutsche Telekom"],
    ["Ltd", "Ltd"],
  ])("%s -> %s", (input, want) => {
    expect(shortName(input, 26)).toBe(want);
  });

  it("never exceeds the limit by more than an ellipsis and never returns junk", () => {
    const names = [
      "", " ", "A", "Supercalifragilisticexpialidociousnetworkoperator", "  spaced   out   name  ",
      "名前 ネットワーク 株式会社", "Ünïcødé Telekom GmbH & Co. KG", "(only parens)", "a, b; c", "Telecommunication Infrastructure Company",
    ];
    for (const n of names) {
      const s = shortName(n, 22);
      expect(typeof s).toBe("string");
      expect(s.length).toBeLessThanOrEqual(23);
      expect(s).toBe(s.trim());
    }
    expect(shortName(null)).toBe("");
    expect(shortName(undefined)).toBe("");
    expect(shortName("Telecommunication Infrastructure Company", 22)).toMatch(/^Telecommunication I/);
  });
});

describe("number formatting", () => {
  it("formats sizes", () => {
    expect(fmt(0)).toBe("0");
    expect(fmt(999)).toBe("999");
    expect(fmt(1500)).toBe("1.5k");
    expect(fmt(2_500_000)).toBe("2.5M");
    expect(fmt(3_100_000_000)).toBe("3.1B");
    expect(fmt(null)).toBe("–");
    expect(fmt(undefined)).toBe("–");
  });
  it("formats percentages", () => {
    expect(pct(0.1234)).toBe("12.3%");
    expect(pct(0.1234, 0)).toBe("12%");
    expect(pct(NaN)).toBe("–");
    expect(pct(null)).toBe("–");
  });
  it("makes flags only from two letter codes", () => {
    expect(flag("PK")).toBe("🇵🇰");
    expect(flag("pk")).toBe("🇵🇰");
    expect(flag("PAK")).toBe("");
    expect(flag(null)).toBe("");
  });
  it("has a colour and label for every type and every layer", () => {
    for (const t of Object.keys(TYPE_COLORS)) expect(TYPE_LABELS[t]).toBeTruthy();
    for (const k of ["foreign", "gateway", "edge", "backbone1", "backbone2", "backbone9", "backbone"]) {
      expect(layerColor(k)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
