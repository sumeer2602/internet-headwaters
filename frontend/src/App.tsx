import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type Sigma from "sigma";
import { api } from "./api";
import type { Country, CountryView, NodeT, Settings } from "./types";
import TopBar from "./components/TopBar";
import GraphView from "./components/GraphView";
import Summary from "./components/Summary";
import AsCard from "./components/AsCard";
import Flow from "./components/Flow";
import CompareFlow from "./components/CompareFlow";
import { CountryPicker } from "./components/TopBar";
import BriefText from "./components/BriefText";
import { exportCSV, exportFlowSVG, exportGraphML, exportJSON, exportPNG } from "./export";
import { TYPE_LABELS } from "./colors";
import { activeFilters as listFilters, clampRail, cleared, readUrl, urlFor } from "./state";

const RAIL_KEY = "hw.railWidth";

/** Apply a settings change; picking the comparison country as the main one ends the comparison. */
function withPatch(s: Settings, patch: Partial<Settings>): Settings {
  const n = { ...s, ...patch };
  if (n.vs && n.vs === n.cc) n.vs = null;
  return n;
}

function initialRail(): number {
  const saved = Number(localStorage.getItem(RAIL_KEY));
  const fallback = window.innerWidth <= 1540 ? 256 : 272;
  return clampRail(saved > 0 ? saved : fallback, window.innerWidth);
}

