import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import BriefText from "../../src/components/BriefText";
import Summary from "../../src/components/Summary";
import TopBar from "../../src/components/TopBar";
import AsCard from "../../src/components/AsCard";
import Flow from "../../src/components/Flow";
import { DEFAULTS } from "../../src/state";
import type { CountryView, NodeT, Settings } from "../../src/types";
import pk from "../fixtures/country_PK.json";
import as17557 from "../fixtures/as_17557.json";

const PK = pk as unknown as CountryView;
const countries = [
  { cc: "PK", name: "Pakistan", n_as: 309 },
  { cc: "IR", name: "Iran", n_as: 602 },
  { cc: "DE", name: "Germany", n_as: 2817 },
];

function mockFetch(routes: Record<string, unknown>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) return new Response(JSON.stringify({ detail: "not mocked" }), { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status: 200, headers: { "Content-Type": "application/json" } });
  });
}

describe("BriefText", () => {
  it("summarises the exits in plain words and links each one", () => {
    const pick = vi.fn();
    render(<BriefText view={PK} onPick={pick} />);
    expect(screen.getByText(/reaches the rest of the internet through/)).toBeTruthy();
    const links = screen.getAllByRole("button");
    expect(links.length).toBe(3);
    fireEvent.click(links[0]);
    expect(pick).toHaveBeenCalledWith(PK.brief.exits![0].asn);
  });
  it("renders nothing when the country has no brief", () => {
    const { container } = render(<BriefText view={{ ...PK, brief: {} }} onPick={() => {}} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("Summary panel", () => {
  it("switches tabs, highlights types and opens gateways", () => {
    const setHT = vi.fn();
    const pick = vi.fn();
    const collapse = vi.fn();
    render(
      <Summary view={PK} width={280} sizeBy="users" highlightType={null} setHighlightType={setHT}
        onPick={pick} sources={{ caida_rel2: "caida_rel2/20261201/x" }} onCollapse={collapse} />,
    );
    expect(screen.getByText("Pakistan")).toBeTruthy();
    fireEvent.click(screen.getByText("Types"));
    const access = screen.getByText("Access ISP");
    fireEvent.click(access);
    expect(setHT).toHaveBeenCalledWith("access");
    fireEvent.click(screen.getByText("Gateways"));
    const rows = document.querySelectorAll(".toplist button");
    expect(rows.length).toBe(PK.nodes.filter((n) => n.layer === "gateway").length);
    fireEvent.click(rows[0]);
    expect(pick).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Upstreams"));
    expect(document.querySelectorAll(".toplist button").length).toBe(PK.nodes.filter((n) => n.foreign).length);
    fireEvent.click(screen.getByTitle("Hide panel"));
    expect(collapse).toHaveBeenCalled();
  });
  it("works with size by addresses and an empty country", () => {
    const empty = { ...PK, nodes: [], edges: [], layers: [], brief: {} } as CountryView;
    render(<Summary view={empty} width={280} sizeBy="v4" highlightType={null} setHighlightType={() => {}}
      onPick={() => {}} sources={null} onCollapse={() => {}} />);
    fireEvent.click(screen.getByText("Types"));
    fireEvent.click(screen.getByText("Gateways"));
    fireEvent.click(screen.getByText("Upstreams"));
  });
});

describe("TopBar", () => {
  function setup(settings: Settings = DEFAULTS, filters: string[] = []) {
    const set = vi.fn();
    const onClear = vi.fn();
    const onExport = vi.fn();
    const onSearchPick = vi.fn();
    render(<TopBar settings={settings} set={set} countries={countries} onSearchPick={onSearchPick}
      onExport={onExport} loading={false} activeFilters={filters} onClear={onClear} canExport={true} />);
    return { set, onClear, onExport, onSearchPick };
  }

  it("disables Clear filters when nothing is set and enables it otherwise", () => {
    setup();
    expect((screen.getByText(/Clear filters/) as HTMLButtonElement).disabled).toBe(true);
  });

  it("clears and shows the filter count", () => {
    const { onClear } = setup({ ...DEFAULTS, stubs: "all" }, ["all stubs", "selection"]);
    const btn = screen.getByText(/Clear filters/) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.title).toContain("all stubs");
    expect(document.querySelector(".badge")!.textContent).toBe("1");
    fireEvent.click(btn);
    expect(onClear).toHaveBeenCalled();
  });

  it("sets every option from the View menu", () => {
    const { set } = setup();
    fireEvent.click(screen.getByText("View"));
    for (const label of ["Registered", "Show all", "Hide", "Addresses", "Layer"]) fireEvent.click(screen.getByText(label));
    const boxes = document.querySelectorAll(".view-pop input[type=checkbox]");
    expect(boxes.length).toBe(2);
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    expect(set.mock.calls.map((c) => c[0])).toEqual([
      { mode: "reg" }, { stubs: "all" }, { stubs: "none" }, { sizeBy: "v4" }, { colorBy: "layer" }, { p2p: false }, { bundle: true },
    ]);
  });

  it("filters countries and picks with Enter", () => {
    const { set } = setup();
    fireEvent.click(document.querySelector(".picker-btn")!);
    const input = screen.getByPlaceholderText("Country or code");
    fireEvent.change(input, { target: { value: "germ" } });
    expect(document.querySelectorAll(".picker-list button").length).toBe(1);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(set).toHaveBeenCalledWith({ cc: "DE" });
    fireEvent.click(document.querySelector(".picker-btn")!);
    fireEvent.change(screen.getByPlaceholderText("Country or code"), { target: { value: "zzzz" } });
    expect(document.querySelectorAll(".picker-list button").length).toBe(0);
    fireEvent.keyDown(screen.getByPlaceholderText("Country or code"), { key: "Enter" });
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("searches with a debounce and picks a hit", async () => {
    mockFetch({ "/api/search": [{ asn: 17557, name: "PTCL", cc: "PK", type: "transit", cone: 411 }] });
    const { onSearchPick } = setup();
    const input = screen.getByPlaceholderText("Search AS number or name");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "ptcl" } });
    await waitFor(() => expect(document.querySelector(".search-pop button")).toBeTruthy(), { timeout: 2000 });
    fireEvent.mouseDown(document.querySelector(".search-pop button")!);
    expect(onSearchPick).toHaveBeenCalledWith(17557);
  });

  it("survives a failing search and clears results on empty input", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));
    setup();
    const input = screen.getByPlaceholderText("Search AS number or name");
    fireEvent.change(input, { target: { value: "x" } });
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(document.querySelector(".search-pop")).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    expect(document.querySelector(".search-pop")).toBeNull();
  });

  it("exports each format and disables export with no view", () => {
    const { onExport } = setup();
    for (const k of ["Image (PNG)", "Nodes and edges (CSV)", "Graph (GraphML)", "Raw view (JSON)"]) {
      fireEvent.click(screen.getByText("Export"));
      fireEvent.click(screen.getByText(k));
    }
    expect(onExport.mock.calls.map((c) => c[0])).toEqual(["png", "csv", "graphml", "json"]);
  });
});

