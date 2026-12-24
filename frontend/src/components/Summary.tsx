import { useState } from "react";
import type { CountryView, LayerT, NodeT } from "../types";
import { TYPE_COLORS, TYPE_LABELS, fmt, layerColor, pct } from "../colors";

type Props = {
  view: CountryView;
  sizeBy: "users" | "v4";
  highlightType: string | null;
  setHighlightType: (t: string | null) => void;
  onPick: (n: NodeT) => void;
  sources: Record<string, string | null> | null;
  onCollapse: () => void;
  brief?: React.ReactNode;
  width: number;
};

type Tab = "brief" | "types" | "gateways" | "upstreams";

function Stacked({ parts, total }: { parts: { key: string; label: string; value: number; color: string }[]; total: number }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <>
      <div className="stack">
        {shown.map((p) => (
          <div key={p.key} style={{ flex: p.value, background: p.color }} title={`${p.label}: ${pct(p.value / total)}`} />
        ))}
      </div>
      <div className="stack-legend">
        {shown.map((p) => (
          <span key={p.key}>
            <i style={{ background: p.color }} />
            {p.label} <b>{pct(p.value / total, 0)}</b>
          </span>
        ))}
      </div>
    </>
  );
}

function AsList({ nodes, value, onPick }: { nodes: NodeT[]; value: (n: NodeT) => string; onPick: (n: NodeT) => void }) {
  return (
    <div className="toplist">
      {nodes.map((n) => (
        <button key={n.id} onClick={() => onPick(n)} title={n.name}>
          <i style={{ background: TYPE_COLORS[n.type] }} className={n.flags.includes("state_owned") ? "so" : ""} />
          <span className="mono">AS{n.asn}</span>
          <span className="nname">{n.name}</span>
          <b>{value(n)}</b>
        </button>
      ))}
    </div>
  );
}

