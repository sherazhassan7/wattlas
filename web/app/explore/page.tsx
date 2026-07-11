import type { Metadata } from "next";
import { ExploreConsole } from "@/components/explore/console";

export const metadata: Metadata = {
  title: "Explore",
  description:
    "The Wattlas console. Explore the grid model, toggle layers, and run what-if scenarios.",
};

export default function ExplorePage() {
  return <ExploreConsole />;
}
