import { useEffect, useRef } from "react";
import Graph from "graphology";
import Sigma from "sigma";
import { createNodeBorderProgram } from "@sigma/node-border";
import type { CountryView, NodeT, Settings } from "../types";
import { DIM, EDGE_P2P, STATE_OWNED, TYPE_COLORS, layerColor } from "../colors";
import { shortName } from "../names";
import { bundleAlpha, bundleCurves } from "../bundling";
import { FONT } from "../font";
import { layerBands, tint } from "../rulers";

const NodeBorderProgram = createNodeBorderProgram({
  borders: [
    { size: { attribute: "borderSize", defaultValue: 0 }, color: { attribute: "borderColor" } },
    { size: { fill: true }, color: { attribute: "color" } },
  ],
});

type Props = {
  view: CountryView;
  colorBy: Settings["colorBy"];
  bundle: boolean;
  selected: string | null;
  highlightType: string | null;
  onSelect: (n: NodeT | null) => void;
  onRenderer?: (r: Sigma | null) => void;
  focusRequest: { id: string; seq: number } | null;
};

const LABELS_PER_LAYER: Record<string, number> = { foreign: 5, gateway: 6, edge: 4 };
export const GUTTER = 124;

type Disp = { x: number; y: number; size: number; label?: string | null; labelPos?: string; forceLabel?: boolean; hoverLabel?: string };
type Box = [number, number, number, number];

// Label boxes drawn in the current frame; cleared before each render so labels never overlap.
let drawn: Box[] = [];
const overlaps = (b: Box) => drawn.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);

function drawLabel(ctx: CanvasRenderingContext2D, d: Disp) {
  if (!d.label) return;
  const fs = d.forceLabel ? 12 : 11;
  ctx.font = `${d.forceLabel ? 600 : 500} ${fs}px ${FONT}`;
  const w = ctx.measureText(d.label).width;
  const spots: Record<string, [number, number]> = {
    above: [d.x - w / 2, d.y - d.size - 6],
    below: [d.x - w / 2, d.y + d.size + fs + 3],
    right: [d.x + d.size + 5, d.y + fs / 3],
  };
  const order = d.labelPos === "below" ? ["below", "above", "right"] : d.labelPos === "above" ? ["above", "below", "right"] : ["right", "above", "below"];
  let spot: [number, number] | null = null;
  for (const k of order) {
    const [x, y] = spots[k];
    const box: Box = [x - 2, y - fs, x + w + 2, y + 4];
    if (!overlaps(box)) {
      drawn.push(box);
      spot = [x, y];
      break;
    }
  }
  if (!spot) return;
  const [x, y] = spot;
  ctx.lineJoin = "round";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(11,18,32,0.9)";
  ctx.strokeText(d.label, x, y);
  ctx.fillStyle = d.forceLabel ? "#f1f5f9" : "#cbd5e1";
  ctx.fillText(d.label, x, y);
}

function drawHover(ctx: CanvasRenderingContext2D, d: Disp) {
  const label = d.hoverLabel ?? d.label ?? "";
  ctx.font = `600 12px ${FONT}`;
  const w = ctx.measureText(label).width;
  const h = 24;
  const x = d.x + d.size + 8;
  const y = d.y - h / 2;
  ctx.beginPath();
  ctx.fillStyle = "rgba(15,23,42,0.96)";
  ctx.strokeStyle = "rgba(148,163,184,0.55)";
  ctx.lineWidth = 1;
  ctx.roundRect(x - 7, y, w + 14, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.size + 2.5, 0, Math.PI * 2);
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(label, x, d.y + 4);
}

/** Node radius in pixels: rank within the layer keeps small networks visible, share keeps big ones big. */
function sizes(view: CountryView): Map<string, number> {
  const out = new Map<string, number>();
  const byLayer = new Map<string, NodeT[]>();
  for (const n of view.nodes) {
    if (!byLayer.has(n.layer)) byLayer.set(n.layer, []);
    byLayer.get(n.layer)!.push(n);
  }
  for (const nodes of byLayer.values()) {
    const ranked = nodes.filter((n) => !n.foreign && n.kind === "as").sort((a, b) => b.share - a.share);
    ranked.forEach((n, i) => {
      const rankScore = ranked.length > 1 ? 1 - i / (ranked.length - 1) : 1;
      out.set(n.id, Math.min(5.5 + 4.5 * rankScore + 13 * Math.sqrt(Math.max(n.share, 0)), 24));
    });
    for (const n of nodes) {
      if (n.foreign) out.set(n.id, Math.min(5 + 2.2 * Math.log2(1 + (n.n_dom_customers ?? 1)), 15));
      else if (n.kind === "bundle") out.set(n.id, Math.min(6 + 1.5 * Math.log2(1 + (n.n_members ?? 1)), 14));
    }
  }
  // Large countries: shrink nodes so rows do not overlap when zoomed out. Zooming in enlarges them again.
  const f = Math.max(0.45, Math.min(1, Math.sqrt(700 / Math.max(view.nodes.length, 1))));
  for (const [k, v] of out) out.set(k, Math.max(v * f, 2.5));
  return out;
}

