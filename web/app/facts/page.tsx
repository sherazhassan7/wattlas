import type { Metadata } from "next";
import { FactsView } from "@/components/facts-view";

export const metadata: Metadata = {
  title: "Fun facts",
  description:
    "True, sourced and slightly strange facts about Pakistan's electricity system. Guess before you reveal.",
};

export default function FactsPage() {
  return <FactsView />;
}
