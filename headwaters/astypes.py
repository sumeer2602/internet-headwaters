"""Normalise AS business type labels from several sources into one small vocabulary.

Vocabulary (the colours in the UI):
    access      eyeball / access ISP, telecom, mobile
    transit     network service provider selling transit
    hosting     hosting, cloud, CDN, content
    education   universities, research networks
    government  government, public administration, military
    enterprise  any other organisation at the edge
    other       non profit, route servers, IXP infrastructure

Each source gives at most one vote. The final type is the majority; ties go to the
higher priority source (PeeringDB, then ipinfo, then ASdb). access and transit count
as the same family when deciding whether sources disagree.
"""
from __future__ import annotations

TYPES = ["access", "transit", "hosting", "education", "government", "enterprise", "other"]
PRIORITY = ["peeringdb", "ipinfo", "asdb"]
FAMILY = {"access": "isp", "transit": "isp"}

_IPINFO = {
    "isp": "access",
    "hosting": "hosting",
    "business": "enterprise",
    "education": "education",
    "government": "government",
}

_PDB = {
    "cable/dsl/isp": "access",
    "nsp": "transit",
    "content": "hosting",
    "educational/research": "education",
    "enterprise": "enterprise",
    "government": "government",
    "non-profit": "other",
    "route server": "other",
    "network services": "other",
}


def from_ipinfo(value: str | None) -> str | None:
    return _IPINFO.get((value or "").strip().lower())


def from_peeringdb(info_types) -> str | None:
    """PeeringDB has info_type (str) and newer info_types (list). Transit wins over access."""
    if isinstance(info_types, str):
        info_types = [info_types]
    mapped = [_PDB.get((t or "").strip().lower()) for t in (info_types or [])]
    mapped = [m for m in mapped if m]
    if not mapped:
        return None
    for pref in ("transit", "access", "hosting", "education", "government", "enterprise", "other"):
        if pref in mapped:
            return pref
    return mapped[0]


def from_asdb(categories: list[tuple[str, str]]) -> str | None:
    """ASdb lists (layer1, layer2) category pairs; all apply, order has no meaning."""
    if not categories:
        return None
    l1 = " | ".join(c[0] for c in categories).lower()
    l2 = " | ".join(c[1] for c in categories).lower()
    if "internet service provider" in l2 or "phone provider" in l2 or "satellite" in l2:
        return "access"
    if any(k in l2 for k in ("hosting", "cloud", "content delivery", "online informational content",
                             "streaming", "search")):
        return "hosting"
    if "education" in l1 or "research" in l1:
        return "education"
    if "government" in l1 or "military" in l1 or "public administration" in l1:
        return "government"
    if "nonprofit" in l1:
        return "other"
    if all(c[0].lower() == "computer and information technology" for c in categories) and \
            set(c[1].lower() for c in categories) <= {"", "other"}:
        return "other"
    return "enterprise"


def vote(votes: dict[str, str | None]) -> tuple[str | None, bool]:
    """Return (final type, sources disagree). votes maps source name to normalised type."""
    present = {s: v for s, v in votes.items() if v}
    if not present:
        return None, False
    counts: dict[str, int] = {}
    for v in present.values():
        counts[v] = counts.get(v, 0) + 1
    best = max(counts.values())
    tied = {v for v, c in counts.items() if c == best}
    final = None
    for src in PRIORITY:
        if present.get(src) in tied:
            final = present[src]
            break
    if final is None:
        final = sorted(tied)[0]
    # PeeringDB knows transit vs access best; keep its finer label inside the ISP family.
    if FAMILY.get(final) == "isp" and present.get("peeringdb") in ("access", "transit"):
        final = present["peeringdb"]
    families = {FAMILY.get(v, v) for v in present.values()}
    return final, len(families) > 1
