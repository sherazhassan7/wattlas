import type { Metadata } from "next";
import { Mail, Github, MessageSquare } from "lucide-react";
import { Reveal } from "@/components/reveal";
import { ContactForm } from "@/components/contact-form";

export const metadata: Metadata = {
  title: "Contact",
  description: "Get in touch with the Wattlas team.",
};

const CHANNELS = [
  { icon: Mail, label: "Email", value: "hello@wattlas.app", href: "mailto:hello@wattlas.app" },
  { icon: Github, label: "Source", value: "View the repository", href: "#" },
  { icon: MessageSquare, label: "Feedback", value: "Tell us what to build next", href: "#" },
];

export default function ContactPage() {
  return (
    <div className="container-wide py-16 lg:py-24">
      <Reveal>
        <span className="eyebrow">Contact</span>
        <h1 className="mt-3 max-w-2xl font-display text-4xl font-bold tracking-tight text-fg sm:text-5xl">
          Let&apos;s plan the grid together.
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
          Researcher, planner, utility or just curious? Tell us what you&apos;d
          like to model and we&apos;ll get back to you.
        </p>
      </Reveal>

      <div className="mt-12 grid gap-8 lg:grid-cols-[1fr_360px]">
        <Reveal>
          <ContactForm />
        </Reveal>

        <Reveal delay={0.05}>
          <aside className="space-y-3">
            {CHANNELS.map((c) => (
              <a
                key={c.label}
                href={c.href}
                className="panel flex items-center gap-4 p-5 transition-colors hover:border-amber/40"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-base text-amber">
                  <c.icon className="h-5 w-5" strokeWidth={1.75} />
                </span>
                <span>
                  <span className="block tabular-nums text-xs uppercase tracking-wider text-faint">
                    {c.label}
                  </span>
                  <span className="text-sm text-fg">{c.value}</span>
                </span>
              </a>
            ))}
            <p className="px-1 pt-2 text-xs leading-relaxed text-faint">
              Wattlas is a research preview. Links and the contact form are
              placeholders until the backend is connected.
            </p>
          </aside>
        </Reveal>
      </div>
    </div>
  );
}
