import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CELL_LABEL, type Cell } from "./lib/state";

const BTN = {
  primary: "bg-ink text-white hover:bg-ink/90",
  plain: "bg-white text-ink ring-1 ring-slate-300 hover:ring-slate-400",
  quiet: "text-ink-2 hover:bg-slate-200/60",
  danger: "bg-white text-pen ring-1 ring-pen/40 hover:bg-pen/5",
};
export function Button({ tone = "plain", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof BTN }) {
  return (
    <button
      {...p}
      className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BTN[tone]} ${className}`}
    />
  );
}

export const CELL_STYLE: Record<Cell, string> = {
  off: "",
  none: "text-slate-400 border border-dashed border-slate-300",
  file: "text-ink bg-white ring-1 ring-slate-400",
  work: "text-ink bg-hl/50 animate-pulse",
  draft: "text-ink bg-hl",
  done: "text-white bg-ok",
  warn: "text-white bg-pen",
};
export function CellBadge({ cell, className = "" }: { cell: Cell; className?: string }) {
  if (cell === "off") return <span className="text-slate-300" aria-label="해당 없음">·</span>;
  return <span className={`inline-block rounded px-2 py-1 text-xs font-semibold ${CELL_STYLE[cell]} ${className}`}>{CELL_LABEL[cell]}</span>;
}

export function Panel({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-slate-300 bg-white ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <h3 className="font-bold tracking-tight">{title}</h3>
          {action}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export const field = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed focus:border-ink focus:outline-none";
export const label = "mb-1 block text-sm font-semibold text-ink-2";

export function ErrorLine({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="mt-2 text-sm font-medium text-pen">{children}</p>;
}
