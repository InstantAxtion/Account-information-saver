import { useEffect, useState } from "react";
import type { Account } from "../types";
import { isEbayLink, lastCopiedListing, pasteToAccounts, readListingFromLink, type CopiedListing } from "../extension";

/**
 * Paste one listing to several eBay accounts: the extension signs in to each picked account
 * in turn and makes the draft there.
 */
export default function MultiPasteDialog({ accounts, preselected, onClose }: { accounts: Account[]; preselected: Set<string>; onClose: () => void }) {
  const usable = accounts.filter((a) => a.email && a.password && a.status !== "deleted");
  const [listing, setListing] = useState<CopiedListing | null>(null);
  const [link, setLink] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(usable.filter((a) => preselected.has(a.id)).map((a) => a.id)));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    lastCopiedListing().then(setListing).catch(() => {});
  }, []);

  async function readLink() {
    setError("");
    setBusy(true);
    try {
      setListing(await readListingFromLink(link, setStatus));
      setStatus("");
      setLink("");
    } catch (e) {
      setError((e as Error).message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!listing) return;
    setError("");
    setBusy(true);
    try {
      const list = usable.filter((a) => picked.has(a.id)).map((a) => ({ email: a.email, password: a.password }));
      await pasteToAccounts(listing, list);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const toggle = (id: string) => {
    const n = new Set(picked);
    n.has(id) ? n.delete(id) : n.add(id);
    setPicked(n);
  };
  const allOn = usable.length > 0 && usable.every((a) => picked.has(a.id));

  return (
    <div className="modal" onClick={busy ? undefined : onClose}>
      <div className="card narrow multipaste" onClick={(e) => e.stopPropagation()}>
        <h2>Paste listing to several accounts</h2>
        {listing ? (
          <div className="mp-listing">
            {listing.images[0] && <img src={listing.images[0]} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />}
            <div>
              <b>{listing.title}</b>
              <div className="muted small">
                {listing.images.length} photos · {listing.specifics.length} item specifics{listing.description ? " · description" : ""}
              </div>
            </div>
          </div>
        ) : (
          <p className="muted small">Nothing copied yet. Press Copy listing on an eBay item page, or paste its link here:</p>
        )}
        <div className="row linkrow">
          <input placeholder={listing ? "Or use another listing: paste its link" : "https://www.ebay.com/itm/…"} value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} />
          <button type="button" onClick={readLink} disabled={busy || !isEbayLink(link)}>Read</button>
        </div>

        <div className="row spread mp-head">
          <span className="small muted">{picked.size} of {usable.length} accounts</span>
          <button type="button" className="ghost small" onClick={() => setPicked(allOn ? new Set() : new Set(usable.map((a) => a.id)))}>{allOn ? "None" : "All"}</button>
        </div>
        <div className="mp-list">
          {usable.map((a) => (
            <label key={a.id} className={`mp-row st-${a.status}`}>
              <input type="checkbox" checked={picked.has(a.id)} onChange={() => toggle(a.id)} />
              <span className="mp-email">{a.email}</span>
              {a.ebayUser && <span className="mp-ebay">{a.ebayUser}</span>}
              {a.status !== "active" && <span className="mp-st">{a.status}</span>}
            </label>
          ))}
          {!usable.length && <p className="muted small">No accounts with an email and password.</p>}
        </div>

        <p className="muted small">
          For each account it signs out of eBay, signs in as that account, and pastes the listing. You pick the category on each one (and answer any eBay
          check). After each paste it saves the draft and moves to the next account after 20 seconds.
        </p>
        {status && <p className="success small">{status}</p>}
        {error && <p className="error small">{error}</p>}
        <div className="row dialog-actions">
          <button className="ghost" onClick={onClose} disabled={busy}>Close</button>
          <button className="primary" onClick={start} disabled={busy || !listing || picked.size === 0}>
            Start ({picked.size})
          </button>
        </div>
      </div>
    </div>
  );
}
