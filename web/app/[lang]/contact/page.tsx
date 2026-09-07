import type { Metadata } from "next";
import { Reveal } from "@/components/reveal";
import { ContactForm } from "@/components/contact-form";
import Image from "next/image";
import { PageHeader } from "@/components/page-header";
import Ltr from "@/components/i18n/ltr";
import { TEAM } from "@/lib/site";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";

export function generateMetadata({
  params,
}: {
  params: { lang: Locale };
}): Metadata {
  const { meta } = getDictionary(params.lang).contact;
  return { title: meta.title, description: meta.description };
}

export default function ContactPage({ params }: { params: { lang: Locale } }) {
  const t = getDictionary(params.lang).contact;
  return (
    <>
      <PageHeader eyebrow={t.eyebrow} title={t.title}>
        {t.lede}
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
                    <p className="text-sm font-semibold text-fg">
                      <Ltr>{m.name}</Ltr>
                    </p>
                    <a
                      href={`mailto:${m.email}`}
                      className="block break-all text-sm text-muted transition-colors hover:text-amber"
                    >
                      <Ltr>{m.email}</Ltr>
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal>
            <ContactForm t={t.form} />
          </Reveal>
        </div>
      </div>

    </>
  );
}
