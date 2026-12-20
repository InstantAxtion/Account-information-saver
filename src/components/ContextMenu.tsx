import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";

export type MenuEntry =
  | { label: string; icon?: string; color?: string; checked?: boolean; danger?: boolean; disabled?: boolean; onClick: () => void }
  | { section: string }
  | "sep";

interface Props {
  x: number;
  y: number;
  title: string;
  entries: MenuEntry[];
  onClose: () => void;
}

/** Right-click menu at the cursor on desktop; a bottom sheet on phones (long-press). */
export default function ContextMenu({ x, y, title, entries, onClose }: Props) {
  const phone = window.matchMedia("(max-width: 640px)").matches;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({ left: x, top: y, visibility: "hidden" });
  const [closing, setClosing] = useState(false);

  const close = () => {
    setClosing(true);
    window.setTimeout(onClose, 140);
  };

  useLayoutEffect(() => {
    if (phone || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
    const flipUp = y + r.height + 8 > window.innerHeight;
    const top = flipUp ? Math.max(8, y - r.height) : y;
    setPos({ left, top, transformOrigin: `${x - left}px ${flipUp ? "bottom" : "top"}` });
  }, [x, y, phone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onScroll = () => close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const list = (
    <div className="opts ctx" role="menu" aria-label={title}>
      {entries.map((e, i) => {
        if (e === "sep") return <div key={i} className="ctxsep" />;
        if ("section" in e) return <div key={i} className="ctxsection">{e.section}</div>;
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={e.disabled}
            className={`opt ${e.danger ? "danger" : ""} ${e.checked ? "on" : ""}`}
            style={{ "--c": e.color ?? "var(--violet)" } as React.CSSProperties}
            onClick={() => {
              e.onClick();
              close();
            }}
          >
            {e.color ? <span className="dot" /> : e.icon ? <Icon name={e.icon} size={17} /> : null}
            <span className="lbl">{e.label}</span>
            {e.checked && <Icon name="check" size={16} />}
          </button>
        );
      })}
    </div>
  );

  return createPortal(
    phone ? (
      <div className={`modal ${closing ? "closing" : ""}`} onClick={close} onContextMenu={(e) => e.preventDefault()}>
        <div className="card sheet" onClick={(e) => e.stopPropagation()}>
          <h2 className="ctxtitle">{title}</h2>
          {list}
        </div>
      </div>
    ) : (
      <div
        className={`popwrap ${closing ? "closing" : ""}`}
        onClick={close}
        onContextMenu={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <div ref={ref} className="pop ctxpop" style={pos} onClick={(e) => e.stopPropagation()}>
          <div className="ctxhead">{title}</div>
          {list}
        </div>
      </div>
    ),
    document.body
  );
}
