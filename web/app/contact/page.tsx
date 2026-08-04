import type { Metadata } from "next";
import { Reveal } from "@/components/reveal";
import { ContactForm } from "@/components/contact-form";
import Image from "next/image";
import { PageHeader } from "@/components/page-header";
import { TEAM } from "@/lib/site";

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
          {/* Reach either of us directly, if a form feels like overkill. */}
          <Reveal>
            <ul className="mb-10 flex flex-col gap-4 sm:flex-row sm:gap-8">
              {TEAM.map((m) => (
                <li key={m.email} className="flex items-center gap-3">
                  <Image
                    src={m.photo}
                    alt=""
                    width={44}
                    height={44}
                    className="h-11 w-11 shrink-0 rounded-full border border-line object-cover"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg">{m.name}</p>
                    <a
                      href={`mailto:${m.email}`}
                      className="block break-all text-sm text-muted transition-colors hover:text-amber"
                    >
                      {m.email}
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal>
            <ContactForm />
          </Reveal>
        </div>
      </div>

    </>
  );
}
