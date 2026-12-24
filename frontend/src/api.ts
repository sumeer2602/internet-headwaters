import type { AsCard, Brief, Country, CountryView, Settings } from "./types";

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path);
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

export const api = {
  meta: () => get<{ snapshot: string; snapshots: string[]; built_at: string; sources: Record<string, string | null> }>("/api/meta"),
  countries: (mode: string) => get<Country[]>(`/api/countries?mode=${mode}`),
  country: (s: Settings) =>
    get<CountryView>(
      `/api/country/${s.cc}?mode=${s.mode}&stubs=${s.stubs}&p2p=${s.p2p}&size_by=${s.sizeBy}`,
    ),
  as: (asn: number, cc: string, mode: string) => get<AsCard>(`/api/as/${asn}?cc=${cc}&mode=${mode}`),
  search: (q: string) => get<Brief[]>(`/api/search?q=${encodeURIComponent(q)}`),
};
