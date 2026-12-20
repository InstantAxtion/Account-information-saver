import { useState } from "react";
import { generatePassword, strength } from "../crypto";

export default function Generator({ onUse, onClose }: { onUse?: (pw: string) => void; onClose: () => void }) {
  const [opts, setOpts] = useState({ length: 20, upper: true, digits: true, symbols: true });
  const [pw, setPw] = useState(() => generatePassword(opts));
  const regen = (o = opts) => setPw(generatePassword(o));
  const set = (patch: Partial<typeof opts>) => {
    const o = { ...opts, ...patch };
    setOpts(o);
    regen(o);
  };
  const s = strength(pw);

  return (
    <div className="modal" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="card narrow" onClick={(e) => e.stopPropagation()}>
        <h2>Password generator</h2>
        <div className="genout mono">{pw}</div>
        <div className={`meter s${s.score}`}>
          <span />
        </div>
        <p className="muted small">{s.label}</p>
        <label>
          Length: {opts.length}
          <input type="range" min={8} max={64} value={opts.length} onChange={(e) => set({ length: +e.target.value })} />
        </label>
        <div className="row wrap">
          <label className="check"><input type="checkbox" checked={opts.upper} onChange={(e) => set({ upper: e.target.checked })} /> A–Z</label>
          <label className="check"><input type="checkbox" checked={opts.digits} onChange={(e) => set({ digits: e.target.checked })} /> 0–9</label>
          <label className="check"><input type="checkbox" checked={opts.symbols} onChange={(e) => set({ symbols: e.target.checked })} /> !@#</label>
        </div>
        <div className="row">
          <button type="button" onClick={() => regen()}>↻ New</button>
          <button type="button" onClick={() => navigator.clipboard.writeText(pw)}>Copy</button>
          {onUse && (
            <button type="button" className="primary" onClick={() => onUse(pw)}>
              Use this password
            </button>
          )}
          <button type="button" className="ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
