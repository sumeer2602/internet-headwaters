import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { CompareT } from "../types";
import { STATE_OWNED, flag, pct } from "../colors";
import { shortName } from "../names";
import { compareLayout, type MidBox } from "../compareLayout";

export const A_COLOR = "#38bdf8";
export const B_COLOR = "#a78bfa";

type Props = {
  a: string;
  b: string;
  mode: string;
  sizeBy: string;
  onPick: (asn: number) => void;
};

/** Share as a whole percent, but never "0%" for something that is there. */
export function share(x: number): string {
  if (!(x > 0)) return "–";
  return x < 0.005 ? "<1%" : pct(x, 0);
}

/** Shorten text to roughly `px` pixels at 12 px Helvetica (capitals are wider). */
export function fit(text: string, px: number): string {
  const w = (t: string) => [...t].reduce((s, ch) => s + (/[A-Z0-9]/.test(ch) ? 8 : /[ il.,'|]/.test(ch) ? 3.5 : 6.4), 0);
  if (w(text) <= px) return text;
  let t = text;
  while (t.length > 3 && w(t + "…") > px) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

const GROUP_STROKE: Record<string, string> = {
  a_only: "rgba(56,189,248,0.45)",
  shared: "#e2e8f0",
  b_only: "rgba(167,139,250,0.5)",
  other: "#334155",
  none: "#334155",
};

/** Country A's exit networks (left) and country B's (right) meeting in their foreign upstreams (middle). */
export default function CompareFlow({ a, b, mode, sizeBy, onPick }: Props) {
  const [data, setData] = useState<CompareT | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 600 });

  useEffect(() => {
    let live = true;
    setError(null);
    api
      .compare(a, b, mode, sizeBy)
      .then((d) => live && setData(d))
      .catch((e) => live && (setError(String(e.message ?? e)), setData(null)));
    return () => {
      live = false;
    };
  }, [a, b, mode, sizeBy]);

  useEffect(() => {
    if (!area.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(area.current);
    return () => ro.disconnect();
  }, []);

  const L = useMemo(() => (data ? compareLayout(data, size.w, size.h) : null), [data, size]);
  const stale = data && (data.a.cc !== a || data.b.cc !== b);

  // Ribbons light up for the hovered node; everything else fades.
  const lit = (r: { source: string; target: string }) => !hover || r.source === hover || r.target === hover;
  const unit = data?.a.metric === "users" && data?.b.metric === "users" ? "users" : "users or addresses";

  return (
    <div className="flow compare">
      {data && (
        <div className={`cmp-head ${stale ? "stale" : ""}`}>
          <Side d={data.a} other={data.b.name} color={A_COLOR} />
          <div className="cmp-mid">
            <b>{data.n_shared}</b> shared foreign upstream{data.n_shared === 1 ? "" : "s"}
            <div className="muted">
              They carry <b style={{ color: A_COLOR }}>{pct(data.a.shared_share, 0)}</b> of {data.a.name} and{" "}
              <b style={{ color: B_COLOR }}>{pct(data.b.shared_share, 0)}</b> of {data.b.name}.
            </div>
          </div>
          <Side d={data.b} other={data.a.name} color={B_COLOR} right />
        </div>
      )}
      <div className="cmp-area" ref={area}>
        {error && <div className="empty error">{error}</div>}
        {!data && !error && <div className="empty">Comparing…</div>}
        {data && L && (
          <svg width={size.w} height={size.h} className={stale ? "stale" : ""}>
            <text x={0} y={18} textAnchor="start" className="flow-col">
              {flag(data.a.cc)} {data.a.name}: exit networks
            </text>
            <text x={L.cols.mid + L.cols.midW / 2} y={18} textAnchor="middle" className="flow-col">
              Foreign upstreams
            </text>
            <text x={size.w} y={18} textAnchor="end" className="flow-col">
              {flag(data.b.cc)} {data.b.name}: exit networks
            </text>
            {L.captions.map((c) => (
              <text key={c.text} x={c.x} y={c.y} textAnchor="middle" className="cmp-caption">
                {c.text}
              </text>
            ))}
            <g>
              {L.ribbons.map((r, i) => (
                <path
                  key={i}
                  d={r.d}
                  fill={r.side === "a" ? A_COLOR : B_COLOR}
                  fillOpacity={lit(r) ? (hover ? 0.55 : 0.26) : 0.05}
                  className="cmp-ribbon"
                  data-side={r.side}
                >
                  <title>{`${pct(r.value)} of ${r.side === "a" ? data.a.name : data.b.name}`}</title>
                </path>
              ))}
            </g>
            {(["a", "b"] as const).map((side) =>
              L.exits[side].map((e) => {
                const label = fit(e.node.asn ? shortName(e.node.name, 40) : e.node.name, L.cols.a - 52);
                const x = side === "a" ? e.x - 6 : e.x + e.w + 6;
                return (
                  <g
                    key={e.node.id}
                    className={`cmp-exit ${e.node.asn ? "click" : ""}`}
                    data-id={e.node.id}
                    onMouseEnter={() => setHover(e.node.id)}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => e.node.asn && onPick(e.node.asn)}
                  >
                    <rect
                      x={e.x}
                      y={e.y}
                      width={e.w}
                      height={Math.max(e.h, 1)}
                      rx={2}
                      fill={side === "a" ? A_COLOR : B_COLOR}
                      stroke={e.node.state_owned ? STATE_OWNED : "none"}
                      strokeWidth={e.node.state_owned ? 2 : 0}
                    />
                    {e.h >= 8 && (
                      <text x={x} y={e.y + e.h / 2} dy="0.35em" textAnchor={side === "a" ? "end" : "start"} className="flow-label">
                        {side === "a" ? (
                          <>
                            {label} <tspan className="flow-pct">{share(e.node.share)}</tspan>
                          </>
                        ) : (
                          <>
                            <tspan className="flow-pct">{share(e.node.share)}</tspan> {label}
                          </>
                        )}
                      </text>
                    )}
                    <title>{`${e.node.asn ? `AS${e.node.asn} ` : ""}${e.node.name}${e.node.state_owned ? " (state owned)" : ""}\n${pct(e.node.share)} of ${side === "a" ? data.a.name : data.b.name}`}</title>
                  </g>
                );
              }),
            )}
            {L.middle.map((m) => (
              <Mid key={m.node.id} m={m} data={data} hover={hover} setHover={setHover} onPick={onPick} />
            ))}
          </svg>
        )}
      </div>
      <div className="flow-note">
        Each side is scaled to its own country: a band's height is its share of that country's {unit}. Same model as the Flow view:
        each network's {unit} are split equally across its providers until they reach a foreign network. It shows dependence, not
        measured traffic. Gold outline: state owned. Dashed box: a network of the other country.
      </div>
    </div>
  );
}

function Side({ d, other, color, right }: { d: CompareT["a"]; other: string; color: string; right?: boolean }) {
  if (!d.total) {
    return (
      <div className={`cmp-side ${right ? "right" : ""}`} style={{ borderColor: color }}>
        <div className="cmp-name">{flag(d.cc)} {d.name}</div>
        <div className="muted">No user or address estimates for this country.</div>
      </div>
    );
  }
  return (
    <div className={`cmp-side ${right ? "right" : ""}`} style={{ borderColor: color }}>
      <div className="cmp-name">
        {flag(d.cc)} {d.name}
      </div>
      <div>
        <b style={{ color }}>{pct(d.via_other_share, 0)}</b> leaves through networks in {other}
      </div>
      <div className="muted">
        Top 3 exits carry <b>{pct(d.top3_share, 0)}</b> · state owned exits <b>{pct(d.state_owned_exit_share, 0)}</b>
      </div>
    </div>
  );
}

function Mid({ m, data, hover, setHover, onPick }: { m: MidBox; data: CompareT; hover: string | null; setHover: (s: string | null) => void; onPick: (asn: number) => void }) {
  const n = m.node;
  const home = n.home === "a" ? data.a : n.home === "b" ? data.b : null;
  // The name sits between the two percentages.
  const name = n.asn ? `${flag(n.cc)} ${fit(shortName(n.name, 40), m.w - 104)}` : fit(n.name, m.w - 90);
  const showText = m.h >= 13;
  const dim = hover && hover !== n.id;
  return (
    <g
      className={`cmp-mid-node ${n.asn ? "click" : ""}`}
      data-id={n.id}
      data-group={n.group}
      opacity={dim ? 0.75 : 1}
      onMouseEnter={() => setHover(n.id)}
      onMouseLeave={() => setHover(null)}
      onClick={() => n.asn && onPick(n.asn)}
    >
      <rect
        x={m.x}
        y={m.y}
        width={m.w}
        height={m.h}
        rx={5}
        fill="#111c33"
        stroke={n.state_owned ? STATE_OWNED : GROUP_STROKE[n.group]}
        strokeWidth={n.group === "shared" || n.state_owned ? 1.5 : 1}
        strokeDasharray={home ? "4 3" : undefined}
      />
      {m.ha > 0 && <rect x={m.x} y={m.y + (m.h - m.ha) / 2} width={4} height={m.ha} fill={A_COLOR} />}
      {m.hb > 0 && <rect x={m.x + m.w - 4} y={m.y + (m.h - m.hb) / 2} width={4} height={m.hb} fill={B_COLOR} />}
      {showText && (
        <>
          <text x={m.x + 9} y={m.y + m.h / 2} dy="0.35em" className="cmp-pct" fill={A_COLOR}>
            {share(n.a_share)}
          </text>
          <text x={m.x + m.w / 2} y={m.y + m.h / 2} dy="0.35em" textAnchor="middle" className="cmp-name-text">
            {name}
          </text>
          <text x={m.x + m.w - 9} y={m.y + m.h / 2} dy="0.35em" textAnchor="end" className="cmp-pct" fill={B_COLOR}>
            {share(n.b_share)}
          </text>
        </>
      )}
      <title>
        {`${n.asn ? `AS${n.asn} ` : ""}${n.name}${n.cc ? ` (${n.cc})` : ""}${n.state_owned ? ", state owned" : ""}\n` +
          `${pct(n.a_share)} of ${data.a.name}, ${pct(n.b_share)} of ${data.b.name}` +
          (home ? `\nA network in ${home.name}: the other country depends on it directly.` : "")}
      </title>
    </g>
  );
}
