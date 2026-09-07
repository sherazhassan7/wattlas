/**
 * A run of text that stays left-to-right inside an Urdu sentence.
 *
 * WHY `isolate` AND NOT JUST `dir`
 *
 * Bidi reordering does not stop at the edge of a `dir="ltr"` element — a bare
 * direction change still lets the surrounding run pull neutral characters
 * across the boundary. The visible result is a unit landing on the wrong side
 * of its number: "3 kW" renders as "kW 3". `unicode-bidi: isolate` seals the
 * run so the sentence around it cannot reorder its contents.
 *
 * WHAT BELONGS IN HERE
 *
 * Figures with units (1,673 MW), currency (Rs 12.34), tariff codes (A-1a),
 * DISCO and organisation names (LESCO, NTDC, K-Electric), email addresses, and
 * the terms printed in Latin on the physical bill (UNITS, SAN LOAD, BILL
 * MONTH). That last group is a deliberate product decision, not an oversight:
 * they stay English because that is exactly how they appear on the paper in the
 * reader's hand, and translating them would make the tool harder to use.
 */
export default function Ltr({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={className ? `ltr-run ${className}` : 'ltr-run'}>{children}</span>
  );
}
