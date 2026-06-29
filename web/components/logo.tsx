import Image from "next/image";

/**
 * Wattlas wordmark: the pentagon mark + "Wattlas" rendered as live text in
 * Source Serif 4 (so it matches the type system and adapts to the theme).
 */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <Image
        src="/logo/wattlas-mark-amber.svg"
        alt=""
        aria-hidden="true"
        width={30}
        height={30}
        priority
        className="h-7 w-7"
      />
      <span className="font-display text-2xl font-bold leading-none tracking-[-0.015em] text-fg">
        Wattlas
      </span>
    </span>
  );
}

/** Just the pentagon mark, on its own. */
export function LogoMark({
  className = "",
  size = 32,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <Image
      src="/logo/wattlas-mark-amber.svg"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={className}
    />
  );
}
