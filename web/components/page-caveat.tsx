/**
 * A quiet, low-opacity caveat line at the very bottom of a page. Replaces the
 * old blunt "Known limitations" block — each page carries one honest sentence
 * or two instead. `prominent` bumps the contrast for the Explore console, which
 * is the main place people read real numbers off the map.
 */
export function PageCaveat({
  children,
  prominent = false,
}: {
  children: React.ReactNode;
  prominent?: boolean;
}) {
  return (
    <div className="container-wide pb-10">
      <p
        className={
          prominent
            ? "max-w-3xl border-t border-line pt-5 text-xs leading-relaxed text-muted"
            : "max-w-2xl text-[11px] leading-relaxed text-faint/75"
        }
      >
        {children}
      </p>
    </div>
  );
}
