import type { AsCard, Brief, CompareT, Country, CountryView, Settings } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET with one quiet retry when the network drops (Wi-Fi switch, VPN reconnect) or the server is briefly busy. */
async function get<T>(path: string, retries = 2): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path);
  } catch (e) {
    if (retries > 0) {
      await sleep(600);
      return get<T>(path, retries - 1);
    }
    throw new Error("Network error. Check your connection and try again.");
  }
  if ((r.status === 502 || r.status === 503 || r.status === 504) && retries > 0) {
    await sleep(1500);
    return get<T>(path, retries - 1);
  }
  if (!r.ok) {
    let detail = r.statusText;
    try {
      detail = (await r.json()).detail ?? detail;
    } catch {
      /* not json */
    }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return r.json();
}

/** The visitor's country from the server (Cloudflare's geolocation), or null. Never waits more than `ms`. */
async function whereami(ms = 1500): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch("/api/whereami", { signal: ctrl.signal, cache: "no-store" });
    if (!r.ok) return null;
    const cc = (await r.json())?.cc;
    return typeof cc === "string" && /^[A-Z]{2}$/.test(cc) ? cc : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  whereami,
  meta: () => get<{ snapshot: string; snapshots: string[]; built_at: string; sources: Record<string, string | null> }>("/api/meta"),
  countries: (mode: string) => get<Country[]>(`/api/countries?mode=${mode}`),
  country: (s: Settings) =>
    get<CountryView>(
      `/api/country/${s.cc}?mode=${s.mode}&stubs=${s.stubs}&p2p=${s.p2p}&size_by=${s.sizeBy}`,
    ),
  compare: (a: string, b: string, mode: string, sizeBy: string) =>
    get<CompareT>(`/api/compare?a=${a}&b=${b}&mode=${mode}&size_by=${sizeBy}`),
  as: (asn: number, cc: string, mode: string) => get<AsCard>(`/api/as/${asn}?cc=${cc}&mode=${mode}`),
  search: (q: string) => get<Brief[]>(`/api/search?q=${encodeURIComponent(q)}`),
};
