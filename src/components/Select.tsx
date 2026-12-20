import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

export interface Option<T extends string> {
  value: T;
  label: string;
  color?: string;
}

interface Props<T extends string> {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  title: string;
  className?: string;
}

const isPhone = () => window.matchMedia("(max-width: 640px)").matches;

/** A styled replacement for <select>: bottom sheet on phones, popover on desktop. */
export default function Select<T extends string>({ value, options, onChange, title, className = "" }: Props<T>) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const btn = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value) ?? options[0];
  const phone = open && isPhone();

  const close = () => {
    setClosing(true);
    window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 160);
  };

  useLayoutEffect(() => {
    if (!open || phone || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = options.length * 44 + 12;
    const above = r.bottom + h + 8 > window.innerHeight;
    setPos({
      left: Math.min(r.left, window.innerWidth - 200),
      minWidth: Math.max(r.width, 180),
      ...(above ? { bottom: window.innerHeight - r.top + 6, transformOrigin: "bottom left" } : { top: r.bottom + 6 }),
    });
  }, [open, phone, options.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const list = (
    <div className="opts" role="listbox" aria-label={title}>
      {options.map((o) => (
        <button
          type="button"
          role="option"
          aria-selected={o.value === value}
          key={o.value}
          className={`opt ${o.value === value ? "on" : ""}`}
          style={{ "--c": o.color ?? "var(--violet)" } as React.CSSProperties}
          onClick={() => {
            if (o.value !== value) onChange(o.value);
            close();
          }}
        >
          {o.color && <span className="dot" />}
          <span className="lbl">{o.label}</span>
          {o.value === value && <Icon name="check" size={18} />}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`sel ${className}`}
        style={{ "--c": current.color ?? "var(--text)" } as React.CSSProperties}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {current.color && <span className="dot" />}
        <span className="lbl">{current.label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open &&
        createPortal(
          phone ? (
            <div className={`modal ${closing ? "closing" : ""}`} onClick={close}>
              <div className="card sheet" onClick={(e) => e.stopPropagation()}>
                <h2>{title}</h2>
                {list}
              </div>
            </div>
          ) : (
            <div className={`popwrap ${closing ? "closing" : ""}`} onClick={close}>
              <div className="pop" style={pos} onClick={(e) => e.stopPropagation()}>
                {list}
              </div>
            </div>
          ),
          document.body
        )}
    </>
  );
}

