import type { BriefT, CountryView } from "../types";
import { flag, pct } from "../colors";
import { shortName } from "../names";

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}

/** A few plain sentences that summarise how the country reaches the rest of the internet. */
export default function BriefText({ view, onPick }: { view: CountryView; onPick: (asn: number) => void }) {
  const b = view.brief as BriefT;
  if (!b || !b.exits) return null;
  const unit = b.metric === "users" ? "users" : "addresses";
  const top = b.exits.slice(0, 3);
  const nSO = b.exits.filter((e) => e.state_owned).length;

  return (
    <div className="brief">
      <p>
        {view.country} reaches the rest of the internet through <b>{b.n_exits}</b> exit network{b.n_exits === 1 ? "" : "s"}.{" "}
        The largest {top.length === 1 ? "one carries" : `${top.length} carry`} <b>{pct(b.top3_share, 0)}</b> of its {unit}:
      </p>
      <ol>
        {top.map((e) => (
          <li key={e.asn}>
            <button className="linkbtn inline" onClick={() => onPick(e.asn)}>{shortName(e.name, 30) || `AS${e.asn}`}</button>
            <span className="muted"> AS{e.asn}</span> <b>{pct(e.share, 0)}</b>
            {e.state_owned && <span className="chip so tiny">state owned</span>}
          </li>
        ))}
      </ol>
      <p>
        {b.state_owned_exit_share > 0.005 ? (
          <>State owned exits carry <b>{pct(b.state_owned_exit_share, 0)}</b>{nSO > 0 ? "" : " (outside the top five)"}. </>
        ) : (
          <>No state owned exit carries a visible share. </>
        )}
        {b.foreign_cc.length > 0 && (
          <>Transit comes mostly from {list(b.foreign_cc.slice(0, 3).map((c) => `${flag(c.cc)} ${c.name} (${pct(c.share, 0)})`))}. </>
        )}
        {b.no_foreign_share > 0.05 && (
          <><b>{pct(b.no_foreign_share, 0)}</b> sits under networks that buy no transit abroad (top tier or peering only). </>
        )}
      </p>
      <p className="note small">Shares come from a simple model: {unit} are split equally across providers. See the Flow view.</p>
    </div>
  );
}
