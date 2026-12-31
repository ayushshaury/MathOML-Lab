"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { MotionConfig, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { MathText } from "@/components/math/MathText";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { POINT_COUNT, createHeroScene, type DescentReadout, type HeroScene, type HeroStage } from "./hero-scene";

const LINES = ["Explore data,", "visualize surfaces,", "and solve math."];
const STAGES = ["Data", "Surface", "Solve"];
/** The view the page opens on, as an index into STAGES and LINES. */
const DEFAULT_STAGE: HeroStage = 1;
/** The site's three fields, each lit while the hero shows the stage that belongs to it. */
const FIELDS: { label: string; stage: HeroStage }[] = [
  { label: "Mathematics", stage: 1 },
  { label: "Data Analysis", stage: 0 },
  { label: "Machine Learning", stage: 2 },
];

const SURFACE_TEX =
  "f(x,y)=3(1-x)^2e^{-x^2-(y+1)^2}-10\\left(\\tfrac{x}{5}-x^3-y^5\\right)e^{-x^2-y^2}-\\tfrac13e^{-(x+1)^2-y^2}";

interface HomeHeroProps {
  /** Logo tile and name; both take their size from the font size around them. */
  mark: ReactNode;
  wordmark: ReactNode;
  onOpenTool: (id: string) => void;
}

