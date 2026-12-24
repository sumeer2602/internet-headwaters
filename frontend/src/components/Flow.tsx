import { useEffect, useMemo, useRef, useState } from "react";
import { sankey, sankeyLinkHorizontal, type SankeyNode, type SankeyLink } from "d3-sankey";
import type { CountryView, FlowNode } from "../types";
import { STATE_OWNED, TYPE_COLORS, flag, fmt, pct } from "../colors";
import { shortName } from "../names";

type N = FlowNode & { value?: number };
type L = { source: string; target: string; value: number };
type SN = SankeyNode<N, L>;
type SL = SankeyLink<N, L>;

const COLS = ["Foreign countries", "Foreign upstreams", "Exit networks", "Domestic networks"];

function colour(n: N): string {
  if (n.asn === null) return n.col === 0 && n.cc ? "#64748b" : "#475569";
  if (n.col === 1) return "#f59e0b";
  if (n.col === 2) return "#f43f5e";
  return TYPE_COLORS[n.type] ?? TYPE_COLORS.unknown;
}

export default function Flow({ view, onPick }: { view: CountryView; onPick: (asn: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 600 });
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => {
    const f = view.flow;
    if (!f || !f.links.length) return null;
    const padX = 24, top = 70, bottom = 40;
    const gen = sankey<N, L>()
      .nodeId((d) => d.id)
      .nodeAlign((d) => (d as SN).col)
      .nodeWidth(14)
      .nodePadding(Math.max(6, Math.min(16, size.h / 60)))
      .nodeSort((a, b) => (b.value ?? 0) - (a.value ?? 0))
      .extent([[padX + 16, top], [Math.max(size.w - padX - 220, 400), Math.max(size.h - bottom, 300)]]);
    return gen({ nodes: f.nodes.map((n) => ({ ...n })), links: f.links.map((l) => ({ ...l })) });
  }, [view, size]);

  if (!layout) return <div className="empty">No flow data for this country (no user or address estimates).</div>;
  const total = view.flow.total;
  const unit = view.flow.metric === "users" ? "users" : "addresses";
  const linked = (l: SL) => !hover || (l.source as SN).id === hover || (l.target as SN).id === hover;
  const colX = [0, 1, 2, 3].map((c) => layout.nodes.find((n) => n.col === c)?.x0 ?? 0);

  return (
    <div className="flow" ref={wrap}>
      <svg width={size.w} height={size.h}>
        {COLS.map((c, i) => (
          <text key={c} x={colX[i]} y={56} className="flow-col" textAnchor="start">{c}</text>
        ))}
        <g fill="none">
          {layout.links.map((l, i) => (
            <path
              key={i}
              d={sankeyLinkHorizontal()(l) ?? ""}
              stroke={colour(l.source as SN)}
              strokeOpacity={linked(l) ? (hover ? 0.6 : 0.28) : 0.05}
              strokeWidth={Math.max(1, l.width ?? 1)}
            >
              <title>{`${(l.source as SN).name} → ${(l.target as SN).name}: ${pct(l.value / total)} of ${unit}`}</title>
            </path>
          ))}
        </g>
        {layout.nodes.map((n) => {
          const right = true; // every column labels to its right; the last column has a reserved margin
          const h = Math.max(1, (n.y1 ?? 0) - (n.y0 ?? 0));
          const label = n.asn ? shortName(n.name, 28) : n.cc && n.col === 0 ? `${flag(n.cc)} ${n.name}` : n.name;
          return (
            <g
              key={n.id}
              className={n.asn ? "flow-node click" : "flow-node"}
              onMouseEnter={() => setHover(n.id)}
              onMouseLeave={() => setHover(null)}
              onClick={() => n.asn && onPick(n.asn)}
            >
              <rect
                x={n.x0}
                y={n.y0}
                width={(n.x1 ?? 0) - (n.x0 ?? 0)}
                height={h}
                rx={2}
                fill={colour(n)}
                stroke={n.state_owned ? STATE_OWNED : "none"}
                strokeWidth={n.state_owned ? 2 : 0}
              />
              {h >= 9 && (
                <text
                  x={right ? (n.x1 ?? 0) + 6 : (n.x0 ?? 0) - 6}
                  y={((n.y0 ?? 0) + (n.y1 ?? 0)) / 2}
                  dy="0.35em"
                  textAnchor={right ? "start" : "end"}
                  className="flow-label"
                >
                  {label}
                  <tspan className="flow-pct"> {pct((n.value ?? 0) / total, 0)}</tspan>
                </text>
              )}
              <title>{`${n.asn ? `AS${n.asn} ` : ""}${n.name}${n.state_owned ? " (state owned)" : ""}\n${pct((n.value ?? 0) / total)} of ${unit} (${fmt(n.value ?? 0)})`}</title>
            </g>
          );
        })}
      </svg>
      <div className="flow-note">
        Model: each network's {unit} are split equally across its providers, hop by hop, until they reach a foreign
        network. It shows dependence, not measured traffic. Gold outline: state owned.
      </div>
    </div>
  );
}