describe("AsCard", () => {
  const node = PK.nodes.find((n) => n.asn === 17557) as NodeT;

  it("loads the card, switches neighbour tabs, expands lists and navigates", async () => {
    mockFetch({ "/api/as/17557": as17557 });
    const nav = vi.fn();
    const close = vi.fn();
    render(<AsCard node={node} view={PK} mode="geo" onNavigate={nav} onClose={close} />);
    await waitFor(() => expect(screen.getByText(/Pakistan Telecommunication Company Limited/)).toBeTruthy());
    expect(screen.getByText(/State owned/)).toBeTruthy();
    for (const t of ["peers", "customers", "providers"]) {
      fireEvent.click(screen.getByText(new RegExp(`^${t}`, "i")).closest("button")!);
    }
    const showAll = screen.queryByText(/Show all/);
    if (showAll) {
      fireEvent.click(showAll);
      expect(screen.getByText("Show fewer")).toBeTruthy();
    }
    fireEvent.click(document.querySelector(".nrow")!);
    expect(nav).toHaveBeenCalled();
    const links = document.querySelectorAll(".ext a");
    expect(links.length).toBe(6);
    links.forEach((a) => expect((a as HTMLAnchorElement).href).toContain("17557"));
    fireEvent.click(screen.getByLabelText("Close"));
    expect(close).toHaveBeenCalled();
  });

  it("shows an error when the API fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ detail: "AS1 not in snapshot" }), { status: 404 }));
    render(<AsCard node={{ ...node, asn: 1, id: "x1" }} view={PK} mode="geo" onNavigate={() => {}} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText("AS1 not in snapshot")).toBeTruthy());
  });

  it("renders a stub bundle without calling the API", () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const bundle = PK.nodes.find((n) => n.kind === "bundle") as NodeT;
    const nav = vi.fn();
    render(<AsCard node={bundle} view={PK} mode="geo" onNavigate={nav} onClose={() => {}} />);
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByText(`${bundle.n_members} stub networks`)).toBeTruthy();
    fireEvent.click(within(document.querySelector(".nlist")!).getAllByRole("button")[0]);
    expect(nav).toHaveBeenCalled();
  });
});

describe("Flow view", () => {
  it("draws every node and link and opens a card on click", () => {
    const pick = vi.fn();
    render(<Flow view={PK} onPick={pick} />);
    expect(document.querySelectorAll(".flow-node").length).toBe(PK.flow.nodes.length);
    expect(document.querySelectorAll(".flow svg path").length).toBe(PK.flow.links.length);
    const clickable = document.querySelectorAll(".flow-node.click");
    expect(clickable.length).toBeGreaterThan(0);
    fireEvent.click(clickable[0]);
    expect(pick).toHaveBeenCalled();
    fireEvent.mouseEnter(clickable[0]);
    fireEvent.mouseLeave(clickable[0]);
  });
  it("shows a message when there is no flow", () => {
    render(<Flow view={{ ...PK, flow: { metric: "users", total: 0, nodes: [], links: [] } }} onPick={() => {}} />);
    expect(screen.getByText(/No flow data/)).toBeTruthy();
  });
});
