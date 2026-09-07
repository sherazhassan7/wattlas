import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Nothing may import `next/link` except the wrapper.
 *
 * The plan called for an ESLint `no-restricted-imports` rule, but this repo has
 * no ESLint config at all (`next lint` still offers to create one), and adding
 * a lint setup nobody asked for to enforce one rule is the wrong trade. A test
 * gives the same guarantee with the tooling that already runs.
 *
 * The failure this prevents is silent: a raw `<Link href="/bill">` works
 * perfectly in English and drops an Urdu reader back into English with no
 * error, no warning and nothing to see in review. It has already happened once
 * in this codebase as a bare `<a href="/methodology">`.
 */

const ROOT = join(__dirname, '..', '..');
/**
 * The two files allowed to import next/link directly.
 *
 * The wrapper, obviously. And the language toggle, whose entire purpose is to
 * leave the current locale — routing its href through the locale-aware wrapper
 * would re-prefix the path it just computed and the toggle would link to
 * itself.
 */
const EXEMPT = [
  join('components', 'i18n', 'link.tsx'),
  join('components', 'lang-toggle.tsx'),
];
const SEARCH = ['app', 'components'];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

describe('locale-aware links', () => {
  it('are the only kind of link in the app', () => {
    const offenders: string[] = [];
    for (const base of SEARCH) {
      for (const file of walk(join(ROOT, base))) {
        const rel = file.slice(ROOT.length + 1);
        if (EXEMPT.includes(rel)) continue;
        if (/from ['"]next\/link['"]/.test(readFileSync(file, 'utf8'))) offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  /* A bare anchor to an internal path bypasses the wrapper entirely. External
     links, hashes and mailto: are fine and are not matched here. */
  it('leave no bare <a> pointing at an internal route', () => {
    const offenders: string[] = [];
    for (const base of SEARCH) {
      for (const file of walk(join(ROOT, base))) {
        const rel = file.slice(ROOT.length + 1);
        // The wrapper's own doc comment quotes the bug it exists to prevent.
        if (EXEMPT.includes(rel)) continue;
        const src = readFileSync(file, 'utf8');
        // `href="#main"` (the skip link) is intentionally exempt.
        // Array.from, not a bare for-of: this project compiles to ES5.
        for (const m of Array.from(src.matchAll(/<a\s[^>]*href="\/(?!\/)[^"]*"/g))) {
          offenders.push(`${rel}: ${m[0].slice(0, 60)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
