import { useEffect, useState } from "react";
import { api } from "../api";
import type { AsCard as Card, Brief, CountryView, NodeT } from "../types";
import { TYPE_COLORS, TYPE_LABELS, flag, fmt, pct } from "../colors";

type Props = {
  node: NodeT;
  view: CountryView;
  mode: string;
  onNavigate: (asn: number) => void;
  onClose: () => void;
};

const LINKS = (asn: number) => [
  ["bgp.tools", `https://bgp.tools/as/${asn}`],
  ["HE", `https://bgp.he.net/AS${asn}`],
  ["PeeringDB", `https://www.peeringdb.com/asn/${asn}`],
  ["RIPEstat", `https://stat.ripe.net/AS${asn}`],
  ["Radar", `https://radar.cloudflare.com/as${asn}`],
  ["IHR", `https://www.ihr.live/en/network/AS${asn}`],
];

function TypeChip({ t }: { t: string | null | undefined }) {
  const k = t ?? "unknown";
  return (
    <span className="chip" style={{ background: TYPE_COLORS[k] + "33", color: TYPE_COLORS[k], borderColor: TYPE_COLORS[k] + "88" }}>
      {TYPE_LABELS[k] ?? k}
    </span>
  );
}

function NeighborList({ rows, onNavigate, cc }: { rows: Brief[]; onNavigate: (a: number) => void; cc: string }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <div className="muted small">None</div>;
  const shown = all ? rows : rows.slice(0, 12);
  return (
    <div className="nlist">
      {shown.map((r) => (
        <button key={r.asn} className="nrow" onClick={() => onNavigate(r.asn)} title={r.name}>
          <span className="dot" style={{ background: TYPE_COLORS[r.type ?? "unknown"] }} />
          <span className="mono">AS{r.asn}</span>
          <span className="nname">{r.name}</span>
          <span className={r.domestic ? "tag dom" : "tag for"}>{r.domestic ? cc : `${flag(r.cc)} ${r.cc ?? "?"}`}</span>
        </button>
      ))}
      {rows.length > 12 && (
        <button className="linkbtn" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

function BundleCard({ node, view, onNavigate }: { node: NodeT; view: CountryView; onNavigate: (a: number) => void }) {
  const mix = Object.entries(node.type_mix ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="card-head">
        <div className="eyebrow">Stub bundle · {view.cc}</div>
        <h2>{node.n_members} stub networks</h2>
        <div className="muted">
          Grouped under their main provider{" "}
          {node.primary ? (
            <button className="linkbtn" onClick={() => onNavigate(node.primary!)}>
              AS{node.primary} {node.primary_name}
            </button>
          ) : (
            "(none)"
          )}
          . Stubs carrying more than 0.5% of the country's users or addresses are never bundled.
        </div>
      </div>
      <div className="kv">
        <div><span>Users</span><b>{fmt(node.users)}</b></div>
        <div><span>Addresses here</span><b>{fmt(node.v4)}</b></div>
        <div><span>State owned</span><b>{node.n_state_owned ?? 0}</b></div>
      </div>
      <h3>Type mix</h3>
      <div className="mixbar">
        {mix.map(([t, c]) => (
          <div key={t} style={{ flex: c, background: TYPE_COLORS[t] }} title={`${TYPE_LABELS[t] ?? t}: ${c}`} />
        ))}
      </div>
      <div className="legend-inline">
        {mix.map(([t, c]) => (
          <span key={t}><i style={{ background: TYPE_COLORS[t] }} />{TYPE_LABELS[t] ?? t} {c}</span>
        ))}
      </div>
      <h3>Members</h3>
      <NeighborList rows={(node.member_briefs ?? []).map((b) => ({ ...b, domestic: true }))} onNavigate={onNavigate} cc={view.cc} />
    </>
  );
}

export default function AsCard({ node, view, mode, onNavigate, onClose }: Props) {
  const [card, setCard] = useState<Card | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"providers" | "peers" | "customers">("providers");

  useEffect(() => {
    setCard(null);
    setErr(null);
    if (node.kind !== "as" || node.asn === null) return;
    api.as(node.asn, view.cc, mode).then(setCard).catch((e) => setErr(String(e.message ?? e)));
  }, [node, view.cc, mode]);

  return (
    <aside className="drawer">
      <button className="close" onClick={onClose} aria-label="Close">×</button>
      {node.kind === "bundle" ? (
        <BundleCard node={node} view={view} onNavigate={onNavigate} />
      ) : err ? (
        <div className="error">{err}</div>
      ) : !card ? (
        <div className="muted">Loading AS{node.asn}…</div>
      ) : (
        <>
          <div className="card-head">
            <div className="eyebrow">
              {flag(card.geo_cc)} AS{card.asn} · {node.foreign ? "foreign upstream" : layerName(view, node.layer)}
            </div>
            <h2>{card.name || "(no name)"}</h2>
            {card.org_name && (
              <div className="muted">
                {card.org_name}
                {card.n_siblings > 0 && ` · ${card.n_siblings} sibling AS${card.n_siblings > 1 ? "es" : ""}`}
              </div>
            )}
            <div className="chips">
              <TypeChip t={card.type} />
              {card.state_owned && <span className="chip so">State owned ({card.so_owner_cc})</span>}
              {card.type_disagree ? <span className="chip warn">Sources disagree on type</span> : null}
              {card.reg_cc && card.geo_cc && card.reg_cc !== card.geo_cc && (
                <span className="chip warn">Registered {card.reg_cc}, geolocated {card.geo_cc}</span>
              )}
              {node.flags.includes("direct_foreign_transit") && <span className="chip info">Buys transit abroad directly</span>}
              {node.flags.includes("detached") && <span className="chip warn">No path from a gateway in CAIDA data</span>}
            </div>
          </div>

          <div className="kv">
            <div><span>Users in {view.cc}</span><b>{fmt(node.users)}</b><em>{node.foreign ? "" : pct(node.share) + " of country"}</em></div>
            <div><span>Addresses in {view.cc}</span><b>{fmt(node.foreign ? 0 : node.v4)}</b></div>
            <div><span>Announced IPv4</span><b>{fmt(card.v4_announced)}</b><em>{card.n_prefixes} prefixes</em></div>
            <div><span>Customer cone</span><b>{fmt(card.cone)}</b><em>ASes</em></div>
            <div><span>IXPs</span><b>{card.n_ixps}</b><em>PeeringDB</em></div>
            <div><span>Links</span><b>{card.providers.length}/{card.peers.length}/{card.customers.length}</b><em>prov/peer/cust</em></div>
          </div>

          <h3>Where its addresses geolocate</h3>
          <div className="geo">
            {card.geo_top.length === 0 && <div className="muted small">No geolocated IPv4 space</div>}
            {card.geo_top.map((g) => (
              <div key={g.cc} className="georow">
                <span>{flag(g.cc)} {g.cc}</span>
                <div className="bar"><div style={{ width: `${g.share * 100}%` }} /></div>
                <span className="mono">{pct(g.share, 0)}</span>
              </div>
            ))}
          </div>

          <h3>Type, by source</h3>
          <table className="votes">
            <tbody>
              <tr><td>PeeringDB</td><td>{card.peeringdb_types_raw?.join(", ") ?? <i className="muted">none</i>}</td><td><TypeChip t={card.type_peeringdb} /></td></tr>
              <tr><td>ipinfo</td><td>{card.ipinfo_type_raw ?? <i className="muted">none</i>}</td><td><TypeChip t={card.type_ipinfo} /></td></tr>
              <tr><td>ASdb</td><td className="small">{card.asdb_raw?.map((c) => c[1] || c[0]).join("; ") ?? <i className="muted">none</i>}</td><td><TypeChip t={card.type_asdb} /></td></tr>
            </tbody>
          </table>

          {card.state_owned && (
            <>
              <h3>State ownership</h3>
              <blockquote>
                {card.so_quote}
                {card.so_url && (
                  <a href={card.so_url} target="_blank" rel="noreferrer"> source</a>
                )}
                <footer>Carisimo et al., IMC 2021. Verified 2019 to 2020, not maintained.</footer>
              </blockquote>
            </>
          )}

          <div className="tabs">
            {(["providers", "peers", "customers"] as const).map((t) => (
              <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t} <span>{card[t].length}</span>
              </button>
            ))}
          </div>
          <NeighborList rows={card[tab]} onNavigate={onNavigate} cc={view.cc} />

          {card.siblings.length > 0 && (
            <>
              <h3>Same organisation</h3>
              <NeighborList rows={card.siblings.map((s) => ({ ...s, domestic: s.cc === view.cc }))} onNavigate={onNavigate} cc={view.cc} />
            </>
          )}

          <div className="ext">
            {LINKS(card.asn).map(([label, href]) => (
              <a key={label} href={href} target="_blank" rel="noreferrer">{label} ↗</a>
            ))}
          </div>
        </>
      )}
    </aside>
  );
}

function layerName(view: CountryView, key: string) {
  return view.layers.find((l) => l.key === key)?.name.toLowerCase() ?? key;
}
