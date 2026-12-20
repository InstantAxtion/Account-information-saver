import { useState } from "react";
import { strength } from "../crypto";
import { STATUSES, type Account } from "../types";
import { copySecret, relTime } from "../util";
import Generator from "./Generator";
import { success } from "../haptics";
import { ask } from "./Dialog";
import Icon from "./Icon";

interface Props {
  initial: Account;
  isNew: boolean;
  reusedCount: number;
  onSave: (a: Account) => Promise<void>;
  onRemove: () => Promise<void>;
  onClose: () => void;
  toast: (m: string) => void;
}

export default function AccountEditor({ initial, isNew, reusedCount, onSave, onRemove, onClose, toast }: Props) {
  const [a, setA] = useState<Account>(initial);
  const [show, setShow] = useState(false);
  const [gen, setGen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const set = (patch: Partial<Account>) => setA((p) => ({ ...p, ...patch }));
  const s = strength(a.password);
  const dirty = JSON.stringify(a) !== JSON.stringify(initial);

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    try {
      await onSave(a);
      success();
      onClose();
    } catch (err) {
      toast(`Save failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" onClick={async () => (!dirty || (await ask("Discard changes?", { confirm: "Discard", danger: true }))) && onClose()}>
      <form className="card editor" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="row spread">
          <h2>{isNew ? "Add account" : "Edit account"}</h2>
          <button type="button" className={`star ${a.favorite ? "on" : ""}`} title="Favorite" onClick={() => set({ favorite: !a.favorite })}>
            ★
          </button>
        </div>

        <div className="statuspick">
          {STATUSES.map((st) => (
            <button type="button" key={st.value} className={`pill st-${st.value} ${a.status === st.value ? "on" : ""}`} onClick={() => set({ status: st.value })}>
              {st.label}
            </button>
          ))}
        </div>

        <label>
          Email
          <div className="row">
            <input type="email" required placeholder="name@gmail.com" value={a.email} onChange={(e) => set({ email: e.target.value })} />
            <button type="button" className="icon" title="Copy" onClick={() => copySecret(a.email, toast)}><Icon name="copy" /></button>
          </div>
        </label>
        <label>
          Password
          <div className="row">
            <input type={show ? "text" : "password"} className="mono" placeholder="Password" value={a.password} onChange={(e) => set({ password: e.target.value })} autoComplete="off" />
            <button type="button" className="icon" title={show ? "Hide" : "Show"} onClick={() => setShow(!show)}><Icon name={show ? "eyeOff" : "eye"} /></button>
            <button type="button" className="icon" title="Copy" onClick={() => copySecret(a.password, toast)}><Icon name="copy" /></button>
            {/* Only for new / empty passwords, so a saved password can't be swapped for a random one by accident. */}
            {!initial.password && (
              <button type="button" className="icon" onClick={() => setGen(true)} title="Generate password"><Icon name="dice" /></button>
            )}
          </div>
        </label>
        <label>
          eBay username <span className="muted small">(optional)</span>
          <input placeholder="Shown on the list, e.g. vintage_finds_22" value={a.ebayUser ?? ""} onChange={(e) => set({ ebayUser: e.target.value })} autoComplete="off" autoCapitalize="none" spellCheck={false} />
        </label>
        {a.password && (
          <div className="strength small muted">
            <div className={`meter s${s.score}`}><span /></div>
            <span>
              {s.label}
              {reusedCount > 0 && <span className="error"> · reused</span>}
            </span>
          </div>
        )}

        {!isNew && (
          <p className="small muted">
            Updated {relTime(a.updatedAt)}
            {a.passwordHistory?.length > 0 && (
              <>
                {" · "}
                <a onClick={() => setShowHistory(!showHistory)}>Password history ({a.passwordHistory.length})</a>
              </>
            )}
          </p>
        )}
        {showHistory && (
          <ul className="history">
            {a.passwordHistory.map((h, i) => (
              <li key={i}>
                <span className="mono">{show ? h.password : "••••••••"}</span>
                <span className="muted small">{new Date(h.changedAt).toLocaleString()}</span>
                <button type="button" onClick={() => copySecret(h.password, toast)}>Copy</button>
              </li>
            ))}
          </ul>
        )}

        <div className="row spread">
          {!isNew ? (
            <button
              type="button"
              className="danger ghost"
              onClick={async () => {
                if (await ask("Delete this entry?", { message: "It will be removed from all your devices. To just mark the Google account as deleted, set its status to Deleted instead.", confirm: "Delete", danger: true })) {
                  await onRemove();
                  onClose();
                }
              }}
            >
              Delete entry
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button type="button" className="ghost" onClick={onClose}>Cancel</button>
            <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </form>
      {gen && (
        <Generator
          onClose={() => setGen(false)}
          onUse={async (pw) => {
            if (a.password && !(await ask("Replace the password?", { message: "The password in the box will be replaced with the random one.", confirm: "Replace", danger: true }))) return;
            set({ password: pw });
            setShow(true);
            setGen(false);
          }}
        />
      )}
    </div>
  );
}
