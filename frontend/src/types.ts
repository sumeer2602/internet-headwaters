export type NodeT = {
  id: string;
  kind: "as" | "bundle";
  asn: number | null;
  name: string;
  layer: string;
  type: string;
  geo_cc?: string | null;
  reg_cc?: string | null;
  org_id?: string | null;
  org_name?: string | null;
  users: number;
  v4: number;
  cone: number;
  foreign: boolean;
  flags: string[];
  n_dom_customers?: number | null;
  x: number;
  y: number;
  size: number;
  share: number;
  members?: number[];
  n_members?: number;
  primary?: number | null;
  primary_name?: string | null;
  type_mix?: Record<string, number>;
  n_state_owned?: number;
  member_briefs?: Brief[];
};

export type EdgeT = { source: string; target: string; rel: "p2c" | "p2p"; w: number };
export type LayerT = { key: string; name: string; y: number; rows: number; count: number };

export type FlowNode = { id: string; col: number; asn: number | null; name: string; cc: string | null; type: string; state_owned?: boolean };
export type FlowT = { metric: string; total: number; nodes: FlowNode[]; links: { source: string; target: string; value: number }[] };
export type BriefT = {
  metric: string;
  n_exits: number;
  exits: { asn: number; name: string; share: number; state_owned: boolean; role: string | null }[];
  top3_share: number;
  foreign_top: { asn: number; name: string; cc: string | null; share: number }[];
  foreign_cc: { cc: string; name: string; share: number }[];
  no_foreign_share: number;
  state_owned_exit_share: number;
};

export type CountryView = {
  cc: string;
  country: string;
  mode: string;
  snapshot: string;
  nodes: NodeT[];
  edges: EdgeT[];
  layers: LayerT[];
  stats: Record<string, number>;
  flow: FlowT;
  brief: BriefT | Record<string, never>;
};

export type Brief = {
  asn: number;
  name: string;
  cc: string | null;
  type: string | null;
  cone: number;
  users?: number;
  v4?: number;
  domestic?: boolean;
};

export type AsCard = {
  asn: number;
  name: string;
  domain: string | null;
  org_id: string | null;
  org_name: string | null;
  reg_cc: string | null;
  geo_cc: string | null;
  geo_share: number | null;
  v4_geo: number;
  v4_announced: number;
  n_prefixes: number;
  cone: number;
  type: string | null;
  type_disagree: number;
  type_ipinfo: string | null;
  type_peeringdb: string | null;
  type_asdb: string | null;
  ipinfo_type_raw: string | null;
  peeringdb_types_raw: string[] | null;
  asdb_raw: [string, string][] | null;
  pdb_traffic: string | null;
  pdb_scope: string | null;
  website: string | null;
  n_ixps: number;
  state_owned: string | null;
  so_owner_cc: string | null;
  so_quote: string | null;
  so_url: string | null;
  so_conglomerate: string | null;
  context_cc: string | null;
  domestic: boolean;
  geo_top: { cc: string; share: number; v4: number }[];
  users: { cc: string; users: number; pct_cc: number }[];
  providers: Brief[];
  customers: Brief[];
  peers: Brief[];
  siblings: Brief[];
  n_siblings: number;
};

export type Country = { cc: string; name: string; n_as: number };

export type Settings = {
  cc: string;
  mode: "geo" | "reg";
  stubs: "bundle" | "all" | "none";
  p2p: boolean;
  sizeBy: "users" | "v4";
  colorBy: "type" | "layer";
  canvas: "hierarchy" | "flow";
  bundle: boolean;
  /** Second country for the comparison flow, or null. */
  vs: string | null;
};

export type CompareSide = {
  cc: string;
  name: string;
  metric: string;
  total: number;
  n_domestic: number;
  n_exits: number;
  top3_share: number;
  state_owned_exit_share: number;
  /** Share of this country that leaves through networks of the other country. */
  via_other_share: number;
  /** Share that leaves through foreign upstreams both countries use. */
  shared_share: number;
  no_foreign_share: number;
  n_upstreams: number;
};
export type CompareNode = { id: string; asn: number | null; name: string; cc: string | null; type: string; state_owned: boolean };
export type CompareExit = CompareNode & { share: number };
export type CompareMid = CompareNode & {
  group: "a_only" | "shared" | "b_only" | "other" | "none";
  /** Set when the upstream is a network of one of the two countries. */
  home: "a" | "b" | null;
  a_share: number;
  b_share: number;
};
export type CompareLink = { side: "a" | "b"; source: string; target: string; value: number };
export type CompareT = {
  snapshot: string;
  mode: string;
  size_by: string;
  a: CompareSide;
  b: CompareSide;
  n_shared: number;
  exits: { a: CompareExit[]; b: CompareExit[] };
  middle: CompareMid[];
  links: CompareLink[];
};
