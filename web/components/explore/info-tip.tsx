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
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-max max-w-[240px] -translate-x-1/2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[11px] font-normal normal-case leading-snug tracking-normal text-muted opacity-0 shadow-panel transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}
