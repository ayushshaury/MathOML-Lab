"use client";

import { useId, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Camera, Sigma } from "lucide-react";
import { toast } from "sonner";
import { readEquationPhoto } from "@/components/math/EquationEditor";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { math, preprocess } from "@/lib/math/core";
import { exact } from "@/lib/math/curve";
import { cn } from "@/lib/utils";

/** A number short enough for a label, with a true minus sign. */
export function num(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return "none";
  const a = Math.abs(v);
  if (a < 1e-9) return "0";
  const s = a >= 1e6 || a < 1e-4 ? v.toExponential(2).replace("e+", "e") : String(+v.toPrecision(digits));
  return s.replace(/-/g, "−");
}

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

/** What a key shows, what it types, and how far back from the end the cursor goes. */
export type MathKey = [label: string, add: string, backBy: number];

export function MathKeys({ keys, note, onType }: { keys: MathKey[]; note: string; onType: (add: string, backBy: number) => void }) {
  return (
    <Popover>
      <PopoverTrigger aria-label="Maths keys" title="Maths keys" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700"><Sigma className="h-4 w-4" /></PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="z-[70] w-[272px] rounded-2xl p-3" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="grid grid-cols-6 gap-1.5">
          {keys.map(([label, add, by]) => (
            <button key={label} type="button" title={add} onClick={() => onType(add, by)} className="apple-clay-surface h-9 cursor-pointer rounded-lg text-[12px] font-medium text-zinc-800">{label}</button>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">{note}</p>
      </PopoverContent>
    </Popover>
  );
}

export function PhotoButton({ onRead }: { onRead: (formula: string) => void }) {
  const photo = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const read = async (picked: File) => {
    setReading(true);
    try {
      onRead(await readEquationPhoto(picked));
      toast.success("Formula read. Check it before you go on");
    } catch (err) {
      toast.error((err as Error).message || "Could not read the image");
    } finally {
      setReading(false);
    }
  };
  return (
    <>
      <input
        ref={photo} type="file" accept="image/*" className="hidden" aria-label="Photo of a formula"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (picked) void read(picked);
        }}
      />
      <button type="button" disabled={reading} onClick={() => photo.current?.click()} aria-label="Read a formula from a photo" title="Read a formula from a photo" className="apple-clay-surface flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-zinc-700"><Camera className={cn("h-4 w-4", reading && "animate-pulse")} /></button>
    </>
  );
}

export function save(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const copyText = (text: string, done: string) =>
  navigator.clipboard?.writeText(text).then(() => toast.success(done), () => toast.error("Your browser did not allow copying"));

export function ChartCard({ title, note, dot, extra, className, height = "h-[270px]", children }: { title: string; note: React.ReactNode; dot?: string; extra?: React.ReactNode; className?: string; height?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn("relative min-w-0", className)}>
      <Frost className="apple-glass-card rounded-[22px]" />
      <div className="relative p-4">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="brand-wordmark flex items-center gap-2 text-sm font-bold text-zinc-900">{dot && <span aria-hidden className="h-[3px] w-4 rounded-full" style={{ background: dot }} />}{title}</h2>
            <p className="mt-0.5 truncate text-[11px] tabular-nums text-zinc-500">{note}</p>
          </div>
          {extra}
        </div>
        <div className={cn("mt-3", height)}>{children}</div>
      </div>
    </section>
  );
}

/** One end of a range. Takes sums such as 2*pi, and puts the old number back when the new one makes no sense. */
export function End({ label, value, ok, onChange }: { label: string; value: number; ok: (n: number) => boolean; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    let n = NaN;
    try {
      n = Number(math.evaluate(preprocess(draft.replace(/√(\d+)/g, "sqrt($1)"))));
    } catch { /* not a number yet */ }
    if (Number.isFinite(n) && Math.abs(n) <= 1e4 && ok(n)) {
      if (n !== value) onChange(n);
    } else toast.error(Number.isFinite(n) && Math.abs(n) <= 1e4 ? "The first number must be the smaller one." : "That isn't a number I can use here.");
    setDraft(null);
  };
  return (
    <input
      aria-label={label}
      inputMode="text"
      value={draft ?? exact(value) ?? num(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(null);
      }}
      className="h-8 w-14 rounded-lg border border-white/80 bg-zinc-200/40 text-center font-mono text-xs tabular-nums text-zinc-900 shadow-inner outline-none focus:border-brand/50 dark:border-white/10"
    />
  );
}
