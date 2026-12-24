import type Sigma from "sigma";
import { FONT } from "./font";
import type { CountryView } from "./types";

function save(name: string, data: string, mime: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const base = (v: CountryView) => `internet-headwaters_${v.cc}_${v.snapshot}_${v.mode}`;

export function esc(s: unknown): string {
  const t = s === null || s === undefined ? "" : String(s);
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

const NODE_COLS = ["id", "kind", "asn", "name", "layer", "type", "geo_cc", "reg_cc", "org_name", "users", "v4", "cone", "foreign", "flags", "n_members"];

export function nodesCSV(v: CountryView): string {
  const rows = v.nodes.map((n) =>
    NODE_COLS.map((c) => esc(c === "flags" ? n.flags.join(";") : (n as Record<string, unknown>)[c])).join(","),
  );
  return [NODE_COLS.join(","), ...rows].join("\n");
}

export function edgesCSV(v: CountryView): string {
  return ["source,target,rel,weight", ...v.edges.map((e) => [esc(e.source), esc(e.target), e.rel, e.w].join(","))].join("\n");
}

export function exportCSV(v: CountryView) {
  save(`${base(v)}_nodes.csv`, nodesCSV(v), "text/csv");
  save(`${base(v)}_edges.csv`, edgesCSV(v), "text/csv");
}

export function exportJSON(v: CountryView) {
  save(`${base(v)}.json`, JSON.stringify(v), "application/json");
}

export function xml(s: unknown) {
  // Drop characters that XML 1.0 does not allow, then escape the five special ones.
  return String(s ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}

export function graphML(v: CountryView): string {
  const keys: [string, string, string][] = [
    ["asn", "node", "long"], ["name", "node", "string"], ["layer", "node", "string"], ["type", "node", "string"],
    ["geo_cc", "node", "string"], ["users", "node", "long"], ["v4", "node", "long"], ["foreign", "node", "boolean"],
    ["x", "node", "double"], ["y", "node", "double"], ["rel", "edge", "string"], ["weight", "edge", "int"],
  ];
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">',
    ...keys.map(([k, f, t]) => `<key id="${k}" for="${f}" attr.name="${k}" attr.type="${t}"/>`),
    `<graph id="${v.cc}" edgedefault="directed">`,
  ];
  for (const n of v.nodes) {
    out.push(
      `<node id="${xml(n.id)}">` +
        ["asn", "name", "layer", "type", "geo_cc", "users", "v4", "foreign", "x", "y"]
          .map((k) => {
            const val = (n as Record<string, unknown>)[k];
            return val === null || val === undefined ? "" : `<data key="${k}">${xml(val)}</data>`;
          })
          .join("") +
        "</node>",
    );
  }
  v.edges.forEach((e, i) =>
    out.push(`<edge id="e${i}" source="${xml(e.source)}" target="${xml(e.target)}"><data key="rel">${e.rel}</data><data key="weight">${e.w}</data></edge>`),
  );
  out.push("</graph>", "</graphml>");
  return out.join("\n");
}

export function exportGraphML(v: CountryView) {
  save(`${base(v)}.graphml`, graphML(v), "application/xml");
}

export async function exportPNG(r: Sigma | null, v: CountryView) {
  if (!r) return;
  // Loaded on demand: it pulls in WebGL code that is only needed for this one action.
  const { downloadAsPNG } = await import("@sigma/export-image");
  await downloadAsPNG(r, { fileName: base(v), backgroundColor: "#0b1220", width: 2400, height: 1600 });
}

/** Self contained SVG of the flow view: copy the computed text styles inline so it renders anywhere. */
export function flowSVGString(svg: SVGSVGElement | Element | null): string | null {
  if (!svg) return null;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const src = svg.querySelectorAll("text, tspan");
  const dst = clone.querySelectorAll("text, tspan");
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const d = dst[i] as SVGElement;
    for (const prop of ["fill", "font-size", "font-weight", "letter-spacing", "text-transform", "stroke", "stroke-width", "paint-order"]) {
      const val = cs.getPropertyValue(prop);
      if (val) d.style.setProperty(prop, val);
    }
  });
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("style", `background:#0b1220;font-family:${FONT.replace(/"/g, "'")}`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`;
}

export function exportFlowSVG(svg: Element | null, v: CountryView) {
  const s = flowSVGString(svg);
  if (s) save(`${base(v)}_flow.svg`, s, "image/svg+xml");
}
