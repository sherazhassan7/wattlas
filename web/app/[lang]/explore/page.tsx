import type { Metadata } from "next";
import { ExploreConsole } from "@/components/explore/console";

export const metadata: Metadata = {
  title: "Explore",
  description:
    "The Wattlas console. Explore the grid model, toggle layers, and run what-if scenarios.",
};

/* Untranslated, so kept left-to-right.

   This page is out of scope for the first Urdu pass, and forcing RTL on English
   prose does not make it more Urdu — it makes it harder to read, with the
   punctuation on the wrong end of every clause and the tables mirrored for no
   reason. The nav and footer around it stay RTL and translated, so the toggle
   still works and the seam is visible and honest rather than half-broken. */
export default function ExplorePage() {
  return (
    <div dir="ltr">
      <ExploreConsole />
    </div>
  );
}