export function HomeHero({ mark, wordmark, onOpenTool }: HomeHeroProps) {
  const reduced = useReducedMotion();
  const theme = useTheme();
  const [stage, setStage] = useState<HeroStage>(DEFAULT_STAGE);
  const section = useRef<HTMLElement | null>(null);
  const sceneHost = useRef<HTMLDivElement | null>(null);
  const anchor = useRef<HTMLDivElement | null>(null);
  const readout = useRef<HTMLSpanElement | null>(null);
  const scene = useRef<HeroScene | null>(null);

  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end start"] });
  const textY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : -60]);

  useEffect(() => {
    const host = sceneHost.current;
    const box = anchor.current;
    if (!host || !box) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const onReadout = (r: DescentReadout) => {
      if (!readout.current) return;
      const n = (v: number, d = 3) => v.toFixed(d).replace("-", "\u2212");
      readout.current.textContent = `step ${r.step}  f(${n(r.x, 2)}, ${n(r.y, 2)}) = ${n(r.f)}  |\u2207f| = ${n(r.grad)}`;
    };
    const build = (at: HeroStage) => {
      scene.current?.destroy();
      const dark = document.documentElement.classList.contains("dark");
      scene.current = createHeroScene(host, box, { still, dark, onReadout, onRestored: build });
      scene.current?.setStage(at);
    };
    build(DEFAULT_STAGE);
    return () => {
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setDark(theme === "dark");
  }, [theme]);

  const goTo = (next: HeroStage) => {
    setStage(next);
    scene.current?.setStage(next);
  };

  const handlePointer = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch") return;
    const box = e.currentTarget.getBoundingClientRect();
    scene.current?.setPointer(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      ((e.clientY - box.top) / box.height) * 2 - 1
    );
  };

  const handleDrop = (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (scene.current?.dropAt(e.clientX - box.left, e.clientY - box.top)) setStage(2);
  };

  const after = (seconds: number) => ({ animationDelay: `${seconds}s` });

  /** All three captions share one grid cell, so switching stage never moves the layout. */
  const caption = (i: HeroStage) => ({
    "aria-hidden": stage !== i,
    className: cn(
      "[grid-area:1/1] flex flex-wrap items-center justify-center gap-x-4 gap-y-1 transition-opacity duration-500",
      stage === i ? "opacity-100" : "opacity-0"
    ),
  });

  return (
    <MotionConfig reducedMotion="user">
      <section ref={section} onPointerMove={handlePointer} className="@container relative isolate">
        {/* Same blue / indigo / emerald atmosphere as the rest of the page. It reaches up behind the floating top bar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-16 bottom-0 -z-10 [mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
          style={{
            background:
              "radial-gradient(46% 56% at 71% 50%, rgba(0,113,227,0.13), transparent 72%), radial-gradient(34% 44% at 96% 12%, rgba(99,102,241,0.11), transparent 74%)",
          }}
        />
        <div
          ref={sceneHost}
          onClick={handleDrop}
          role="img"
          aria-label="3D surface of the function shown. The stage buttons switch between its data points, the surface, and gradient descent finding its minimum."
          className="absolute inset-0"
        />

        <div className="home-grid pointer-events-none relative grid grid-cols-1 gap-y-6 pb-6 pt-10 @3xl:gap-y-12 @5xl:min-h-[clamp(600px,calc(100svh-62px),940px)] @5xl:grid-cols-2 @5xl:items-center @5xl:gap-x-10 @5xl:py-8 @7xl:grid-cols-[minmax(0,11fr)_minmax(0,13fr)]">
          <motion.div style={{ y: textY }}>
            {/* Logo strip: name and fields on one line where there is room, stacked where there is not */}
            <div className="hero-rise relative grid w-fit max-w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[0.35em] rounded-[0.62em] border border-white bg-white/70 dark:border-white/80 dark:bg-zinc-50/80 py-[0.32em] pl-[0.4em] pr-[0.6em] text-[clamp(26px,1.9cqw,32px)] shadow-[inset_0_1px_0_#fff,0_1px_2px_rgba(15,23,42,0.05),0_12px_32px_-14px_rgba(15,23,42,0.18)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_12px_32px_-14px_#000] @7xl:flex @7xl:p-[0.22em] @7xl:pr-[0.55em]">
              <div className="row-span-2">{mark}</div>
              {wordmark}
              <span aria-hidden="true" className="hidden h-[0.75em] w-px bg-black/10 dark:bg-zinc-300 @7xl:block" />
              <p className="text-xs font-medium tracking-tight text-zinc-500">
                {FIELDS.map((field, i) => (
                  <Fragment key={field.label}>
                    {i > 0 && <span className="text-zinc-400"> · </span>}
                    <span
                      className={cn(
                        "whitespace-nowrap transition-colors duration-500",
                        stage === field.stage && "text-brand"
                      )}
                    >
                      {field.label}
                    </span>
                  </Fragment>
                ))}
              </p>
              {/* A glint crosses the strip on load and again whenever the stage changes */}
              <span aria-hidden="true" className="absolute inset-0 overflow-hidden rounded-[inherit]">
                <motion.span
                  key={stage}
                  initial={{ x: "-120%", skewX: -14 }}
                  animate={{ x: "520%", skewX: -14 }}
                  transition={{ duration: 1.3, delay: 0.25, ease: "easeInOut" }}
                  className="absolute inset-y-0 left-0 w-1/5 bg-gradient-to-r from-transparent via-[#fff]/40 to-transparent dark:via-[#fff]/20"
                />
              </span>
            </div>

            <h1
              aria-label={LINES.join(" ")}
              className="brand-wordmark mt-7 text-[9.2cqw] font-bold leading-[1.08] tracking-[-0.04em] text-foreground @3xl:text-[7.6cqw] @5xl:mt-8 @5xl:text-[min(4.8cqw,10svh,92px)]"
            >
              {LINES.map((line, i) => (
                <span key={line} aria-hidden="true" className="-mb-[0.26em] -ml-[0.1em] block overflow-hidden pb-[0.26em] pl-[0.1em]">
                  <span
                    style={after(0.08 + i * 0.09)}
                    className="hero-line grid h-[1.08em] items-center justify-items-start whitespace-nowrap"
                  >
                    <span
                      className={cn(
                        "[grid-area:1/1] transition-opacity duration-500",
                        stage === i ? "opacity-0" : "opacity-100"
                      )}
                    >
                      {line}
                    </span>
                    <span
                      className={cn(
                        "font-editorial [grid-area:1/1] -my-[0.2em] -ml-[0.08em] bg-gradient-to-br from-[#0071e3] via-[#2563eb] to-[#4f46e5] dark:from-[#2997ff] dark:via-[#4f8dff] dark:to-[#8480ff] bg-clip-text px-[0.08em] py-[0.2em] text-[1.14em] font-normal italic leading-[0.93] text-transparent transition-opacity duration-500",
                        stage === i ? "opacity-100" : "opacity-0"
                      )}
                    >
                      {line}
                    </span>
                  </span>
                </span>
              ))}
            </h1>

            <p
              style={after(0.34)}
              className="hero-rise mt-6 max-w-[30em] text-balance text-[15px] leading-relaxed text-zinc-600 @5xl:text-[clamp(15px,1.06cqw,18px)]"
            >
              Inspect CSV files with 2D and 3D Plotly charts, run machine learning algorithms, plot functions, and
              compute calculus step by step.
            </p>

            <div style={after(0.42)} className="hero-rise pointer-events-auto mt-8 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenTool("eda-studio")}
                className="apple-clay-primary group inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl px-5 text-[13px] font-semibold text-primary-foreground active:scale-[0.97]"
              >
                Open EDA Studio
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                type="button"
                onClick={() => onOpenTool("ml-arena")}
                className="apple-clay-surface inline-flex h-11 cursor-pointer items-center rounded-xl px-4 text-[13px] font-semibold text-zinc-900 active:scale-[0.97]"
              >
                Machine Learning
              </button>
              <button
                type="button"
                onClick={() => onOpenTool("graph-3d")}
                className="inline-flex h-11 cursor-pointer items-center rounded-xl text-[13px] font-medium text-brand @lg:px-2.5 underline-offset-4 hover:underline"
              >
                3D Surfaces
              </button>
            </div>
          </motion.div>

          {/* The figure: surface, one caption line and the stage switch, all on one centre line */}
          <div className="flex flex-col items-center">
            {/* The scene is fitted to this box */}
            <div
              ref={anchor}
              aria-hidden="true"
              className="aspect-[1.36] max-h-[440px] w-full @5xl:max-h-[max(360px,calc(100svh-238px))]"
            />
            <div style={after(0.55)} className="hero-rise mt-3 flex w-full flex-col items-center gap-4">
              <div className="grid w-full items-center text-center text-xs text-zinc-600">
                <p {...caption(0)}>{POINT_COUNT.toLocaleString("en")} points in three clusters</p>
                <div {...caption(1)}>
                  <span className="@3xl:hidden">The peaks function, z = f(x, y)</span>
                  <MathText tex={SURFACE_TEX} className="hidden whitespace-nowrap @3xl:inline-block @5xl:text-[10.5px] @7xl:text-xs" />
                </div>
                <div {...caption(2)}>
                  <span ref={readout} className="whitespace-pre font-mono text-[11px] tabular-nums @3xl:text-xs" />
                  <span className="text-zinc-500">Click the surface to start another descent</span>
                </div>
              </div>
              <div
                role="group"
                aria-label="Hero animation stage"
                className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/80 bg-zinc-200/60 p-1 shadow-inner"
              >
                {STAGES.map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={stage === i}
                    onClick={() => goTo(i as HeroStage)}
                    className={cn(
                      "relative cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition-colors",
                      stage === i ? "font-semibold text-zinc-900" : "text-zinc-600 hover:text-zinc-900"
                    )}
                  >
                    {stage === i && (
                      <motion.span
                        layoutId="hero-story-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="apple-clay-surface absolute inset-0 rounded-full"
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}