export default function App() {
  const init = useRef(readUrl(location.search));
  const [settings, setSettings] = useState<Settings>(init.current.settings);
  const [countries, setCountries] = useState<Country[]>([]);
  const [sources, setSources] = useState<Record<string, string | null> | null>(null);
  const [view, setView] = useState<CountryView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<NodeT | null>(null);
  const [highlightType, setHighlightType] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string; seq: number } | null>(null);
  const [railOpen, setRailOpen] = useState(true);
  const [railWidth, setRailWidth] = useState<number>(initialRail);
  const [dragging, setDragging] = useState(false);
  const renderer = useRef<Sigma | null>(null);
  const pendingAs = useRef<number | null>(init.current.as);
  // With no country in the URL, open on the visitor's country (falls back to the default if unknown).
  const [ready, setReady] = useState(init.current.ccGiven);

  useEffect(() => {
    if (ready) return;
    api.whereami().then((cc) => {
      if (cc) setSettings((s) => ({ ...s, cc }));
      setReady(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api.meta().then((m) => setSources(m.sources)).catch(() => undefined);
  }, []);
  useEffect(() => {
    api.countries(settings.mode).then(setCountries).catch((e) => setError(String(e.message ?? e)));
  }, [settings.mode]);

  const { cc, mode, stubs, p2p, sizeBy } = settings;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    setLoading(true);
    setError(null);
    api
      .country({ ...settings })
      .then((v) => {
        if (!live) return;
        setView(v);
        setHighlightType(null);
        setSelected((cur) => (cur ? v.nodes.find((n) => n.id === cur.id) ?? null : null));
      })
      .catch((e) => {
        if (!live) return;
        setError(String(e.message ?? e));
        setView(null);
        setSelected(null);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, cc, mode, stubs, p2p, sizeBy]);

  useEffect(() => {
    if (ready) history.replaceState(null, "", urlFor(settings, selected?.asn ?? null));
  }, [ready, settings, selected]);

  const filters = useMemo(() => listFilters(settings, highlightType, !!selected), [settings, highlightType, selected]);

  const clearFilters = () => {
    setSettings((s) => cleared(s));
    setHighlightType(null);
    setSelected(null);
    renderer.current?.getCamera().animatedReset({ duration: 300 });
  };

  const navigate = useCallback(
    (asn: number) => {
      if (!view) return;
      let n = view.nodes.find((x) => x.asn === asn);
      if (!n) n = view.nodes.find((x) => x.members?.includes(asn));
      if (n && n.kind === "as") {
        setSelected(n);
        setFocusRequest({ id: n.id, seq: Date.now() });
        return;
      }
      if (n && n.kind === "bundle") setFocusRequest({ id: n.id, seq: Date.now() });
      setSelected({
        id: `x${asn}`, kind: "as", asn, name: "", layer: n ? "edge" : "outside", type: "unknown",
        users: 0, v4: 0, cone: 1, foreign: !n, flags: [], x: 0, y: 0, size: 1, share: 0,
      });
    },
    [view],
  );

  useEffect(() => {
    if (view && pendingAs.current) {
      const a = pendingAs.current;
      pendingAs.current = null;
      navigate(a);
    }
  }, [view, navigate]);

  // Escape closes the card first, then clears a type highlight.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (selected) setSelected(null);
      else if (highlightType) setHighlightType(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, highlightType]);

  // Keep the panel inside the window when it is resized.
  useEffect(() => {
    const onResize = () => setRailWidth((w) => clampRail(w, window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = railWidth;
    setDragging(true);
    const move = (ev: PointerEvent) => setRailWidth(clampRail(startW + ev.clientX - startX, window.innerWidth));
    const up = () => {
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setRailWidth((w) => {
        localStorage.setItem(RAIL_KEY, String(w));
        return w;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const resetRail = () => {
    localStorage.removeItem(RAIL_KEY);
    setRailWidth(clampRail(window.innerWidth <= 1540 ? 256 : 272, window.innerWidth));
  };

  const onExport = (k: "png" | "csv" | "graphml" | "json") => {
    if (!view) return;
    if (k === "png") {
      if (settings.canvas === "flow") exportFlowSVG(document.querySelector(".flow svg"), view);
      else exportPNG(renderer.current, view);
    }
    if (k === "csv") exportCSV(view);
    if (k === "graphml") exportGraphML(view);
    if (k === "json") exportJSON(view);
  };

  return (
    <div className={`app ${dragging ? "dragging" : ""}`}>
      <TopBar
        settings={settings}
        set={(patch) => setSettings((s) => withPatch(s, patch))}
        countries={countries}
        onSearchPick={navigate}
        onExport={onExport}
        loading={loading}
        activeFilters={filters}
        onClear={clearFilters}
        canExport={!!view}
      />
      <main>
        {view && railOpen && (
          <>
            <Summary
              view={view}
              width={railWidth}
              sizeBy={settings.sizeBy}
              highlightType={highlightType}
              setHighlightType={setHighlightType}
              onPick={(n) => navigate(n.asn!)}
              sources={sources}
              onCollapse={() => setRailOpen(false)}
              brief={<BriefText view={view} onPick={navigate} />}
            />
            <div
              className="rail-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize panel"
              title="Drag to resize. Double click to reset."
              onPointerDown={startDrag}
              onDoubleClick={resetRail}
            />
          </>
        )}
        {view && !railOpen && (
          <button className="rail-tab" onClick={() => setRailOpen(true)} title="Show panel">» {view.country}</button>
        )}
        <section className="canvas">
          {error && <div className="error banner">{error}</div>}
          {highlightType && (
            <div className="filter-chip">
              Highlighting {TYPE_LABELS[highlightType] ?? highlightType} <button onClick={() => setHighlightType(null)}>✕</button>
            </div>
          )}
          {view && (
            <div className="canvas-switch">
              {(["hierarchy", "flow"] as const).map((c) => (
                <button key={c} className={settings.canvas === c ? "on" : ""} onClick={() => setSettings((s) => ({ ...s, canvas: c }))}>
                  {c === "hierarchy" ? "Hierarchy" : "Flow"}
                </button>
              ))}
              {settings.canvas === "flow" && (
                <div className="cmp-controls">
                  <CountryPicker
                    className="cmp-picker"
                    value={settings.vs}
                    countries={countries}
                    exclude={settings.cc}
                    placeholder="Compare with…"
                    onPick={(vs) => setSettings((s) => withPatch(s, { vs }))}
                  />
                  {settings.vs && (
                    <>
                      <button
                        className="cmp-btn"
                        title="Swap the two countries"
                        onClick={() => setSettings((s) => (s.vs ? withPatch(s, { cc: s.vs, vs: s.cc }) : s))}
                      >
                        ⇄
                      </button>
                      <button className="cmp-btn" title="End the comparison" onClick={() => setSettings((s) => ({ ...s, vs: null }))}>
                        ✕
                      </button>
                    </>
                  )}
                </div>
              )}
              {settings.canvas === "hierarchy" && (
                <button
                  className={`bundle-btn ${settings.bundle ? "on" : ""}`}
                  onClick={() => setSettings((s) => ({ ...s, bundle: !s.bundle }))}
                  title="Draw provider links as bundled curves that share a trunk per provider"
                >
                  ⌇ Edge bundling {settings.bundle ? "on" : "off"}
                </button>
              )}
            </div>
          )}
          {view && settings.canvas === "flow" && !settings.vs && <Flow view={view} onPick={navigate} />}
          {view && settings.canvas === "flow" && settings.vs && (
            <CompareFlow a={settings.cc} b={settings.vs} mode={settings.mode} sizeBy={settings.sizeBy} onPick={navigate} />
          )}
          {view && settings.canvas === "hierarchy" && (
            <GraphView
              view={view}
              colorBy={settings.colorBy}
              bundle={settings.bundle}
              selected={selected && !selected.id.startsWith("x") ? selected.id : null}
              highlightType={highlightType}
              onSelect={setSelected}
              onRenderer={(r) => (renderer.current = r)}
              focusRequest={focusRequest}
            />
          )}
          {!view && !error && <div className="empty">Loading…</div>}
          {view && selected && (
            <AsCard node={selected} view={view} mode={settings.mode} onNavigate={navigate} onClose={() => setSelected(null)} />
          )}
        </section>
      </main>
    </div>
  );
}
