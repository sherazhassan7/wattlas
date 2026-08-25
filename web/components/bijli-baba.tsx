/**
 * Bijli Baba.
 *
 * The elder who has been paying electricity bills for thirty years and has
 * opinions about all of them. Not a cheerful robot: mildly exasperated on the
 * household's behalf, and always on their side of the meter. The bill is the
 * opponent, never the user.
 *
 * Flat vector, no gradients, no filters, no raster. It renders crisp from 32px
 * to 640px, costs nothing to download beyond this file, and the four
 * expressions are the same drawing with three paths swapped - so the character
 * cannot drift as the moods multiply.
 *
 * The face is bottom-anchored inside viewBox "40 40 320 360": the container
 * aligns to flex-end and lets the shoulders bleed off the bottom edge, which is
 * what crops him correctly in a circular badge without a mask.
 */

export type Mood = 'rest' | 'pleased' | 'concerned' | 'reading';

const CREAM = '#F4F1EA';
const INK = '#17202A';
const MOUTH = '#8A5A38';

/**
 * Brows, eyes, mouth. Nothing else moves.
 *
 * Deliberately not a spread of tweakable props: the whole value of a character
 * is that people recognise him, and four fixed expressions stay recognisable in
 * a way that a parameterised face does not.
 */
const MOODS: Record<Mood, JSX.Element> = {
  /* Waiting for a bill. Neutral, slightly attentive. */
  rest: (
    <g>
      <path d="M150 141 C 162 133, 180 133, 190 139" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M210 139 C 220 133, 238 133, 250 141" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <circle cx="170" cy="180" r="8" fill={INK} />
      <circle cx="230" cy="180" r="8" fill={INK} />
      <path d="M180 231 C 192 242, 208 242, 220 231" stroke={MOUTH} strokeWidth="5" fill="none" strokeLinecap="round" />
    </g>
  ),
  /* The bill went down, or they took his advice. He takes partial credit. */
  pleased: (
    <g>
      <path d="M150 138 C 162 127, 180 129, 190 137" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M210 137 C 220 129, 238 127, 250 138" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M158 182 C 164 170, 176 170, 182 182" stroke={INK} strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M218 182 C 224 170, 236 170, 242 182" stroke={INK} strokeWidth="7" fill="none" strokeLinecap="round" />
      <path d="M176 229 C 190 247, 210 247, 224 229" stroke={MOUTH} strokeWidth="6" fill="none" strokeLinecap="round" />
    </g>
  ),
  /* Bad news. Delivered straight, never softened. */
  concerned: (
    <g>
      <path d="M150 143 C 162 148, 180 143, 190 134" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M210 134 C 220 143, 238 148, 250 143" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <circle cx="170" cy="180" r="8" fill={INK} />
      <circle cx="230" cy="180" r="8" fill={INK} />
      <path d="M180 238 C 192 229, 208 229, 220 238" stroke={MOUTH} strokeWidth="5" fill="none" strokeLinecap="round" />
    </g>
  ),
  /* Parsing. The only loading indicator this assistant gets - no spinner over
     his face. */
  reading: (
    <g>
      <path d="M150 133 C 162 125, 180 129, 190 139" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M210 143 C 220 139, 236 139, 248 145" stroke={CREAM} strokeWidth="9" fill="none" strokeLinecap="round" />
      <circle cx="176" cy="177" r="8" fill={INK} />
      <circle cx="236" cy="177" r="8" fill={INK} />
      <path d="M182 235 L214 232" stroke={MOUTH} strokeWidth="5" fill="none" strokeLinecap="round" />
    </g>
  ),
};

/**
 * The bolt, for 32px and below.
 *
 * Below about 40px the glasses and the beard turn to mud and he stops being a
 * person at all. A mark that is legible is worth more than a face that is not.
 */
export function BoltMark({ size = 32 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ display: 'block' }}>
      <circle cx="50" cy="50" r="50" fill="#E8A13C" />
      <path d="M56 8 L28 54 L46 54 L38 92 L72 42 L54 42 Z" fill="#241704" />
    </svg>
  );
}

export default function BijliBaba({
  mood = 'rest',
  size = 48,
  className,
}: {
  mood?: Mood;
  size?: number;
  className?: string;
}) {
  const small = size < 40;

  return (
    <span
      className={className ? `baba ${className}` : 'baba'}
      /* Styled inline rather than from a stylesheet.
         He started inside /bill, where bill.css was always loaded. He is now on
         the landing page and the methodology page too, and a component whose
         appearance depends on a stylesheet three routes away is one that
         renders as a naked SVG the first time somebody reuses it. The paper
         fill is his own, not the theme's: a cream beard on a dark surface is a
         smudge, so the badge stays the same in light and dark. */
      style={{
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        flex: 'none',
        overflow: 'hidden',
        borderRadius: '50%',
        background: '#F0EBE1',
      }}
      /* Decorative. The expression is never the only carrier of meaning - see
         the note in the mood table - so describing it here would only make a
         screen reader read out set dressing. */
      aria-hidden="true"
    >
      {small ? (
        <BoltMark size={size} />
      ) : (
        <svg
          viewBox="40 40 320 360"
          style={{ width: size, height: size * 1.08, display: 'block' }}
        >
          {/* shoulders */}
          <path d="M96 400 C 100 322, 146 292, 200 292 C 254 292, 300 322, 304 400 Z" fill="#1E2833" />
          {/* beard */}
          <path d="M124 196 C 124 300, 160 336, 200 336 C 240 336, 276 300, 276 196 Z" fill={CREAM} />
          {/* face */}
          <path d="M132 172 C 132 118, 162 92, 200 92 C 238 92, 268 118, 268 172 C 268 224, 240 250, 200 250 C 160 250, 132 224, 132 172 Z" fill="#E8B98C" />
          {/* ears */}
          <circle cx="130" cy="180" r="13" fill="#DCA97B" />
          <circle cx="270" cy="180" r="13" fill="#DCA97B" />
          {/* cap */}
          <path d="M124 116 C 124 66, 160 44, 200 44 C 240 44, 276 66, 276 116 Z" fill={INK} />
          {/* cap band - amber, always, never recoloured */}
          <path d="M118 116 L282 116 L282 133 L118 133 Z" fill="#E8A13C" />

          {MOODS[mood]}

          {/* glasses, over the brows so the frames read as in front */}
          <circle cx="170" cy="178" r="30" fill="none" stroke={INK} strokeWidth="6" />
          <circle cx="230" cy="178" r="30" fill="none" stroke={INK} strokeWidth="6" />
          <path d="M192 176 L208 176" stroke={INK} strokeWidth="6" strokeLinecap="round" />
          <path d="M140 172 L128 166" stroke={INK} strokeWidth="6" strokeLinecap="round" />
          <path d="M260 172 L272 166" stroke={INK} strokeWidth="6" strokeLinecap="round" />
          {/* nose */}
          <path d="M200 192 L200 210 C 200 214, 204 216, 208 214" stroke="#C98F60" strokeWidth="5" fill="none" strokeLinecap="round" />
          {/* moustache */}
          <path d="M170 222 C 184 215, 216 215, 230 222" stroke={CREAM} strokeWidth="12" fill="none" strokeLinecap="round" />
        </svg>
      )}
    </span>
  );
}
