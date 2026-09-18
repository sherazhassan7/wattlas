/**
 * A word the page cannot avoid, with its meaning one hover away.
 *
 * DISCO, sanctioned load, time-of-use and net metering are unavoidable: they
 * are printed on the bill and in the regulations, so the page has to use them.
 * What it does not have to do is explain each one in a paragraph at the point
 * it first appears, which is what it used to do, and which the reader who
 * already knew skipped past every time.
 *
 * `title` rather than a popover on purpose. It needs no JavaScript, it works on
 * a keyboard, screen readers announce it, and it cannot cover the thing the
 * reader was looking at. The dotted underline is the only visible cost.
 */
export default function Term({
  children,
  meaning,
}: {
  children: React.ReactNode;
  meaning: string;
}) {
  return (
    <abbr className="wb-term" title={meaning}>
      {children}
    </abbr>
  );
}
