import { Maximize2, Minus, Plus, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/** The few controls a plot keeps when it is shown inside another page. Fullscreen brings back the rest. */
export function PlotMiniBar(props: { onZoomIn: () => void; onZoomOut: () => void; onReset: () => void; onFullscreen: () => void }) {
  const buttons = [
    { title: "Zoom in", icon: Plus, run: props.onZoomIn, wide: true },
    { title: "Zoom out", icon: Minus, run: props.onZoomOut, wide: true },
    { title: "Reset view", icon: RotateCcw, run: props.onReset },
    { title: "Fullscreen with all controls", icon: Maximize2, run: props.onFullscreen },
  ];
  return (
    <div className="absolute right-3 top-3 glass-pill flex items-center rounded-full p-0.5">
      {buttons.map(({ title, icon: Icon, run, wide }) => (
        <button
          key={title}
          type="button"
          title={title}
          aria-label={title}
          onClick={run}
          className={cn("h-8 w-8 cursor-pointer place-items-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900", wide ? "hidden sm:grid" : "grid")}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}
