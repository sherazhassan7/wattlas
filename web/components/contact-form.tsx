"use client";

import { useState } from "react";
import { Send, CheckCircle2 } from "lucide-react";

export function ContactForm() {
  const [sent, setSent] = useState(false);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Preview only — no backend wired up yet. We show an honest confirmation
    // rather than pretending the message was delivered.
    setSent(true);
  }

  if (sent) {
    return (
      <div
        className="panel flex flex-col items-center p-10 text-center"
        role="status"
        aria-live="polite"
      >
        <CheckCircle2 className="h-8 w-8 text-ok" strokeWidth={1.75} />
        <h2 className="mt-4 font-display text-lg font-semibold text-fg">
          Got it, sort of
        </h2>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
          Fair warning: this is a preview, so nothing actually left your browser.
          Once we wire up the backend the form will really send. Thanks for
          trying it out.
        </p>
        <button
          type="button"
          onClick={() => setSent(false)}
          className="btn-ghost mt-6 text-sm"
        >
          Edit and try again
        </button>
      </div>
    );
  }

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
        </Field>
      </div>

      <Field id="org" label="Organisation" hint="Optional">
        <input
          id="org"
          name="org"
          type="text"
          autoComplete="organization"
          className="field"
          placeholder="Utility, ministry, university…"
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
      </Field>

      <button type="submit" className="btn-primary w-full sm:w-auto">
        Send message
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
