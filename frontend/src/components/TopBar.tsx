import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import type { Brief, Country, Settings } from "../types";
import { TYPE_COLORS, flag } from "../colors";

type Props = {
  settings: Settings;
  set: (patch: Partial<Settings>) => void;
  countries: Country[];
  onSearchPick: (asn: number) => void;
  onExport: (kind: "png" | "csv" | "graphml" | "json") => void;
  loading: boolean;
  activeFilters: string[];
  onClear: () => void;
  canExport: boolean;
};

function useOutside(ref: React.RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    const off = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [ref, close]);
}

export function CountryPicker({ value, countries, onPick, placeholder, exclude, className }: {
  value: string | null;
  countries: Country[];
  onPick: (cc: string) => void;
  /** Shown when no country is picked. */
  placeholder?: string;
  /** A country that cannot be picked (for example the one already shown). */
  exclude?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  const cur = countries.find((c) => c.cc === value);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return countries.filter((c) => c.cc !== exclude && (!s || c.name.toLowerCase().includes(s) || c.cc.toLowerCase() === s));
  }, [q, countries, exclude]);
  const pick = (cc: string) => {
    onPick(cc);
    setOpen(false);
    setQ("");
  };
  return (
    <div className={`picker ${className ?? ""}`} ref={ref}>
      <button className="picker-btn" onClick={() => setOpen(!open)}>
        {value && <span className="flag">{flag(value)}</span>}
        <span className="cname">{value ? cur?.name ?? value : placeholder ?? "Pick a country"}</span>
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="pop picker-pop">
          <input
            autoFocus
            placeholder="Country or code"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && list[0]) pick(list[0].cc);
              if (e.key === "Escape") setOpen(false);
            }}
          />
          <div className="picker-list">
            {list.map((c) => (
              <button key={c.cc} className={c.cc === value ? "on" : ""} onClick={() => pick(c.cc)}>
                <span className="flag">{flag(c.cc)}</span>
                <span className="cname">{c.name}</span>
                <span className="muted mono">{c.n_as}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={v === value ? "on" : ""} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

function ViewMenu({ settings, set, count }: { settings: Settings; set: Props["set"]; count: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  return (
    <div className="menu" ref={ref}>
      <button className={`tb-btn ${count ? "active" : ""}`} onClick={() => setOpen(!open)}>
        View{count > 0 && <span className="badge">{count}</span>} <span className="caret">▾</span>
      </button>
      {open && (
        <div className="pop view-pop">
          <label>Country of an AS</label>
          <Seg value={settings.mode} onChange={(mode) => set({ mode })} options={[["geo", "Geolocated"], ["reg", "Registered"]]} />
          <label>Small stub networks</label>
          <Seg value={settings.stubs} onChange={(stubs) => set({ stubs })} options={[["bundle", "Bundle"], ["all", "Show all"], ["none", "Hide"]]} />
          <label>Node size</label>
          <Seg value={settings.sizeBy} onChange={(sizeBy) => set({ sizeBy })} options={[["users", "Users"], ["v4", "Addresses"]]} />
          <label>Node colour</label>
          <Seg value={settings.colorBy} onChange={(colorBy) => set({ colorBy })} options={[["type", "Type"], ["layer", "Layer"]]} />
          <label className="check">
            <input type="checkbox" checked={settings.p2p} onChange={(e) => set({ p2p: e.target.checked })} /> Show domestic peering links
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.bundle} onChange={(e) => set({ bundle: e.target.checked })} /> Bundle provider links
          </label>
        </div>
      )}
    </div>
  );
}

function Search({ onPick }: { onPick: (asn: number) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Brief[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const s = q.trim();
    if (!s) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => api.search(s).then(setHits).catch(() => setHits([])), 180);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (asn: number) => {
    onPick(asn);
    setOpen(false);
  };
  return (
    <div className="search">
      <input
        placeholder="Search AS number or name"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) pick(hits[0].asn);
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && hits.length > 0 && (
        <div className="pop search-pop">
          {hits.map((h) => (
            <button key={h.asn} onMouseDown={() => pick(h.asn)}>
              <i style={{ background: TYPE_COLORS[h.type ?? "unknown"] }} />
              <span className="mono">AS{h.asn}</span>
              <span className="nname">{h.name}</span>
              <span className="muted">{flag(h.cc)} {h.cc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ExportMenu({ onExport, disabled }: { onExport: Props["onExport"]; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, () => setOpen(false));
  return (
    <div className="menu" ref={ref}>
      <button className="tb-btn" disabled={disabled} onClick={() => setOpen(!open)}>Export <span className="caret">▾</span></button>
      {open && (
        <div className="pop export-pop">
          {([["png", "Image (PNG)"], ["csv", "Nodes and edges (CSV)"], ["graphml", "Graph (GraphML)"], ["json", "Raw view (JSON)"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => { onExport(k); setOpen(false); }}>{l}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TopBar({ settings, set, countries, onSearchPick, onExport, loading, activeFilters, onClear, canExport }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <img src="/logo.svg" width="34" height="34" alt="" />
        <span>Internet Headwaters</span>
      </div>
      <CountryPicker value={settings.cc} countries={countries} onPick={(cc) => set({ cc })} />
      <ViewMenu settings={settings} set={set} count={activeFilters.filter((f) => f !== "selection").length} />
      <button
        className="tb-btn clear"
        onClick={onClear}
        disabled={activeFilters.length === 0}
        title={activeFilters.length ? `Reset: ${activeFilters.join(", ")}` : "Nothing to clear"}
      >
        ✕ Clear filters
      </button>
      <div className="spacer" />
      {loading && <div className="spinner" />}
      <Search onPick={onSearchPick} />
      <ExportMenu onExport={onExport} disabled={!canExport} />
    </header>
  );
}