export default function Summary({ view, sizeBy, highlightType, setHighlightType, onPick, sources, onCollapse, brief, width }: Props) {
  const [tab, setTab] = useState<Tab>("brief");
  const st = view.stats;
  const dom = view.nodes.filter((n) => !n.foreign);
  const metric = (n: NodeT) => (sizeBy === "users" ? n.users : n.v4);
  const total = dom.reduce((s, n) => s + metric(n), 0) || 1;
  const unit = sizeBy === "users" ? "users" : "addresses";

  const byLayer = view.layers
    .filter((l: LayerT) => l.key !== "foreign")
    .map((l) => ({
      key: l.key,
      label: l.key === "gateway" ? "Gateways" : l.key === "edge" ? "Edge" : `Backbone ${l.key.replace("backbone", "")}`,
      value: dom.filter((n) => n.layer === l.key).reduce((s, n) => s + metric(n), 0),
      color: layerColor(l.key),
    }));

  const typeCount: Record<string, number> = {};
  const typeMetric: Record<string, number> = {};
  for (const n of dom) {
    if (n.kind === "bundle") {
      for (const [t, c] of Object.entries(n.type_mix ?? {})) typeCount[t] = (typeCount[t] ?? 0) + c;
    } else typeCount[n.type] = (typeCount[n.type] ?? 0) + 1;
    typeMetric[n.type] = (typeMetric[n.type] ?? 0) + metric(n);
  }
  const types = Object.keys(TYPE_COLORS).filter((t) => typeCount[t]);
  const gateways = view.nodes.filter((n) => n.layer === "gateway").sort((a, b) => metric(b) - metric(a));
  const foreign = view.nodes.filter((n) => n.foreign).sort((a, b) => (b.n_dom_customers ?? 0) - (a.n_dom_customers ?? 0));

  return (
    <aside className="rail" style={{ width }}>
      <div className="rail-head">
        <div>
          <div className="eyebrow">Snapshot {view.snapshot} · {view.mode === "geo" ? "geolocated" : "registered"}</div>
          <h1>{view.country}</h1>
        </div>
        <button className="icon-btn" onClick={onCollapse} title="Hide panel">«</button>
      </div>
      <div className="rail-tabs">
        {([["brief", "Brief"], ["types", "Types"], ["gateways", "Gateways"], ["upstreams", "Upstreams"]] as [Tab, string][]).map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      <div className="rail-body">
        {tab === "brief" && (
          <>
            {brief}
            <div className="stats">
              <div><b>{fmt(st.n_domestic)}</b><span>domestic ASes</span></div>
              <div><b>{st.n_gateways}</b><span>gateways</span></div>
              <div><b>{st.n_transit}</b><span>transit</span></div>
              <div><b>{fmt(st.n_stubs)}</b><span>stubs</span></div>
              <div><b>{st.n_foreign_upstreams}</b><span>foreign upstreams</span></div>
              <div><b>{st.max_depth}</b><span>max depth</span></div>
            </div>
            <h3>Where {unit} sit</h3>
            <Stacked parts={byLayer} total={total} />
            <h3>Legend</h3>
            <div className="legend">
              <span><i className="ring so" /> state owned</span>
              <span><i className="ring for" /> foreign AS</span>
              <span><i className="ring bun" /> stub bundle</span>
              <span><i className="line p2c" /> provider to customer</span>
              <span><i className="line p2p" /> peering</span>
            </div>
            <p className="note small">
              {st.n_bundled > 0 && <>{fmt(st.n_bundled)} small stubs are grouped into {st.n_bundles} bundles. </>}
              {st.n_foreign_hidden > 0 && <>{st.n_foreign_hidden} foreign upstreams that only serve one or two tiny stubs are hidden. </>}
              Relationships are CAIDA inferences; BGP misses many peering links, so peering is undercounted.
            </p>
            {sources && (
              <details className="sources">
                <summary>Data sources</summary>
                {Object.entries(sources).map(([k, v]) => (
                  <div key={k}><span>{k}</span><code>{v ? v.split("/")[1] : "missing"}</code></div>
                ))}
              </details>
            )}
            <p className="attribution">
              Data: <a href="https://www.caida.org/catalog/datasets/as-relationships/" target="_blank" rel="noreferrer">CAIDA AS Relationships</a>,{" "}
              <a href="https://www.caida.org/catalog/datasets/as-organizations/" target="_blank" rel="noreferrer">AS Organizations</a> and{" "}
              <a href="https://www.caida.org/catalog/datasets/routeviews-prefix2as/" target="_blank" rel="noreferrer">RouteViews prefix2as</a>;{" "}
              <a href="https://ipinfo.io/lite" target="_blank" rel="noreferrer">IP address data powered by IPinfo</a> (CC BY-SA 4.0);{" "}
              <a href="https://www.peeringdb.com/" target="_blank" rel="noreferrer">PeeringDB</a>;{" "}
              <a href="https://asdb.stanford.edu/" target="_blank" rel="noreferrer">Stanford ASdb</a>;{" "}
              <a href="https://stats.labs.apnic.net/aspop/" target="_blank" rel="noreferrer">APNIC user estimates</a>;{" "}
              <a href="https://github.com/estcarisimo/state-owned-ases" target="_blank" rel="noreferrer">state-owned ASes (Carisimo et al., IMC 2021)</a>.
              Updated weekly.
            </p>
          </>
        )}

        {tab === "types" && (
          <>
            <p className="note">Click a type to highlight it in the graph. Counts are ASes; the share is of the country's {unit}.</p>
            <div className="types">
              {types.map((t) => (
                <button key={t} className={highlightType === t ? "on" : ""} onClick={() => setHighlightType(highlightType === t ? null : t)}>
                  <i style={{ background: TYPE_COLORS[t] }} />
                  <span>{TYPE_LABELS[t]}</span>
                  <em>{typeCount[t]}</em>
                  <b>{pct((typeMetric[t] ?? 0) / total, 0)}</b>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === "gateways" && (
          <>
            <p className="note">Domestic networks that buy transit abroad and resell it at home, ranked by share of {unit} in their own network.</p>
            <AsList nodes={gateways} value={(n) => pct(metric(n) / total, 1)} onPick={onPick} />
          </>
        )}

        {tab === "upstreams" && (
          <>
            <p className="note">Foreign networks selling transit into the country, ranked by number of domestic customers.</p>
            <AsList nodes={foreign} value={(n) => String(n.n_dom_customers ?? 0)} onPick={onPick} />
          </>
        )}
      </div>
    </aside>
  );
}
