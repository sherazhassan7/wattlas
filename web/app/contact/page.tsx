import type { Metadata } from "next";
import { Reveal } from "@/components/reveal";
import { ContactForm } from "@/components/contact-form";
import { PageHeader } from "@/components/page-header";
import { PageCaveat } from "@/components/page-caveat";

export const metadata: Metadata = {
  title: "Contact",
  description: "Get in touch with the Wattlas team.",
};

export default function ContactPage() {
  return (
    <>
      <PageHeader eyebrow="Contact" title="Get in touch">
        Researcher, planner, at a utility, or just curious about the grid?
        Send a note and we&apos;ll get back to you.
      </PageHeader>

      <div className="container-wide py-16 lg:py-24">
        <div className="mx-auto max-w-xl">
          <Reveal>
            <ContactForm />
          </Reveal>
        </div>
      </div>

      <PageCaveat>
        Research preview. The form doesn&apos;t send anywhere yet; nothing
        you type leaves your browser.
      </PageCaveat>
    </>
  );
}
