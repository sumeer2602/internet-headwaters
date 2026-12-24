import { describe, expect, it, vi } from "vitest";
import { api } from "../../src/api";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("api client", () => {
  it("retries once after a network drop", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok([{ cc: "PK" }]));
    await expect(api.countries("geo")).resolves.toEqual([{ cc: "PK" }]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("retries a 503 and then reports the server's message", async () => {
    const busy = () => new Response(JSON.stringify({ detail: "busy, try again shortly" }), { status: 503 });
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async () => busy());
    await expect(api.meta()).rejects.toThrow("busy, try again shortly");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("gives up with a plain message when the network stays down", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(api.search("x")).rejects.toThrow(/Network error/);
  });

  it("does not retry client errors and shows the detail", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ detail: "no ASes found for XX" }), { status: 404 }));
    await expect(api.country({ cc: "XX", mode: "geo", stubs: "bundle", p2p: true, sizeBy: "users", colorBy: "type", canvas: "hierarchy", bundle: false }))
      .rejects.toThrow("no ASes found for XX");
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0][0])).toBe("/api/country/XX?mode=geo&stubs=bundle&p2p=true&size_by=users");
  });

  it("encodes search text", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok([]));
    await api.search("a&b c/?");
    expect(String(f.mock.calls[0][0])).toBe("/api/search?q=a%26b%20c%2F%3F");
  });
});
