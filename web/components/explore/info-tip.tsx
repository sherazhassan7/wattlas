import { Info } from "lucide-react";

/**
 * Small accessible "ⓘ" that reveals a short plain-language note on hover and on
 * keyboard focus. Used to keep the console's technical / data-source detail
 * available on demand without cluttering the primary labels. Pure CSS (no JS);
 * theme-aware via the panel/line tokens.
 */
export function InfoTip({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`group relative inline-flex align-middle ${className}`}>
      <button
        type="button"
        aria-label={text}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-faint transition-colors hover:text-amber focus-visible:text-amber focus:outline-none"
      >
        <Info className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
      <span
        role="tooltip"
        /* Two fixes for phones, where these were the only thing giving the
           page a horizontal scroll. They are laid out even while transparent,
           so a 240px bubble centred on a trigger near the right edge pushed the
           document ~50px wider.
             - max-w is clamped to the VIEWPORT, not just to 240px;
             - below `sm` the bubble hangs from its RIGHT edge instead of being
               centred, because on a narrow screen almost every tip sits at the
               right end of its row. Centred again from `sm` up, where there is
               room on both sides. */
        className="pointer-events-none absolute bottom-full right-0 z-50 mb-2 w-max max-w-[min(240px,calc(100vw-2rem))] translate-x-0 rounded-lg sm:left-1/2 sm:right-auto sm:-translate-x-1/2 border border-line bg-panel px-2.5 py-1.5 text-[11px] font-normal normal-case leading-snug tracking-normal text-muted opacity-0 shadow-panel transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