/** Pick the few labels drawn at all zoom levels, and alternate them above and below to avoid overlap. */
function forcedLabels(view: CountryView): Map<string, string> {
  const pos = new Map<string, string>();
  const byLayer = new Map<string, NodeT[]>();
  for (const n of view.nodes) {
    if (!byLayer.has(n.layer)) byLayer.set(n.layer, []);
    byLayer.get(n.layer)!.push(n);
  }
  for (const [key, nodes] of byLayer) {
    const k = LABELS_PER_LAYER[key] ?? 4;
    const metric = (n: NodeT) => (n.foreign ? n.n_dom_customers ?? 0 : n.kind === "bundle" ? -1 : n.share);
    const top = [...nodes].sort((a, b) => metric(b) - metric(a)).slice(0, k).filter((n) => metric(n) > 0);
    top.sort((a, b) => a.x - b.x).forEach((n, i) => pos.set(n.id, i % 2 === 0 ? "above" : "below"));
  }
  return pos;
}

export default function GraphView({ view, colorBy, bundle, selected, highlightType, onSelect, onRenderer, focusRequest }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const sigma = useRef<Sigma | null>(null);
  const graph = useRef<Graph | null>(null);
  const hovered = useRef<string | null>(null);
  const state = useRef({ selected, highlightType, bundle });
  state.current = { selected, highlightType, bundle };

  useEffect(() => {
    if (!container.current) return;
    const g = new Graph({ multi: true, type: "mixed" });
    const dense = view.edges.length > 5000;
    const p2cColor = view.edges.length > 15000 ? "rgba(148,163,184,0.03)" : dense ? "rgba(148,163,184,0.06)" : "rgba(148,163,184,0.16)";
    const sz = sizes(view);
    const forced = forcedLabels(view);
    for (const n of view.nodes) {
      const fill = colorBy === "type" ? TYPE_COLORS[n.type] ?? TYPE_COLORS.unknown : layerColor(n.layer);
      const so = n.flags.includes("state_owned") || (n.n_state_owned ?? 0) > 0;
      const short = n.kind === "bundle" ? `+${n.n_members} stubs` : shortName(n.name, 26) || `AS${n.asn}`;
      g.addNode(n.id, {
        x: n.x,
        y: -n.y,
        size: sz.get(n.id) ?? 6,
        color: n.foreign ? "#1e293b" : fill,
        borderColor: so ? STATE_OWNED : n.foreign ? fill : n.kind === "bundle" ? "#e2e8f0" : fill,
        borderSize: so ? 0.28 : n.foreign ? 0.32 : n.kind === "bundle" ? 0.2 : 0,
        label: short,
        hoverLabel: n.kind === "bundle" ? n.name : `AS${n.asn} · ${shortName(n.name, 40)}`,
        forceLabel: forced.has(n.id),
        labelPos: forced.get(n.id) ?? "right",
        raw: n,
        zIndex: n.foreign ? 0 : 1,
      });
    }
    for (const e of view.edges) {
      if (!g.hasNode(e.source) || !g.hasNode(e.target)) continue;
      // Links inside one layer would run straight through the row, so they only show on focus.
      const sameLayer = g.getNodeAttribute(e.source, "raw").layer === g.getNodeAttribute(e.target, "raw").layer;
      g.addDirectedEdgeWithKey(`${e.source}>${e.target}:${e.rel}`, e.source, e.target, {
        color: e.rel === "p2c" ? p2cColor : EDGE_P2P,
        size: e.rel === "p2c" ? 0.5 + Math.log2(e.w) * 0.35 : 0.5,
        rel: e.rel,
        hidden: sameLayer || (dense && e.rel === "p2p"),
      });
    }
    graph.current = g;

    const r = new Sigma(g, container.current, {
      defaultNodeType: "border",
      nodeProgramClasses: { border: NodeBorderProgram },
      labelColor: { color: "#e2e8f0" },
      labelFont: FONT,
      labelSize: 11,
      labelRenderedSizeThreshold: 14,
      labelDensity: 0.35,
      labelGridCellSize: 120,
      defaultDrawNodeLabel: drawLabel as never,
      defaultDrawNodeHover: drawHover as never,
      zIndex: true,
      minCameraRatio: 0.01,
      maxCameraRatio: 3,
      stagePadding: 36,
      nodeReducer: (id, attrs) => {
        const focus = hovered.current ?? state.current.selected;
        const ht = state.current.highlightType;
        const res = { ...attrs } as Record<string, unknown>;
        if (focus && g.hasNode(focus)) {
          if (id !== focus && !g.areNeighbors(id, focus)) {
            res.color = DIM;
            res.borderColor = DIM;
            res.label = "";
          } else {
            res.forceLabel = true;
            res.zIndex = 2;
          }
          if (id === focus) res.highlighted = true;
        } else if (ht && (attrs.raw as NodeT).type !== ht) {
          res.color = DIM;
          res.borderColor = DIM;
          res.label = "";
        }
        return res;
      },
      edgeReducer: (id, attrs) => {
        const focus = hovered.current ?? state.current.selected;
        const res = { ...attrs } as Record<string, unknown>;
        if (focus && g.hasNode(focus)) {
          const [s, t] = g.extremities(id);
          if (s !== focus && t !== focus) res.hidden = true;
          else {
            res.hidden = false;
            res.color = attrs.rel === "p2c" ? "rgba(226,232,240,0.7)" : "rgba(245,158,11,0.85)";
          }
        } else if (state.current.highlightType) {
          res.hidden = true;
        } else if (state.current.bundle && attrs.rel === "p2c") {
          res.hidden = true; // drawn as bundled curves on their own layer instead
        }
        return res;
      },
    });

    // Bundled curves live on a canvas layer between the edges and the nodes.
    // Typed as style-only, but the runtime passes options through to createCanvas, which supports beforeLayer.
    const mk = (r as unknown as { createCanvasContext: (id: string, o: object) => void }).createCanvasContext.bind(r);
    mk("bundles", { beforeLayer: "nodes" });
    // Layer rulers sit under everything, so links and nodes draw on top of them.
    mk("rulers", { beforeLayer: "edges" });
    r.resize(true);
    const canvases = r.getCanvases() as Record<string, HTMLCanvasElement>;
    const bctx = canvases.bundles.getContext("2d")!;
    const rctx = canvases.rulers.getContext("2d")!;
    const bands = layerBands(view);
    const midX = view.nodes.length ? view.nodes[0].x : 0;
    const bandPx = () => bands.map((b) => [r.graphToViewport({ x: midX, y: -b.top }).y, r.graphToViewport({ x: midX, y: -b.bottom }).y]);
    // Bands alternate a faint tint of the layer colour; dashed rulers mark where one layer ends and the next begins.
    const drawRulers = () => {
      const { width, height } = r.getDimensions();
      rctx.clearRect(0, 0, width, height);
      const px = bandPx();
      bands.forEach((b, i) => {
        const [t, btm] = px[i];
        if (btm < 0 || t > height) return;
        rctx.fillStyle = tint(layerColor(b.key), i % 2 === 0 ? 0.055 : 0.03);
        rctx.fillRect(0, t, width, btm - t);
      });
      rctx.lineWidth = 1;
      rctx.setLineDash([6, 5]);
      rctx.strokeStyle = "rgba(148,163,184,0.32)";
      rctx.beginPath();
      px.forEach(([t], i) => {
        if (i === 0) return;
        const y = Math.round(t) + 0.5;
        rctx.moveTo(0, y);
        rctx.lineTo(width, y);
      });
      rctx.stroke();
      rctx.setLineDash([]);
      rctx.strokeStyle = "rgba(148,163,184,0.18)";
      rctx.beginPath();
      if (px.length) {
        for (const y of [px[0][0], px[px.length - 1][1]]) {
          rctx.moveTo(0, Math.round(y) + 0.5);
          rctx.lineTo(width, Math.round(y) + 0.5);
        }
      }
      rctx.stroke();
    };
    const curves = bundleCurves(view);
    const groups = new Map<string, typeof curves>();
    for (const c of curves) {
      if (!groups.has(c.s)) groups.set(c.s, []);
      groups.get(c.s)!.push(c);
    }
    const alpha = bundleAlpha(curves.length);
    const drawBundles = () => {
      const { width, height } = r.getDimensions();
      bctx.clearRect(0, 0, width, height);
      if (!state.current.bundle) return;
      const dimmed = !!(hovered.current ?? state.current.selected) || !!state.current.highlightType;
      bctx.lineWidth = 1;
      bctx.strokeStyle = `rgba(148,163,184,${dimmed ? alpha * 0.35 : alpha})`;
      for (const list of groups.values()) {
        bctx.beginPath();
        for (const c of list) {
          const [a, b1, b2, d] = c.pts.map(([x, y]) => r.graphToViewport({ x, y }));
          bctx.moveTo(a.x, a.y);
          bctx.bezierCurveTo(b1.x, b1.y, b2.x, b2.y, d.x, d.y);
        }
        bctx.stroke();
      }
    };

    // Re-fit when the panel is dragged or the window changes size.
    const ro = new ResizeObserver(() => {
      r.resize();
      r.refresh({ skipIndexation: true });
    });
    ro.observe(container.current);
    (window as unknown as { __headwaters?: unknown }).__headwaters = { renderer: r, graph: g, curves: curves.length };
    sigma.current = r;
    onRenderer?.(r);

    r.on("enterNode", ({ node }) => {
      hovered.current = node;
      container.current!.style.cursor = "pointer";
      r.refresh({ skipIndexation: true });
    });
    r.on("leaveNode", () => {
      hovered.current = null;
      container.current!.style.cursor = "default";
      r.refresh({ skipIndexation: true });
    });
    r.on("clickNode", ({ node }) => onSelect(g.getNodeAttribute(node, "raw") as NodeT));
    r.on("clickStage", () => onSelect(null));

    // Layer names live in a fixed gutter on the left. Each one spans its band and follows the camera.
    const placeLabels = () => {
      if (!labels.current) return;
      const kids = labels.current.children;
      const px = bandPx();
      const H = container.current?.clientHeight ?? 0;
      bands.forEach((_, i) => {
        const el = kids[i] as HTMLElement | undefined;
        if (!el) return;
        const [t, btm] = px[i];
        // Only the visible part of the band is drawn, so the title stays on screen while any of the band is.
        const vt = Math.max(t, 0);
        const vb = Math.min(btm, H);
        const h = Math.max(vb - vt, 0);
        el.style.transform = `translateY(${vt}px)`;
        el.style.height = `${h}px`;
        el.style.borderBottomColor = btm > H + 1 ? "transparent" : "";
        el.dataset.top = String(t);
        el.dataset.bottom = String(btm);
        // Thin bands (zoomed far out on deep countries) drop the count, then the title.
        el.dataset.fit = h >= 40 ? "full" : h >= 18 ? "title" : "none";
      });
    };
    r.on("beforeRender", () => {
      drawn = [];
    });
    r.on("afterRender", () => {
      drawRulers();
      placeLabels();
      drawBundles();
    });
    drawRulers();
    placeLabels();
    drawBundles();

    return () => {
      ro.disconnect();
      onRenderer?.(null);
      r.kill();
      sigma.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, colorBy]);

  useEffect(() => {
    sigma.current?.refresh({ skipIndexation: true });
  }, [selected, highlightType, bundle]);

  useEffect(() => {
    const r = sigma.current;
    if (!r || !focusRequest || !graph.current?.hasNode(focusRequest.id)) return;
    const d = r.getNodeDisplayData(focusRequest.id);
    if (d) r.getCamera().animate({ x: d.x, y: d.y, ratio: 0.45 }, { duration: 600 });
  }, [focusRequest]);

  const zoom = (f: number) => {
    const c = sigma.current?.getCamera();
    if (c) c.animate({ ratio: c.getState().ratio * f }, { duration: 250 });
  };

  return (
    <div className="graph-wrap">
      <div ref={labels} className="layer-gutter" style={{ width: GUTTER }}>
        {layerBands(view).map((b, i) => (
          <div
            key={b.key}
            className="layer-label"
            data-layer={b.key}
            style={{ borderColor: layerColor(b.key), background: `linear-gradient(90deg, ${tint(layerColor(b.key), i % 2 === 0 ? 0.2 : 0.13)}, ${tint(layerColor(b.key), 0.04)})` }}
          >
            <b>{b.title}</b>
            <span>
              {b.count.toLocaleString()} {b.key === "edge" ? "nodes" : b.count === 1 ? "AS" : "ASes"}
            </span>
          </div>
        ))}
      </div>
      <div ref={container} className="graph" style={{ left: GUTTER }} />
      <div className="zoom">
        <button onClick={() => zoom(0.7)} title="Zoom in">+</button>
        <button onClick={() => zoom(1.4)} title="Zoom out">−</button>
        <button onClick={() => sigma.current?.getCamera().animatedReset({ duration: 300 })} title="Fit">⤢</button>
      </div>
      {view.edges.length > 5000 && <div className="dense-note">Dense country: peering links show on hover or select.</div>}
    </div>
  );
}
