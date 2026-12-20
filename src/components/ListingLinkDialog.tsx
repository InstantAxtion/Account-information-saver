import { useState } from "react";
import { copyListingFromLink, isEbayLink } from "../extension";

/** Paste an eBay listing link → a draft of it is started on the eBay account signed in right now. */
export default function ListingLinkDialog({ onClose }: { onClose: () => void }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function go() {
    setError("");
    setBusy(true);
    try {
      const l = await copyListingFromLink(link, setStatus);
      setStatus(`Copied "${l.title.slice(0, 60)}" · ${l.images.length} photos. Pick the category on eBay and the rest fills in.`);
    } catch (e) {
      setError((e as Error).message);
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  async function pasteFromClipboard() {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) setLink(t);
    } catch {
      /* no clipboard access: user types/pastes */
    }
  }

  return (
    <div className="modal" onClick={busy ? undefined : onClose}>
      <div className="card narrow" onClick={(e) => e.stopPropagation()}>
        <h2>Copy an eBay listing</h2>
        <p className="muted small">
          Paste the link to a listing. It's copied with its photos, title, price, condition, item specifics and description, and a new
          listing is started on the eBay account you're signed in to now. eBay keeps it as a draft.
        </p>
        <div className="row linkrow">
          <input autoFocus placeholder="https://www.ebay.com/itm/…" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Enter" && isEbayLink(link) && !busy && go()} />
          <button type="button" onClick={pasteFromClipboard} disabled={busy}>Paste</button>
        </div>
        {link && !isEbayLink(link) && <p className="error small">That doesn't look like an eBay link.</p>}
        {status && <p className="success small">{status}</p>}
        {error && <p className="error small">{error}</p>}
        <p className="muted small">Only copy listings whose photos and text are yours. eBay suspends accounts for copying other sellers' listings.</p>
        <div className="row dialog-actions">
          <button className="ghost" onClick={onClose} disabled={busy}>Close</button>
          <button className="primary" onClick={go} disabled={busy || !isEbayLink(link)}>{busy ? "Copying…" : "Make draft"}</button>
        </div>
      </div>
    </div>
  );
}
