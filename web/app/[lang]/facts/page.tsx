import type { Metadata } from "next";
import { FactsView } from "@/components/facts-view";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "Fun facts",
  description:
    "True, sourced and slightly strange facts about Pakistan's electricity system. Guess before you reveal.",
};

export default function FactsPage({ params }: { params: { lang: Locale } }) {
  return <FactsView t={getDictionary(params.lang).facts} />;
}
