"use client";

import { useId } from "react";
import { motion } from "framer-motion";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** The site's frosted card as a layer behind its content: on the card itself, its blur would trap the full-screen view. */
export function Frost({ className }: { className: string }) {
  return <div aria-hidden className={cn("pointer-events-none absolute inset-0", className)} />;
}

export const SEGMENTS = "rounded-full border border-white/80 bg-zinc-200/60 p-1 shadow-inner dark:border-white/10";

export function Segments<T extends string>({ label, value, options, onChange, wide }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void; wide?: boolean }) {
  const id = useId();
  return (
    <div className={cn("flex", SEGMENTS, !wide && "w-fit")} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn("relative cursor-pointer rounded-full px-3 py-1.5 text-[11.5px] font-medium transition-colors", wide && "flex-1 px-1", value === o.id ? "font-semibold text-zinc-900" : "text-zinc-600 hover:text-zinc-900")}
        >
          {value === o.id && <motion.span layoutId={id} transition={{ type: "spring", stiffness: 420, damping: 32 }} className="apple-clay-surface absolute inset-0 rounded-full" />}
          <span className="relative z-10">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function PanelTitle({ children, extra }: { children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-3">
      <h3 className="text-[13px] font-semibold text-zinc-900">{children}</h3>
      {extra}
    </div>
  );
}

export function Toggle({ label, note, on, onChange, swatch }: { label: string; note?: string; on: boolean; onChange: (v: boolean) => void; swatch?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-1.5 text-[13px] text-zinc-800">
      {swatch && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: swatch }} />}
      <span className="min-w-0 flex-1">
        {label}
        {note && <span className="block text-[11px] text-zinc-500">{note}</span>}
      </span>
      <Switch checked={on} onCheckedChange={onChange} />
    </label>
  );
}

export const Rule = () => <hr className="my-5 border-black/[0.06] dark:border-white/[0.08]" />;
