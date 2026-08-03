"use client";

import { useState } from "react";
import { Info } from "lucide-react";

/**
 * Click-to-open note for provenance text that would otherwise clutter a
 * headline figure. Click rather than hover because the hero is the first thing
 * a phone user touches, and there is no hover on a phone.
 *
 * Styled for the dark hero photo. The console's `explore/info-tip.tsx` covers
 * the same job on light panels, where a bare hover tooltip is enough.
 */
export function SourceNote({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/75 backdrop-blur-sm transition-colors hover:border-white/35 hover:text-white"
      >
        <Info className="h-3.5 w-3.5" strokeWidth={2} />
        Sources
      </button>
      {open && (
        <p className="mt-2 max-w-sm text-xs leading-relaxed text-white/65">
          {children}
        </p>
      )}
    </div>
  );
}
