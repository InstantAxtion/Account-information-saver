import { useMemo, useState } from "react";
import { generatePassword } from "../crypto";
import Icon from "./Icon";

const WORDS = [
  "amber", "arrow", "atlas", "blaze", "bloom", "breeze", "cedar", "cloud", "comet", "coral", "crest", "dawn", "drift",
  "ember", "falcon", "fern", "flint", "frost", "glade", "harbor", "hazel", "jade", "lark", "lunar", "maple", "meadow",
  "nova", "oak", "onyx", "orbit", "pebble", "pine", "pixel", "quartz", "raven", "ridge", "river", "sage", "shadow",
  "sierra", "sky", "solar", "sparrow", "spruce", "stone", "storm", "summit", "swift", "tide", "timber", "vale", "willow",
  "wolf", "zephyr",
];
const TAGS = ["shopping", "social", "news", "work", "games", "banking", "travel", "school", "promo", "signup"];

function rand(n: number) {
  return crypto.getRandomValues(new Uint32Array(1))[0] % n;
}
const pick = <T,>(a: T[]) => a[rand(a.length)];
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Gmail rules: 6–30 chars, letters/digits/dots, starts & ends with letter or digit, no double dots. */
export function validGmailUser(u: string) {
  const plain = u.replace(/\./g, "");
  return plain.length >= 6 && u.length <= 30 && /^[a-z0-9](?:[a-z0-9]|\.(?!\.))*[a-z0-9]$/.test(u);
}

function ideas(first: string, last: string, keyword: string, year: string, count: number): string[] {
  const f = clean(first), l = clean(last), k = clean(keyword), y = year.replace(/\D/g, "").slice(-4);
  const yy = y.slice(-2);
  const num = () => String(rand(900) + 10);
  const out = new Set<string>();
  const add = (u: string) => validGmailUser(u) && out.add(u);
  const pats: (() => string)[] = [];
  if (f && l) {
    pats.push(
      () => `${f}.${l}`, () => `${f}${l}`, () => `${l}.${f}`, () => `${f[0]}${l}`, () => `${f}.${l[0]}`,
      () => `${f}${l}${yy || num()}`, () => `${f}.${l}.${y || num()}`, () => `${f[0]}.${l}${num()}`,
      () => `${f}${l[0]}${num()}`, () => `the.${f}.${l}`, () => `${f}.${l}.${pick(WORDS)}`, () => `real${f}${l}`
    );
  } else if (f || l) {
    const n = f || l;
    pats.push(() => `${n}.${pick(WORDS)}`, () => `${n}${num()}`, () => `${pick(WORDS)}.${n}`, () => `${n}.${y || num()}`, () => `its${n}${yy || num()}`);
  }
  if (k) {
    const n = f || l || pick(WORDS);
    pats.push(() => `${n}.${k}`, () => `${k}.${n}`, () => `${k}${num()}`, () => `${k}.${pick(WORDS)}`, () => `${n}${k}${yy || num()}`);
  }
  pats.push(() => `${pick(WORDS)}.${pick(WORDS)}${num()}`, () => `${pick(WORDS)}${pick(WORDS)}`);
  for (let i = 0; i < 400 && out.size < count; i++) add(pick(pats)());
  // Deterministic patterns first, then random
  return [...out];
}

function dotVariants(user: string, max: number): string[] {
  const u = user.replace(/\./g, "");
  const gaps = u.length - 1;
  if (gaps < 1) return [];
  const total = 2 ** Math.min(gaps, 30);
  const seen = new Set<number>();
  const out: string[] = [];
  const tries = Math.min(total - 1, max);
  while (out.length < tries) {
    const mask = total <= 64 ? out.length + 1 : rand(total - 1) + 1;
    if (seen.has(mask)) continue;
    seen.add(mask);
    let s = "";
    for (let i = 0; i < u.length; i++) {
      s += u[i];
      if (i < gaps && mask & (1 << i)) s += ".";
    }
    out.push(s);
  }
  return out;
}

