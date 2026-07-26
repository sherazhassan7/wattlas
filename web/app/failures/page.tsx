import type { Metadata } from "next";
import { WhyGridFails } from "@/components/why-grid-fails";

export const metadata: Metadata = {
  title: "Why the grid fails",
  description:
    "Pakistan has almost twice the power plants it needs on paper, and the lights still go out. Where the capacity goes, in six chapters.",
};

export default function FailuresPage() {
  return <WhyGridFails />;
}
