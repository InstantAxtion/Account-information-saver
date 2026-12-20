import { useId } from "react";

/** Shield + keyhole mark. Same artwork as resources/mark.svg (the app icon). */
export default function Logo({ size = 32, glow = true }: { size?: number; glow?: boolean }) {
  const id = useId().replace(/:/g, "");
  const shield = "M256 84 L392 134 Q400 137 400 146 V250 C400 342 340 404 256 432 C172 404 112 342 112 250 V146 Q112 137 120 134 Z";
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" style={{ display: "block", overflow: "visible" }}>
      <defs>
        <linearGradient id={`g${id}`} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" style={{ stopColor: "var(--a1)" }} />
          <stop offset="0.55" style={{ stopColor: "var(--a2)" }} />
          <stop offset="1" style={{ stopColor: "var(--a3)" }} />
        </linearGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".45" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id={`f${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
        <clipPath id={`c${id}`}>
          <path d={shield} />
        </clipPath>
      </defs>
      {glow && <path d={shield} fill={`url(#g${id})`} opacity=".7" filter={`url(#f${id})`} />}
      <path d={shield} fill={`url(#g${id})`} />
      <g clipPath={`url(#c${id})`}>
        <path d="M90 60 L430 60 L430 190 Q256 250 90 190 Z" fill={`url(#s${id})`} />
      </g>
      <path d="M256 112 L370 154 V250 C370 326 322 380 256 404 C190 380 142 326 142 250 V154 Z" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="6" />
      <circle cx="256" cy="236" r="38" fill="#0c0b1d" />
      <path d="M242 258 L228 330 Q227 338 235 338 H277 Q285 338 284 330 L270 258 Z" fill="#0c0b1d" />
    </svg>
  );
}
