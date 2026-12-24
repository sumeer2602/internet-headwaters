// App state that lives in the URL, kept pure so it can be unit tested.
import type { Settings } from "./types";

export const DEFAULTS: Settings = {
  cc: "PK",
  mode: "geo",
  stubs: "bundle",
  p2p: true,
  sizeBy: "users",
  colorBy: "type",
  canvas: "hierarchy",
  bundle: false,
  vs: null,
};

/** `ccGiven` is false when the URL names no valid country, so the app may open on the visitor's own. */
export function readUrl(search: string): { settings: Settings; as: number | null; ccGiven: boolean } {
  const p = new URLSearchParams(search);
  const s: Settings = { ...DEFAULTS };
  const cc = (p.get("cc") ?? "").trim().toUpperCase();
  const ccGiven = /^[A-Z]{2}$/.test(cc);
  if (ccGiven) s.cc = cc;
  if (p.get("mode") === "reg") s.mode = "reg";
  const stubs = p.get("stubs");
  if (stubs === "all" || stubs === "none") s.stubs = stubs;
  if (p.get("p2p") === "0") s.p2p = false;
  if (p.get("size") === "v4") s.sizeBy = "v4";
  if (p.get("color") === "layer") s.colorBy = "layer";
  if (p.get("view") === "flow") s.canvas = "flow";
  if (p.get("bundle") === "1") s.bundle = true;
  const vs = (p.get("vs") ?? "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(vs) && vs !== s.cc) s.vs = vs;
  const raw = p.get("as");
  const as = raw && /^\d{1,10}$/.test(raw) ? Number(raw) : NaN;
  return { settings: s, as: Number.isFinite(as) && as > 0 && as < 2 ** 32 ? as : null, ccGiven };
}

export function urlFor(s: Settings, as: number | null): string {
  const p = new URLSearchParams();
  p.set("cc", s.cc);
  if (s.mode !== DEFAULTS.mode) p.set("mode", s.mode);
  if (s.stubs !== DEFAULTS.stubs) p.set("stubs", s.stubs);
  if (!s.p2p) p.set("p2p", "0");
  if (s.sizeBy !== DEFAULTS.sizeBy) p.set("size", s.sizeBy);
  if (s.colorBy !== DEFAULTS.colorBy) p.set("color", s.colorBy);
  if (s.canvas !== DEFAULTS.canvas) p.set("view", s.canvas);
  if (s.bundle) p.set("bundle", "1");
  if (s.vs && s.vs !== s.cc) p.set("vs", s.vs);
  if (as) p.set("as", String(as));
  return `?${p}`;
}

/** Human readable list of everything "Clear filters" would reset. The countries and canvas stay. */
export function activeFilters(s: Settings, highlightType: string | null, hasSelection: boolean): string[] {
  const f: string[] = [];
  if (s.mode !== DEFAULTS.mode) f.push("registered country");
  if (s.stubs !== DEFAULTS.stubs) f.push(s.stubs === "all" ? "all stubs" : "stubs hidden");
  if (s.p2p !== DEFAULTS.p2p) f.push("peering hidden");
  if (s.sizeBy !== DEFAULTS.sizeBy) f.push("size by addresses");
  if (s.colorBy !== DEFAULTS.colorBy) f.push("colour by layer");
  if (s.bundle !== DEFAULTS.bundle) f.push("edge bundling");
  if (highlightType) f.push("type highlight");
  if (hasSelection) f.push("selection");
  return f;
}

export function cleared(s: Settings): Settings {
  return { ...DEFAULTS, cc: s.cc, canvas: s.canvas, vs: s.vs };
}

export const RAIL_MIN = 220;
export function clampRail(w: number, windowWidth: number): number {
  const max = Math.max(RAIL_MIN, Math.min(720, Math.floor(windowWidth * 0.5)));
  if (!Number.isFinite(w)) return 272;
  return Math.round(Math.min(Math.max(w, RAIL_MIN), max));
}
