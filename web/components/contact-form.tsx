"use client";

import { useForm, ValidationError } from "@formspree/react";
import { Send, CheckCircle2 } from "lucide-react";
import type { Contact } from "@/lib/i18n/dictionaries/en/contact";

export function ContactForm({ t }: { t: Contact["form"] }) {
  const [state, handleSubmit] = useForm("mgawwpyr");

  if (state.succeeded) {
    return (
      <div
        className="panel flex flex-col items-center p-10 text-center"
        role="status"
        aria-live="polite"
      >
        <CheckCircle2 className="h-8 w-8 text-ok" strokeWidth={1.75} />
        <h2 className="mt-4 font-display text-lg font-semibold text-fg">
          {t.sentHeading}
        </h2>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
          {t.sentBody}
        </p>
      </div>
    );
  }

  // Non-field errors (network failure, form config) — field errors render
  // inline next to their inputs below.
  const formErrs = state.errors ? state.errors.getFormErrors() : [];
  const formLevelErrors = formErrs.map((e) => e.message).join(" ");

  return (
    <form onSubmit={handleSubmit} className="panel space-y-5 p-6 sm:p-8" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="name" label={t.name} required>
          <input
            id="name"
            name="name"
            type="text"
            required
            autoComplete="name"
            className="field"
            placeholder={t.namePlaceholder}
          />
          <ValidationError
            prefix="Name"
            field="name"
            errors={state.errors}
            className="field-error"
          />
        </Field>
        <Field id="email" label={t.email} required>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="field"
            placeholder={t.emailPlaceholder}
          />
          <ValidationError
            prefix="Email"
            field="email"
            errors={state.errors}
            className="field-error"
          />
        </Field>
      </div>

      <Field id="org" label={t.org} hint={t.orgHint}>
        <input
          id="org"
          name="organisation"
          type="text"
          autoComplete="organization"
          className="field"
          placeholder={t.orgPlaceholder}
        />
        <ValidationError
          prefix="Organisation"
          field="organisation"
          errors={state.errors}
          className="field-error"
        />
      </Field>

      <Field id="message" label={t.message} required>
        <textarea
          id="message"
          name="message"
          required
          rows={5}
          className="field resize-y"
          placeholder={t.messagePlaceholder}
        />
        <ValidationError
          prefix="Message"
          field="message"
          errors={state.errors}
          className="field-error"
        />
      </Field>

      {/* Spam honeypot: bots fill it, Formspree drops those submissions.
          Visually hidden (not display:none) so bots still see the field. */}
      <div className="gotcha-wrap" aria-hidden="true">
        <label htmlFor="_gotcha">{t.honeypot}</label>
        <input
          id="_gotcha"
          type="text"
          name="_gotcha"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      {/* Subject line so the emails are identifiable in the inbox */}
      <input type="hidden" name="_subject" value="Wattlas contact form" />

      {formLevelErrors && (
        <p className="text-sm text-danger" role="alert">
          {t.failed.replace("{errors}", formLevelErrors)}
        </p>
      )}

      <button
        type="submit"
        disabled={state.submitting}
        className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      >
        {state.submitting ? t.sending : t.send}
        <Send className="h-4 w-4" />
      </button>
    </form>
  );
}

function Field({
  id,
  label,
  required,
  hint,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-fg"
      >
        {label}
        {required && (
          <span className="text-amber" aria-hidden="true">
            *
          </span>
        )}
        {hint && <span className="text-xs font-normal text-faint">· {hint}</span>}
      </label>
      {children}
    </div>
  );
}