interface Props {
  onUse: (email: string, password: string) => void;
  onClose: () => void;
  copy: (text: string) => void;
}

export default function GmailGenerator({ onUse, onClose, copy }: Props) {
  const [tab, setTab] = useState<"new" | "alias">("new");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [keyword, setKeyword] = useState("");
  const [year, setYear] = useState("");
  const [seed, setSeed] = useState(0);
  const [base, setBase] = useState("");
  const [tag, setTag] = useState("");

  const newList = useMemo(() => ideas(first, last, keyword, year, 12), [first, last, keyword, year, seed]);

  const aliasList = useMemo(() => {
    const m = base.trim().toLowerCase().match(/^([a-z0-9.]+)(?:\+[^@]*)?(?:@(gmail|googlemail)\.com)?$/);
    if (!m) return [];
    const user = m[1].replace(/\./g, "");
    const plus = (tag.trim() ? [clean(tag)] : TAGS.slice(0, 5)).filter(Boolean).map((t) => `${user}+${t}@gmail.com`);
    const dots = dotVariants(user, 8).map((v) => `${v}@gmail.com`);
    return [...plus, ...dots, `${user}@googlemail.com`];
  }, [base, tag, seed]);

  const Row = ({ email }: { email: string }) => (
    <li key={email}>
      <span className="addr">
        {email.split("@")[0]}
        <wbr />
        <span className="muted">@{email.split("@")[1]}</span>
      </span>
      <span className="row">
        <button type="button" className="icon" title="Copy" onClick={() => copy(email)}><Icon name="copy" /></button>
        {tab === "new" && (
          <button type="button" className="primary" onClick={() => onUse(email, generatePassword({ length: 20, upper: true, digits: true, symbols: true }))}>
            Save
          </button>
        )}
      </span>
    </li>
  );

  return (
    <div className="modal" onClick={onClose}>
      <div className="card editor" onClick={(e) => e.stopPropagation()}>
        <h2>Gmail generator</h2>
        <div className="tabs">
          <button type="button" className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}>New address ideas</button>
          <button type="button" className={tab === "alias" ? "on" : ""} onClick={() => setTab("alias")}>Aliases of my Gmail</button>
        </div>

        {tab === "new" ? (
          <>
            <p className="muted small">
              Ideas for a new Gmail username. Try one at accounts.google.com/signup, since Google decides if it's free. Tap <b>Save</b> to add it here with a strong password.
            </p>
            <div className="grid2">
              <label>First name<input value={first} onChange={(e) => setFirst(e.target.value)} /></label>
              <label>Last name<input value={last} onChange={(e) => setLast(e.target.value)} /></label>
              <label>Keyword (optional)<input placeholder="e.g. gaming, music" value={keyword} onChange={(e) => setKeyword(e.target.value)} /></label>
              <label>Year (optional)<input inputMode="numeric" placeholder="e.g. 2008" value={year} onChange={(e) => setYear(e.target.value)} /></label>
            </div>
            <button type="button" onClick={() => setSeed(seed + 1)}>↻ More ideas</button>
            <ul className="history">{newList.map((u) => Row({ email: `${u}@gmail.com` }))}</ul>
          </>
        ) : (
          <>
            <p className="muted small">
              Every address below delivers to the <b>same inbox</b>. Gmail ignores dots and anything after a "+". Use them to sort sign-ups or spot who shares your email.
            </p>
            <label>Your Gmail<input type="email" placeholder="name@gmail.com" value={base} onChange={(e) => setBase(e.target.value)} /></label>
            <label>Custom +tag (optional)<input placeholder="e.g. netflix" value={tag} onChange={(e) => setTag(e.target.value)} /></label>
            {base && aliasList.length === 0 && <p className="error small">Enter a Gmail address, like name@gmail.com</p>}
            {aliasList.length > 0 && <button type="button" onClick={() => setSeed(seed + 1)}>↻ Shuffle dot versions</button>}
            <ul className="history">{aliasList.map((e) => Row({ email: e }))}</ul>
          </>
        )}
        <div className="row spread">
          <span />
          <button type="button" className="ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
