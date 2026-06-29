import type { Metadata } from "next";
import { ExploreConsole } from "@/components/explore/console";

export const metadata: Metadata = {
  title: "Explore",
  description:
    "The Wattlas console — explore Pakistan's grid model, toggle layers, and set up what-if scenarios.",
};

export default function ExplorePage() {
  return <ExploreConsole />;
}
