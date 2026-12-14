import type { ReactNode } from "react";
import { go, type Route } from "../app/route";

export function Screen(props: { title: string; back?: Route; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`screen${props.wide ? " wide" : ""}`}>
      <header>
        <button className="back" onClick={() => go(props.back ?? { name: "menu" })} aria-label="Back">
          ←
        </button>
        <h1>{props.title}</h1>
      </header>
      <main>{props.children}</main>
    </div>
  );
}

export const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m > 0 ? `${m}:${s.toFixed(2).padStart(5, "0")}` : s.toFixed(2);
};

export function Stars({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span className="stars" aria-label={`${n} of ${of} stars`}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={i < n ? "on" : ""}>
          ★
        </span>
      ))}
    </span>
  );
}

export function download(data: Uint8Array | Blob | string, name: string, type = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const classNames: Record<string, string> = {
  fiveInch: '5" freestyle',
  fiveInchRace: '5" race',
  toothpick3: '3" toothpick',
  cinewhoop: '3" cinewhoop',
  whoop: "Tiny whoop",
  sevenInch: '7" long range',
  xClass: "X-class",
  cineLifter: "Cine lifter",
};
