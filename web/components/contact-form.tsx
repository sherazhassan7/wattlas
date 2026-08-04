"use client";

import { useForm, ValidationError } from "@formspree/react";
import { Send, CheckCircle2 } from "lucide-react";

export function ContactForm() {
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
          Message sent
        </h2>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
          Thanks for getting in touch. Your message is on its way and
          we&apos;ll get back to you at the email you gave.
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
        <Field id="name" label="Name" required>
          <input
            id="name"
            name="name"
            type="text"
            required
            autoComplete="name"
            className="field"
            placeholder="Your name"
          />
          <ValidationError
            prefix="Name"
            field="name"
            errors={state.errors}
            className="field-error"
          />
        </Field>
        <Field id="email" label="Email" required>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="field"
            placeholder="you@org.com"
          />
          <ValidationError
            prefix="Email"
            field="email"
            errors={state.errors}
            className="field-error"
          />
        </Field>
      </div>

      <Field id="org" label="Organisation" hint="Optional">
        <input
          id="org"
          name="organisation"
          type="text"
          autoComplete="organization"
          className="field"
          placeholder="Utility, ministry, university…"
        />
        <ValidationError
          prefix="Organisation"
          field="organisation"
          errors={state.errors}
          className="field-error"
        />
      </Field>

      <Field id="message" label="Message" required>
        <textarea
          id="message"
          name="message"
          required
          rows={5}
          className="field resize-y"
          placeholder="What would you like to explore with Wattlas?"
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
        <label htmlFor="_gotcha">Leave this field empty</label>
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
          Sending failed: {formLevelErrors} Please try again, or email us
          directly.
        </p>
      )}

      <button
        type="submit"
        disabled={state.submitting}
        className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      >
        {state.submitting ? "Sending…" : "Send message"}
        <Send className="h-4 w-4" />
      </button>

      <style>{`
        .field {
          width: 100%;
          border-radius: 0.375rem;
          border: 1px solid rgb(var(--line));
          background: rgb(var(--elevated));
          padding: 0.7rem 0.85rem;
          font-size: 0.9rem;
          color: rgb(var(--fg));
          min-height: 44px;
          transition: border-color 0.2s;
        }
        .field::placeholder { color: rgb(var(--faint)); }
        .field:focus {
          outline: none;
          border-color: rgb(var(--amber) / 0.75);
          box-shadow: 0 0 0 3px rgb(var(--amber) / 0.2);
        }
        .field-error {
          display: block;
          margin-top: 0.375rem;
          font-size: 0.75rem;
          color: #F04438; /* matches the tailwind "danger" color */
        }
        .gotcha-wrap {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip: rect(0 0 0 0);
          clip-path: inset(50%);
          white-space: nowrap;
        }
      `}</style>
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
