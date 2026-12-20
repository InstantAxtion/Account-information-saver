import { useEffect, useState } from "react";

interface Ask {
  title: string;
  message?: string;
  confirm?: string;
  cancel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

let push: ((a: Ask) => void) | null = null;

/** Styled replacement for window.confirm(). Resolves true if the user confirms. */
export function ask(title: string, opts: Omit<Ask, "title" | "resolve"> = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (push) push({ title, ...opts, resolve });
    else resolve(window.confirm(title));
  });
}

/** Mount once near the root. */
export function DialogHost() {
  const [cur, setCur] = useState<Ask | null>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    push = (a) => {
      setClosing(false);
      setCur(a);
    };
    return () => {
      push = null;
    };
  }, []);

  if (!cur) return null;
  const done = (ok: boolean) => {
    setClosing(true);
    window.setTimeout(() => {
      cur.resolve(ok);
      setCur(null);
    }, 160);
  };

  return (
    <div className={`modal dialog ${closing ? "closing" : ""}`} onClick={() => done(false)}>
      <div className="card narrow" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>{cur.title}</h2>
        {cur.message && <p className="muted">{cur.message}</p>}
        <div className="row dialog-actions">
          <button type="button" className="ghost" onClick={() => done(false)}>{cur.cancel ?? "Cancel"}</button>
          <button type="button" className={cur.danger ? "dangerfill" : "primary"} autoFocus onClick={() => done(true)}>
            {cur.confirm ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
