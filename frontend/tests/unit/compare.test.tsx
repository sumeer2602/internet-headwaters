import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CompareFlow, { fit, share } from "../../src/components/CompareFlow";
import { CountryPicker } from "../../src/components/TopBar";
import type { CompareT } from "../../src/types";
import afpk from "../fixtures/compare_AF_PK.json";

const C = afpk as CompareT;

function mockCompare(body: unknown, status = 200) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}

describe("comparison helpers", () => {
  it("never shows 0% for a share that exists", () => {
    expect(share(0)).toBe("–");
    expect(share(0.0004)).toBe("<1%");
    expect(share(0.37)).toBe("37%");
    expect(share(NaN)).toBe("–");
  });
  it("shortens long names to the space they have", () => {
    expect(fit("Nayatel", 200)).toBe("Nayatel");
    const long = fit("AFGHANTELECOM GOVERNMENT COMMUNICATION NETWORK", 120);
    expect(long.endsWith("…")).toBe(true);
    expect(long.length).toBeLessThan(20);
    expect(fit("", 50)).toBe("");
  });
});

describe("CompareFlow", () => {
  it("draws both sides, the shared middle and every ribbon, and opens cards on click", async () => {
    const f = mockCompare(C);
    const pick = vi.fn();
    render(<CompareFlow a="AF" b="PK" mode="geo" sizeBy="users" onPick={pick} />);
    await waitFor(() => expect(document.querySelectorAll(".cmp-mid-node").length).toBe(C.middle.length));
    expect(String(f.mock.calls[0][0])).toBe("/api/compare?a=AF&b=PK&mode=geo&size_by=users");
    expect(document.querySelectorAll(".cmp-ribbon").length).toBe(C.links.length);
    expect(document.querySelectorAll(".cmp-exit").length).toBe(C.exits.a.length + C.exits.b.length);
    expect(screen.getByText(/leaves through networks in Pakistan/)).toBeTruthy();
    expect(screen.getByText("Only Afghanistan")).toBeTruthy();
    expect(screen.getByText("Both")).toBeTruthy();
    // A network of the other country is drawn dashed.
    const home = C.middle.find((m) => m.home === "b")!;
    const box = document.querySelector(`.cmp-mid-node[data-id="${home.id}"] rect`)!;
    expect(box.getAttribute("stroke-dasharray")).toBe("4 3");
    // Hover lights up only that node's ribbons.
    fireEvent.mouseEnter(document.querySelector(`.cmp-mid-node[data-id="${home.id}"]`)!);
    const lit = [...document.querySelectorAll(".cmp-ribbon")].filter((r) => Number(r.getAttribute("fill-opacity")) > 0.5);
    expect(lit.length).toBe(C.links.filter((l) => l.target === home.id).length);
    fireEvent.click(document.querySelector(`.cmp-mid-node[data-id="${home.id}"]`)!);
    expect(pick).toHaveBeenCalledWith(home.asn);
    // "Other" boxes are not clickable.
    fireEvent.click(document.querySelector('.cmp-mid-node[data-id="u:other"]')!);
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it("shows the server's error", async () => {
    mockCompare({ detail: "no ASes found for XX" }, 404);
    render(<CompareFlow a="AF" b="XX" mode="geo" sizeBy="users" onPick={() => {}} />);
    await waitFor(() => expect(screen.getByText("no ASes found for XX")).toBeTruthy());
  });

  it("explains a side without data", async () => {
    const c = structuredClone(C);
    c.b.total = 0;
    c.exits.b = [];
    c.links = c.links.filter((l) => l.side === "a");
    mockCompare(c);
    render(<CompareFlow a="AF" b="PK" mode="geo" sizeBy="users" onPick={() => {}} />);
    await waitFor(() => expect(screen.getByText(/No user or address estimates/)).toBeTruthy());
  });
});

describe("CountryPicker for comparison", () => {
  it("shows a placeholder, hides the excluded country and picks", () => {
    const pick = vi.fn();
    const countries = [
      { cc: "PK", name: "Pakistan", n_as: 309 },
      { cc: "AF", name: "Afghanistan", n_as: 60 },
    ];
    render(<CountryPicker value={null} countries={countries} exclude="PK" placeholder="Compare with…" onPick={pick} />);
    fireEvent.click(screen.getByText("Compare with…"));
    expect(screen.queryByText("Pakistan")).toBeNull();
    fireEvent.click(screen.getByText("Afghanistan"));
    expect(pick).toHaveBeenCalledWith("AF");
  });
});
